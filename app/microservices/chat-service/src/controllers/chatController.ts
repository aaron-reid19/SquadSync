// HTTP in, use case out. Validation and status codes live here; rules live in services.
import type { FastifyReply, FastifyRequest } from "fastify";
import { messageQuerySchema, sendMessageSchema } from "../schemas/chatSchemas.js";
import * as chat from "../services/chatService.js";
import type { Actor } from "../services/chatService.js";
import { parseUserId } from "../userId.js";

function userIdOf(request: FastifyRequest) {
  return parseUserId(request.identity?.subject);
}

function send(reply: FastifyReply, request: FastifyRequest, status: number, body: Record<string, unknown>) {
  return reply.code(status).send({ ...body, requestId: request.id });
}

/** Wraps a handler so every request has a supported user ID. The actor carries the token for access checks. */
function withUser(handler: (actor: Actor, request: FastifyRequest, reply: FastifyReply) => Promise<unknown>) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = userIdOf(request);
    const token = request.identity?.token;
    if (userId === undefined || !token) return send(reply, request, 403, { error: "Unsupported identity" });
    return handler({ userId, token }, request, reply);
  };
}

export const listRooms = withUser(async (actor) => chat.listMyRooms(actor.userId));

export const listMessages = withUser(async (actor, request, reply) => {
  const query = messageQuerySchema.safeParse(request.query);
  if (!query.success) return send(reply, request, 400, { error: "Invalid request" });
  if (!query.data.eventId) return [];
  const result = await chat.listEventMessages(actor, query.data.eventId);
  if (result.outcome === "not_found") return send(reply, request, 404, { error: "Event not found" });
  return result.messages;
});

export const postMessage = withUser(async (actor, request, reply) => {
  const parsed = sendMessageSchema.safeParse(request.body);
  if (!parsed.success) return send(reply, request, 400, { error: "A message is required" });
  const result = await chat.sendMessage(actor, parsed.data);
  if (result.outcome === "not_found") return send(reply, request, 404, { error: "Event not found" });
  return reply.code(201).send(result.message);
});