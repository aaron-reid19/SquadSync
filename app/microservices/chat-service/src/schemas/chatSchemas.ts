// Response shapes for the chat API. Request validation (zod) is added here in a later step.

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
