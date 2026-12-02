// Live connections: authenticate the upgrade, then hand each message to the service.
import type { FastifyInstance } from "fastify";
import { verifyIdentity } from "../auth.js";
import { sendMessageSchema } from "../schemas/chatSchemas.js";
import * as chat from "../services/chatService.js";
import { parseUserId } from "../userId.js";

/** The WebSocket checks identity itself, so it is not part of chatRoutes. */
export async function chatSocket(app: FastifyInstance) {
  app.get("/api/chat/ws", { websocket: true }, async (socket, request) => {
    const identity = await verifyIdentity(request);
    if (!identity) {
      socket.close(1008, "Valid authentication required");
      return;
    }
    const userId = parseUserId(identity.subject);
    if (userId === undefined) {
      socket.close(1008, "Unsupported identity");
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
        const message = await chat.sendMessage(userId, parsed.data);
        socket.send(JSON.stringify({ type: "message", message }));
      } catch {
        socket.send(JSON.stringify({ type: "error", message: "Invalid chat message" }));
      }
    });
  });
}