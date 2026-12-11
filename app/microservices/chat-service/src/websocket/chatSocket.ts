// Live connections: authenticate the upgrade, let clients follow events, and push new messages to them.
// Clients send messages with REST (POST /api/chat/messages); the WebSocket only delivers.
import type { FastifyInstance } from "fastify";
import { verifyIdentity } from "../auth.js";
import { clientMessageSchema } from "../schemas/chatSchemas.js";
import { SessionExpiredError } from "../clients/membershipClient.js";
import * as chat from "../services/chatService.js";
import { parseUserId } from "../userId.js";
import { broadcast, subscribe, unsubscribe } from "./subscriptions.js";

type ErrorCode = "invalid_message" | "not_found" | "session_expired" | "internal_error";

const ERROR_TEXT: Record<ErrorCode, string> = {
  invalid_message: "Invalid chat message",
  not_found: "Event not found",
  session_expired: "Your session has expired. Reconnect to keep following this event.",
  internal_error: "Something went wrong",
};

/** The WebSocket checks identity itself, so it is not part of chatRoutes. */
export async function chatSocket(app: FastifyInstance) {
  // Every saved message, from any sender, is pushed to the connections following its event.
  chat.onMessageSent((message) => broadcast(message.eventId, { type: "message", message }));

  app.get("/api/chat/ws", { websocket: true }, async (socket, request) => {
    const joined = new Set<string>();
    let open = true;

    // Resolves to the user once authenticated, or undefined if the connection was refused or closed.
    let resolveUser!: (actor: chat.Actor | undefined) => void;
    const user = new Promise<chat.Actor | undefined>((resolve) => {
      resolveUser = resolve;
    });

    const reply = (payload: unknown) => {
      try {
        socket.send(JSON.stringify(payload));
      } catch {
        // The connection is going away; nothing to tell it.
      }
    };
    const fail = (code: ErrorCode, eventId?: string) =>
      reply({ type: "error", code, message: ERROR_TEXT[code], ...(eventId ? { eventId } : {}) });

    // Handles one client message. Never throws.
    async function handle(actor: chat.Actor, raw: { toString(): string }) {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString());
      } catch {
        return fail("invalid_message");
      }
      const parsed = clientMessageSchema.safeParse(json);
      if (!parsed.success) return fail("invalid_message");
      const { type, eventId } = parsed.data;

      try {
        if (type === "join") {
          if (!(await chat.canAccessEvent(actor, eventId))) return fail("not_found", eventId);
          if (!open) return; // the client left while we were checking access
          subscribe(eventId, socket);
          joined.add(eventId);
          reply({ type: "joined", eventId });
        } else {
          unsubscribe(eventId, socket);
          joined.delete(eventId);
          reply({ type: "left", eventId });
        }
      } catch (error) {
        if (error instanceof SessionExpiredError) return fail("session_expired", eventId);
        app.log.error({ err: error }, "chat websocket message failed");
        fail("internal_error", eventId);
      }
    }

    socket.on("close", () => {
      open = false;
      resolveUser(undefined);
      for (const eventId of joined) unsubscribe(eventId, socket);
      joined.clear();
    });

    // Listen straight away: a client may send before authentication finishes, and
    // those messages must not be lost. They are handled one at a time, in order,
    // once the user is known.
    let queue: Promise<void> = Promise.resolve();
    socket.on("message", (raw: { toString(): string }) => {
      queue = queue
        .then(async () => {
          const actor = await user;
          if (actor) await handle(actor, raw);
        })
        .catch(() => undefined);
    });

    const identity = await verifyIdentity(request);
    if (!identity) {
      resolveUser(undefined);
      socket.close(1008, "Valid authentication required");
      return;
    }
    const userId = parseUserId(identity.subject);
    if (userId === undefined) {
      resolveUser(undefined);
      socket.close(1008, "Unsupported identity");
      return;
    }

    reply({ type: "ready", service: "chat", subject: identity.subject });
    resolveUser({ userId, token: identity.token });
  });
}