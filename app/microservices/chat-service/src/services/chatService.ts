// Chat rules: room creation, membership, access, and message persistence. No HTTP, SQL, or sockets here.
import { EventEmitter } from "node:events";
import type pg from "pg";
import { pool, withTransaction } from "../shared/db.js";
import * as repo from "../repositories/chatRepository.js";
import type { MessageRow, RoomRow } from "../repositories/chatRepository.js";
import type { MessageResponse, RoomResponse } from "../schemas/chatSchemas.js";

type Db = pg.Pool | pg.PoolClient;

/** "not_found" covers both a missing event and one the user may not access, so IDs can't be probed. */
export type SendResult = { outcome: "sent"; message: MessageResponse } | { outcome: "not_found" };
export type HistoryResult = { outcome: "ok"; messages: MessageResponse[] } | { outcome: "not_found" };

// Tells the WebSocket layer about every saved message, so it can push it to
// connected clients without this file knowing anything about sockets.
const sentMessages = new EventEmitter();

/** Listeners run after a message is saved and must not throw. */
export function onMessageSent(listener: (message: MessageResponse) => void) {
  sentMessages.on("message", listener);
}

export function toMessageResponse(row: MessageRow): MessageResponse {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id == null ? "system" : String(row.user_id),
    text: row.body,
    at: row.created_at.toISOString(),
  };
}

function toRoomResponse(row: RoomRow): RoomResponse {
  return { id: row.id, eventId: row.event_id, name: row.name };
}

/**
 * Whether the user may read and post in an event's chat. Every entry point (history,
 * sending, joining over the WebSocket) calls this, so the real rule only has to be
 * written here. The plan is "members of the event's squad", which needs data from
 * the event and squad services. Until that is agreed, every signed-in user is allowed.
 */
export async function canAccessEvent(_userId: number, _eventId: string) {
  return true;
}

/** The room for an event. It is created the first time anyone needs it. */
async function ensureRoomForEvent(db: Db, eventId: string, createdBy: number) {
  return (await repo.findRoomIdByEventId(db, eventId))
    ?? (await repo.insertRoom(db, { eventId, createdBy, name: `Event ${eventId}` }));
}

/** Records the user as a participant in the room. Doing it twice changes nothing. */
async function joinRoom(db: Db, roomId: string, userId: number) {
  return repo.addMember(db, roomId, userId);
}

export async function listMyRooms(userId: number) {
  return (await repo.listRoomsForMember(pool, userId)).map(toRoomResponse);
}

export async function listEventMessages(userId: number, eventId: string): Promise<HistoryResult> {
  if (!(await canAccessEvent(userId, eventId))) return { outcome: "not_found" };
  const rows = await repo.listMessagesForEvent(pool, eventId);
  return { outcome: "ok", messages: rows.map(toMessageResponse) };
}

/**
 * Saves a message to an event's room. The room is created and the sender recorded
 * as a participant if needed. Room, participant, and message are saved together or
 * not at all. Once saved, the message is announced for live delivery.
 */
export async function sendMessage(userId: number, input: { eventId: string; body: string }): Promise<SendResult> {
  if (!(await canAccessEvent(userId, input.eventId))) return { outcome: "not_found" };
  const message = await withTransaction(async (client) => {
    const roomId = await ensureRoomForEvent(client, input.eventId, userId);
    await joinRoom(client, roomId, userId);
    const row = await repo.insertMessage(client, { roomId, eventId: input.eventId, userId, body: input.body });
    return toMessageResponse(row);
  });
  sentMessages.emit("message", message);
  return { outcome: "sent", message };
}