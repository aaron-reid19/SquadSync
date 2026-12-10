// Asks other services who may see an event. Calls carry the user's own token, so each
// service applies its normal login check and no extra credentials are needed.

const REQUEST_TIMEOUT_MS = 3000;

export const eventServiceUrl = process.env.EVENT_SERVICE_URL?.trim().replace(/\/+$/, "");
export const squadServiceUrl = process.env.SQUAD_SERVICE_URL?.trim().replace(/\/+$/, "");

/** Another service rejected the user's token, usually because it expired while a WebSocket stayed open. */
export class SessionExpiredError extends Error {
  constructor() {
    super("The user's token was rejected by an upstream service");
  }
}

async function get(baseUrl: string | undefined, name: string, path: string, token: string) {
  if (!baseUrl) throw new Error(`${name} is not configured`);
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 401) {
    await response.body?.cancel();
    throw new SessionExpiredError();
  }
  return response;
}

/** The squad that owns an event, or undefined when the event does not exist. */
export async function getEventSquadId(token: string, eventId: string): Promise<string | undefined> {
  const response = await get(eventServiceUrl, "EVENT_SERVICE_URL", `/api/events/${encodeURIComponent(eventId)}`, token);
  if (response.status === 404) {
    await response.body?.cancel();
    return undefined;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`event-service returned ${response.status}`);
  }
  const body = (await response.json()) as { squadId?: unknown };
  if (typeof body.squadId !== "string") throw new Error("event-service response had no squadId");
  return body.squadId;
}

/** Whether the user belongs to the squad. Squad-service answers 404 for non-members. */
export async function isSquadMember(token: string, squadId: string): Promise<boolean> {
  const response = await get(squadServiceUrl, "SQUAD_SERVICE_URL", `/api/squads/${encodeURIComponent(squadId)}`, token);
  await response.body?.cancel();
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`squad-service returned ${response.status}`);
  return true;
}