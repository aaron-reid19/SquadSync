import type { FastifyInstance } from "fastify";
import { requireIdentity } from "../auth.js";
import * as controller from "../controllers/chatController.js";

/**
 * Every REST endpoint here requires a valid identity token.
 * The WebSocket checks identity itself and is registered separately.
 */
export async function chatRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireIdentity);

  app.get("/api/chat/rooms", controller.listRooms);
  app.get("/api/chat/messages", controller.listMessages);
  app.post("/api/chat/messages", controller.postMessage);
}