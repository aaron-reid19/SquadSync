// All chat_db SQL lives here. Functions take a pool or a transaction client so
// services decide the transaction boundaries.
import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

export interface RoomRow {
  id: string;
  event_id: string | null;
  name: string;
}

export interface MessageRow {
  id: string;
  event_id: string;
  user_id: number | null; // null = a system message
  body: string;
  created_at: Date;
}

/** The room for an event, or undefined when none exists yet. */
export async function findRoomIdByEventId(db: Db, eventId: string) {
  return (await db.query<{ id: string }>(
    "SELECT id FROM chat_rooms WHERE event_id = $1 ORDER BY created_at LIMIT 1",
    [eventId],
  )).rows[0]?.id;
}

export async function insertRoom(db: Db, room: { eventId: string; createdBy: number; name: string }) {
  const result = await db.query<{ id: string }>(
    "INSERT INTO chat_rooms (event_id, created_by_user_id, name) VALUES ($1, $2, $3) RETURNING id",
    [room.eventId, room.createdBy, room.name],
  );
  return result.rows[0].id;
}

/** Adds a member. Returns false when they were already in the room. */
export async function addMember(db: Db, roomId: string, userId: number) {
  const result = await db.query(
    "INSERT INTO chat_room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [roomId, userId],
  );
  return Boolean(result.rowCount);
}

/** Rooms the user belongs to, newest first. */
export async function listRoomsForMember(db: Db, userId: number) {
  return (await db.query<RoomRow>(
    `SELECT r.id, r.event_id, r.name FROM chat_rooms r
      JOIN chat_room_members rm ON rm.room_id = r.id WHERE rm.user_id = $1 ORDER BY r.created_at DESC`,
    [userId],
  )).rows;
}

/** Every message in an event's room, oldest first. */
export async function listMessagesForEvent(db: Db, eventId: string) {
  return (await db.query<MessageRow>(
    `SELECT m.id, r.event_id, m.user_id, m.body, m.created_at
       FROM chat_messages m JOIN chat_rooms r ON r.id = m.room_id
      WHERE r.event_id = $1 ORDER BY m.created_at`,
    [eventId],
  )).rows;
}

/**
 * Saves a message. chat_messages has no event_id column, so the caller passes the
 * event ID and it is handed back in the result for the API response.
 */
export async function insertMessage(db: Db, message: { roomId: string; eventId: string; userId: number; body: string }) {
  const result = await db.query<MessageRow>(
    `INSERT INTO chat_messages (room_id, user_id, body) VALUES ($1, $2, $3)
     RETURNING id, $4::text AS event_id, user_id, body, created_at`,
    [message.roomId, message.userId, message.body, message.eventId],
  );
  return result.rows[0];
}