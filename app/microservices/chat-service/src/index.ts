import "dotenv/config";
import Fastify, { type FastifyRequest } from "fastify";
import { fastifyOptions, registerObservability } from "./shared/fastifyObservability.js";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import { assertRequiredConfig } from "./shared/config.js";
import { pool, withTransaction } from "./shared/db.js";
import { jwksCheck, postgresCheck, runReadiness } from "./shared/readiness.js";
import { requireIdentity, verifyIdentity } from "./auth.js";
import * as repo from "./repositories/chatRepository.js";
import type { MessageRow } from "./repositories/chatRepository.js";

assertRequiredConfig("chat-service", ["DATABASE_URL", "IDENTITY_JWKS_URL", "IDENTITY_ISSUER"]);

const app = Fastify(fastifyOptions("chat-service"));
registerObservability(app);
const port = Number(process.env.PORT) || 4103;

await app.register(cookie);
await app.register(websocket);

function userId(request: FastifyRequest) {
  return Number(request.identity?.subject);
}

function toMessage(row: MessageRow) {
  return { id: row.id, eventId: row.event_id, userId: row.user_id == null ? "system" : String(row.user_id), text: row.body, at: new Date(row.created_at).toISOString() };
}

async function roomFor(eventId: string, memberId: number) {
  return withTransaction(async (client) => {
    const roomId = (await repo.findRoomIdByEventId(client, eventId))
      ?? (await repo.insertRoom(client, { eventId, createdBy: memberId, name: `Event ${eventId}` }));
    await repo.addMember(client, roomId, memberId);
    return roomId;
  });
}

app.get("/health", async () => ({ ok: true, service: "chat" }));
const readinessChecks = {
  database: postgresCheck(pool),
  identityKeys: jwksCheck(process.env.IDENTITY_JWKS_URL),
};
app.get("/ready", async (request, reply) => {
  const result = await runReadiness(readinessChecks);
  if (!result.ok) request.log.warn({ failures: result.failures }, "not ready");
  return reply.code(result.statusCode).send({ ok: result.ok, service: "chat", checks: result.checks });
});

app.get("/api/chat/rooms", { preHandler: requireIdentity }, async (request) => {
  const rooms = await repo.listRoomsForMember(pool, userId(request));
  return rooms.map((row) => ({ id: row.id, eventId: row.event_id, name: row.name }));
});

app.get<{ Querystring: { eventId?: string } }>("/api/chat/messages", { preHandler: requireIdentity }, async (request) => {
  if (!request.query.eventId) return [];
  const rows = await repo.listMessagesForEvent(pool, request.query.eventId);
  return rows.map(toMessage);
});

app.post<{ Body: { eventId?: string; body?: string } }>("/api/chat/messages", { preHandler: requireIdentity }, async (request, reply) => {
  const eventId = request.body?.eventId?.trim();
  const body = request.body?.body?.trim();
  if (!eventId || !body || body.length > 500) return reply.code(400).send({ error: "A message is required" });
  const roomId = await roomFor(eventId, userId(request));
  const message = await repo.insertMessage(pool, { roomId, eventId, userId: userId(request), body });
  return reply.code(201).send(toMessage(message));
});

app.get("/api/chat/ws", { websocket: true }, async (socket, request) => {
  const identity = await verifyIdentity(request);
  if (!identity) {
    socket.close(1008, "Valid authentication required");
    return;
  }
  socket.send(JSON.stringify({ type: "ready", service: "chat", subject: identity.subject }));
  socket.on("message", async (raw: { toString(): string }) => {
    try {
      const parsed = JSON.parse(raw.toString()) as { eventId?: string; body?: string };
      const eventId = parsed.eventId?.trim();
      const body = parsed.body?.trim();
      if (!eventId || !body) return;
      const roomId = await roomFor(eventId, Number(identity.subject));
      const message = await repo.insertMessage(pool, { roomId, eventId, userId: Number(identity.subject), body });
      socket.send(JSON.stringify({ type: "message", message: toMessage(message) }));
    } catch {
      socket.send(JSON.stringify({ type: "error", message: "Invalid chat message" }));
    }
  });
});

app.listen({ port, host: "0.0.0.0" }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});