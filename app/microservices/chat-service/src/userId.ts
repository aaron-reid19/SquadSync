const MAX_INT4 = 2_147_483_647;

/**
 * Identity tokens carry the auth_db user ID (an integer) as the JWT subject.
 * Returns undefined for anything that isn't a plain positive integer that fits the column.
 * Used by both the REST controller and the WebSocket.
 */
export function parseUserId(subject: string | undefined): number | undefined {
  if (!subject || !/^[1-9][0-9]{0,9}$/.test(subject)) return undefined;
  const id = Number(subject);
  return id <= MAX_INT4 ? id : undefined;
}