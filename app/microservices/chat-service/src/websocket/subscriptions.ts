// Who is following which event. Lives in memory, which is fine while the chat
// service runs as a single instance. Nothing here touches the database.

/** Anything a message can be pushed to (a WebSocket). */
export interface Subscriber {
  send(data: string): void;
}

const subscribers = new Map<string, Set<Subscriber>>();

export function subscribe(eventId: string, socket: Subscriber) {
  let set = subscribers.get(eventId);
  if (!set) subscribers.set(eventId, (set = new Set()));
  set.add(socket);
}

export function unsubscribe(eventId: string, socket: Subscriber) {
  const set = subscribers.get(eventId);
  if (!set) return;
  set.delete(socket);
  if (set.size === 0) subscribers.delete(eventId);
}

/** Pushes a payload to everyone following the event. One failing socket never affects the rest. */
export function broadcast(eventId: string, payload: unknown) {
  const data = JSON.stringify(payload);
  for (const socket of subscribers.get(eventId) ?? []) {
    try {
      socket.send(data);
    } catch {
      // A dead socket is removed when its close event fires.
    }
  }
}