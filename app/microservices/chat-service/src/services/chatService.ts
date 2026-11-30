// Chat rules: room creation, membership, and message persistence. No HTTP or SQL here.
import type pg from "pg";
import { pool, withTransaction } from "../shared/db.js";
import * as repo from "../repositories/chatRepository.js";
import type { MessageRow, RoomRow } from "../repositories/chatRepository.js";
import type { MessageResponse, RoomResponse } from "../schemas/chatSchemas.js";

type Db = pg.Pool | pg.PoolClient;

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

/** The room for an event. It is created the first time anyone needs it. */
async function ensureRoomForEvent(db: Db, eventId: string, createdBy: number) {
  return (await repo.findRoomIdByEventId(db, eventId))
    ?? (await repo.insertRoom(db, { eventId, createdBy, name: `Event ${eventId}` }));
}

/**
 * Adds the user to a room. Joining a room you are already in changes nothing.
 * Today anyone may join any room; the "who is allowed in" rule belongs here.
 */
async function joinRoom(db: Db, roomId: string, userId: number) {
  return repo.addMember(db, roomId, userId);
}

export async function listMyRooms(userId: number) {
  return (await repo.listRoomsForMember(pool, userId)).map(toRoomResponse);
}

export async function listEventMessages(eventId: string) {
  return (await repo.listMessagesForEvent(pool, eventId)).map(toMessageResponse);
}

/**
 * Saves a message to an event's room. The room is created and the sender joined
 * if needed. Room, membership, and message are saved together or not at all.
 * Both the REST endpoint and the WebSocket use this.
 */
export async function sendMessage(userId: number, input: { eventId: string; body: string }) {
  return withTransaction(async (client) => {
    const roomId = await ensureRoomForEvent(client, input.eventId, userId);
    await joinRoom(client, roomId, userId); // the membership check will go here
    const row = await repo.insertMessage(client, { roomId, eventId: input.eventId, userId, body: input.body });
    return toMessageResponse(row);
  });
}