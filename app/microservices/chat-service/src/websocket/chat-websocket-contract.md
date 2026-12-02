# Chat WebSocket contract

**Status: implemented** in `chat-service` (`websocket/chatSocket.ts`). The server side and the chat interface are built against this document, so changes should be agreed by both of us before either side relies on them.

## Purpose

- **REST sends messages and loads history.** `POST /api/chat/messages` and `GET /api/chat/messages?eventId=...`.
- **The WebSocket delivers new messages live** to everyone following an event's chat. It does not accept messages to send.

Chat is organised by **event**: every message belongs to one event, and the API always uses `eventId` (never a room ID).

## Connecting

- URL: `/api/chat/ws` (through the API gateway, like every other endpoint).
- Auth: the signed-in user's `squadsync-access` cookie, which the browser sends automatically. A script can use an `Authorization: Bearer <token>` header instead.
- On success the server sends `ready`. Messages the client sends before `ready` arrives are not lost; they are handled in order once the connection is authenticated.
- If the connection cannot be authenticated, the server closes it with code `1008` and reason `Valid authentication required`. If the token's user ID is not a supported integer, it closes with `1008` and `Unsupported identity`.
- A connection can follow several events at once.
- The user's identity always comes from the token. Messages never contain a user ID.

## Messages the client sends

Every message is JSON with a `type`. Unknown fields are rejected.

| type | fields | meaning |
|---|---|---|
| `join` | `eventId` | Start receiving live messages for this event. Runs the access check. |
| `leave` | `eventId` | Stop receiving messages for this event. |

`eventId` is a UUID. Joining an event you already follow, or leaving one you don't, is harmless.

```json
{ "type": "join", "eventId": "6f1c3a52-0b7e-4c1a-9d3e-2a8f5b7c9e10" }
{ "type": "leave", "eventId": "6f1c3a52-0b7e-4c1a-9d3e-2a8f5b7c9e10" }
```

## Messages the server sends

| type | fields | meaning |
|---|---|---|
| `ready` | `service`, `subject` | Connection accepted. Sent once, first. |
| `joined` | `eventId` | A `join` succeeded. |
| `left` | `eventId` | A `leave` was processed. |
| `message` | `message` | A new message in an event you have joined. |
| `error` | `code`, `message`, optional `eventId` | Something the client sent was rejected. |

`message.message` has the same shape the REST endpoints and the UI's `Message` type already use:

```json
{
  "type": "message",
  "message": {
    "id": "63856da9-c7ba-40e9-8b2b-7dca32751d6a",
    "eventId": "6f1c3a52-0b7e-4c1a-9d3e-2a8f5b7c9e10",
    "userId": "1",
    "text": "Running 10 minutes late",
    "at": "2026-11-29T22:35:57.124Z"
  }
}
```

`userId` is the sender's user ID as a string, or `"system"` for messages with no sender.

### Error codes

| code | when |
|---|---|
| `invalid_message` | Not valid JSON, an unknown `type` (including trying to send a chat message over the WebSocket), a missing or malformed `eventId`, or an unknown field. The connection stays open. |
| `not_found` | `join` for an event that does not exist or that the user may not access. The two cases look the same on purpose. |
| `internal_error` | The server failed to process an otherwise valid request. |

## Sending messages (REST)

`POST /api/chat/messages` with `{ "eventId": "<uuid>", "body": "<text>" }`.

- `body` is 1 to 500 characters after trimming whitespace.
- `201` returns the saved message. `400` means invalid input. `404` means the event does not exist or the user may not access it. `403` means the token's user ID is unsupported.
- The same `404` applies to `GET /api/chat/messages` for an event the user may not access.
- Sending does not require a WebSocket, and does not require joining the event first.

## Delivery rules

1. A client only receives an event's messages after it joins that event.
2. Every message saved for an event is pushed to every connection that has joined it, **including the sender's own connection**.
3. Because of rule 2, a sender that is also connected receives its message twice (the REST response and the pushed copy). Treat `id` as the unique key and ignore duplicates.
4. Messages are not replayed. The server keeps no record of what a connection has already seen.

## Recommended client flow

1. Open the connection.
2. `join` each event the user is viewing, and wait for `joined`.
3. **Then** load history with `GET /api/chat/messages?eventId=...`. Joining first means nothing sent in between is missed.
4. Merge history and pushed messages by `id`, and sort by `at`.
5. To send, call the REST endpoint. The message appears through the push (and in the REST response).
6. If the connection closes, reconnect, then repeat steps 1 to 3 for every event. Joins do not survive a reconnect.

## Not included in this version

- Typing indicators, read receipts, editing, and deleting messages.
- Delivery of history over the WebSocket (use REST).
- Keep-alive pings. Clients should reconnect when the connection closes.
- Sharing messages between multiple copies of the chat service. The plan is a single instance, so connections are tracked in memory.
- Re-checking access on a connection that is already following an event. Access is checked at `join` (and on every REST call), so a user who loses access keeps receiving pushes until they reconnect.

## Access rules

`join`, sending, and loading history all run the same access check (`canAccessEvent` in `services/chatService.ts`). For now it allows every signed-in user. The planned rule is **members of the squad that owns the event**, which needs data from the event and squad services and has not been agreed with the team yet. When it exists, a refused request gets `404` over REST and `not_found` over the WebSocket, and nothing else in this contract changes.

## Changes from the earlier WebSocket

The original handler accepted a bare `{ "eventId": "...", "body": "..." }`, saved it, and replied only to the sender. That is gone: the WebSocket no longer saves messages, and sending goes through REST. The UI did not use the WebSocket, so nothing in the interface needed migrating.
