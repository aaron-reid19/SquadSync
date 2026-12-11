// The access rule: only members of the squad that owns an event can use its chat.
// Event-service knows an event's squad and squad-service knows its members, so this
// asks them. Only "yes" answers are remembered, so a user who has just joined the
// squad (or just had an event created) is let in immediately.
import { eventServiceUrl, getEventSquadId, isSquadMember, squadServiceUrl } from "../clients/membershipClient.js";

/** Who is asking. `token` is their login token, forwarded to the other services. */
export interface Actor {
  userId: number;
  token: string;
}

const configured = Boolean(eventServiceUrl && squadServiceUrl);
if (!configured && process.env.NODE_ENV !== "production") {
  console.warn(
    "chat-service: EVENT_SERVICE_URL / SQUAD_SERVICE_URL are not set, so access checks are OFF " +
      "and every signed-in user can use every event's chat (development only).",
  );
}

const MEMBERSHIP_TTL_MS = 60_000; // a user removed from a squad can keep access for up to this long
const MAX_CACHE_ENTRIES = 10_000;

const squadByEvent = new Map<string, string>(); // an event never changes squad, so this is kept
const memberUntil = new Map<string, number>(); // "userId:squadId" -> time the "yes" expires

function remember<K, V>(map: Map<K, V>, key: K, value: V) {
  if (map.size >= MAX_CACHE_ENTRIES) map.clear();
  map.set(key, value);
}

/**
 * Whether the actor may read and post in an event's chat. Returns false for an event that
 * does not exist and for one the user may not access, so the two look the same.
 * Throws when another service cannot be reached (the caller fails closed), and throws
 * SessionExpiredError when the actor's token is no longer accepted.
 */
export async function canAccessEvent(actor: Actor, eventId: string): Promise<boolean> {
  if (!configured) return true; // development without the other services running

  let squadId = squadByEvent.get(eventId);
  if (!squadId) {
    squadId = await getEventSquadId(actor.token, eventId);
    if (!squadId) return false;
    remember(squadByEvent, eventId, squadId);
  }

  const key = `${actor.userId}:${squadId}`;
  if ((memberUntil.get(key) ?? 0) > Date.now()) return true;
  if (!(await isSquadMember(actor.token, squadId))) return false;
  remember(memberUntil, key, Date.now() + MEMBERSHIP_TTL_MS);
  return true;
}