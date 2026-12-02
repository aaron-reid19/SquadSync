// HTTP in, use case out. Validation and status codes live here; rules live in services.
import type { FastifyReply, FastifyRequest } from "fastify";
import { messageQuerySchema, sendMessageSchema } from "../schemas/chatSchemas.js";
import * as chat from "../services/chatService.js";

const MAX_INT4 = 2_147_483_647;

// auth_db user IDs are integers; identity tokens carry them as the JWT subject.
function userIdOf(request: FastifyRequest): number | undefined {
  const subject = request.identity?.subject ?? "";
  if (!/^[1-9][0-9]{0,9}$/.test(subject)) return undefined;
  const id = Number(subject);
  return id <= MAX_INT4 ? id : undefined;
}

function send(reply: FastifyReply, request: FastifyRequest, status: number, body: Record<string, unknown>) {
  return reply.code(status).send({ ...body, requestId: request.id });
}

/** Wraps a handler so every request has a supported user ID. */
function withUser(handler: (userId: number, request: FastifyRequest, reply: FastifyReply) => Promise<unknown>) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = userIdOf(request);
    if (userId === undefined) return send(reply, request, 403, { error: "Unsupported identity" });
    return handler(userId, request, reply);
  };
}

export const listRooms = withUser(async (userId) => chat.listMyRooms(userId));

export const listMessages = withUser(async (_userId, request, reply) => {
  const query = messageQuerySchema.safeParse(request.query);
  if (!query.success) return send(reply, request, 400, { error: "Invalid request" });
  if (!query.data.eventId) return [];
  return chat.listEventMessages(query.data.eventId);
});

export const postMessage = withUser(async (userId, request, reply) => {
  const parsed = sendMessageSchema.safeParse(request.body);
  if (!parsed.success) return send(reply, request, 400, { error: "A message is required" });
  return reply.code(201).send(await chat.sendMessage(userId, parsed.data));
});