import { z } from "zod";

/** Largest message a user can send, in characters (after trimming). */
export const MAX_MESSAGE_LENGTH = 500;

// Used by the REST endpoint and the WebSocket.
export const sendMessageSchema = z
  .object({
    eventId: z.uuid(),
    body: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  })
  .strict();

// What a client can send over the WebSocket. Sending messages is done with REST.
export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("join"), eventId: z.uuid() }).strict(),
  z.object({ type: z.literal("leave"), eventId: z.uuid() }).strict(),
]);

// eventId is optional here: asking for history without one returns an empty list.
export const messageQuerySchema = z.object({ eventId: z.uuid().optional() });

/** Matches the UI's `Message` type. `userId` is "system" for messages with no sender. */
export interface MessageResponse {
  id: string;
  eventId: string;
  userId: string;
  text: string;
  at: string; // ISO timestamp
}

export interface RoomResponse {
  id: string;
  eventId: string | null;
  name: string;
}