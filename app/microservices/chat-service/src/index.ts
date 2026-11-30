import "dotenv/config";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { fastifyOptions, registerObservability } from "./shared/fastifyObservability.js";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import { assertRequiredConfig } from "./shared/config.js";
import { pool } from "./shared/db.js";
import { jwksCheck, postgresCheck, runReadiness } from "./shared/readiness.js";
import { requireIdentity, verifyIdentity } from "./auth.js";
import { messageQuerySchema, sendMessageSchema } from "./schemas/chatSchemas.js";
import * as chat from "./services/chatService.js";

assertRequiredConfig("chat-service", ["DATABASE_URL", "IDENTITY_JWKS_URL", "IDENTITY_ISSUER"]);

const app = Fastify(fastifyOptions("chat-service"));
registerObservability(app);
const port = Number(process.env.PORT) || 4103;

await app.register(cookie);
await app.register(websocket);

function userId(request: FastifyRequest) {
  return Number(request.identity?.subject);
}

function send(reply: FastifyReply, request: FastifyRequest, status: number, body: Record<string, unknown>) {
  return reply.code(status).send({ ...body, requestId: request.id });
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
  return chat.listMyRooms(userId(request));
});

app.get("/api/chat/messages", { preHandler: requireIdentity }, async (request, reply) => {
  const query = messageQuerySchema.safeParse(request.query);
  if (!query.success) return send(reply, request, 400, { error: "Invalid request" });
  if (!query.data.eventId) return [];
  return chat.listEventMessages(query.data.eventId);
});

app.post("/api/chat/messages", { preHandler: requireIdentity }, async (request, reply) => {
  const parsed = sendMessageSchema.safeParse(request.body);
  if (!parsed.success) return send(reply, request, 400, { error: "A message is required" });
  const message = await chat.sendMessage(userId(request), parsed.data);
  return reply.code(201).send(message);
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
      const parsed = sendMessageSchema.safeParse(JSON.parse(raw.toString()));
      if (!parsed.success) {
        socket.send(JSON.stringify({ type: "error", message: "Invalid chat message" }));
        return;
      }
      const message = await chat.sendMessage(Number(identity.subject), parsed.data);
      socket.send(JSON.stringify({ type: "message", message }));
    } catch {
      socket.send(JSON.stringify({ type: "error", message: "Invalid chat message" }));
    }
  });
});

app.listen({ port, host: "0.0.0.0" }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});