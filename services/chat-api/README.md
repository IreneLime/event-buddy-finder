# Chat and Notifications API

Express and Socket.IO chat with event membership read from the authoritative
PostgreSQL records owned by events-api. Chat messages, direct conversations,
and notifications persist in PostgreSQL across service restarts. Firebase sessions
are verified through the auth API. Demo identity headers are development-only.

## Run

Set the same `DATABASE_URL` for the events-api and chat-api implementations
now available together on main. Notification delivery
also requires all migrations described in
[real-time event notifications](../../docs/realtime-event-notifications.md).

```sh
pnpm install
pnpm dev:events
pnpm dev:chat
pnpm dev:web
```

The chat service listens on `127.0.0.1:4002`; `HOST`, `PORT`, and `WEB_ORIGIN`
configure it. The frontend uses `VITE_CHAT_API_URL`. The development command sets
`CHAT_DEV_MODE=true`: a demo ID such as `cathy` maps to the `demo-cathy` database
profile. Other existing database profiles work too; users/events are not limited
to hard-coded chat fixtures. For Firebase locally, run `CHAT_DEV_MODE=false pnpm dev:chat` and set `AUTH_API_URL` if the auth service is not on localhost:4003. Production uses the verified Firebase UID directly.

## Events API owns chat membership

- Create events through events-api `POST /events`. Every real event resolves to
  a deterministic `event-<database-id>` conversation on lookup/listing. No separate
  CreateGroupChat call or seeded chat is required. An unknown event is rejected.
- RSVP through events-api `PUT /events/:id/participation`. Only `interested` and
  `going` allow access. The creator has implicit access until an explicit RSVP
  overrides it; an explicit creator withdrawal also revokes access.
- Chat reads the same `events`, `event_participations`, and `app_users` rows on
  every history/member read, send, and recipient selection. Its in-memory member
  sets are rendering projections, never independent permission grants. Changes
  take effect on the next operation without waiting for a sync job or reconnect.
- After a committed withdrawal, REST reads/writes and already connected Socket.IO
  sends are rejected, and subsequent messages are not delivered to that user.
  Already received messages cannot be retracted from a client.
- Event-chat sends and RSVP upserts take the same event-scoped transaction
  advisory lock before reading or changing participation. A withdrawal that locks
  first commits before a waiting send checks the sender and recipients, including
  a creator's first withdrawal with no existing RSVP row.
- Messages commit before delivery and acknowledgement; failed commits emit no
  message and return a storage error. Concurrent reverse DM requests reuse one
  conversation through an ordered-pair advisory lock and the schema's unique index.
- Failed database lookups return 503 and never fall back to cached permissions.
  All authority reads complete before a message is saved or acknowledged.
- Joining/leaving from the frontend also writes through events-api. An RSVP update
  refreshes chat state and invalidates the open chat view. A lookup never silently
  re-enrolls a withdrawn user.
- Restarting chat preserves event membership and stable conversation IDs, while
  messages and direct conversations persist in PostgreSQL.
- The consolidated schema stores each direct chat's ordered pair in the two
  participant columns on `conversations`; event-chat membership is always
  derived from the event owner and current RSVP. Messages do not depend on a
  membership table, so leaving an event chat revokes access without deleting
  message history. Foreign keys restrict hard deletion of accounts referenced
  by chat history.
- The PostgreSQL persistence tests apply migrations 001–007 and verify that
  seeded event/direct history survives, direct chats use the consolidated
  participant columns, and a profile referenced by chat history cannot be
  hard-deleted.

## API

All routes except `/health` require a valid identity and database profile.

| Endpoint | Behavior |
| --- | --- |
| `GET /ListGroupChats` | Current user's event chats and direct conversations |
| `GET /events/:eventId/conversation` | Resolve a real event's chat; requires current membership |
| `GET /GetGroupChat/:id` | Conversation, current members, latest 50 messages |
| `GET /conversations/:id/members` | Current member list |
| `GET /conversations/:id/messages?limit=50&before=<id>` | Paginated history; limit 1–100 |
| `POST /conversations/:id/messages` | `{ body }`; same permission checks as Socket.IO |
| `DELETE /conversations/:id/messages/:messageId` | Permanently delete one of the caller's own messages; other members receive a live update |
| `POST /conversations/direct` | `{ userId }`; starts or opens a direct-message request with another profile |
| `PATCH /conversations/:id/request` | `{ action: "accept" | "decline" }`; only the recipient can answer a pending request |
| `GET /me/notifications?before=<id>` | Saved alerts, unread count, pagination |
| `PATCH /me/notifications/:id/read` | Mark only the caller's notification read |
| `PATCH /me/notifications/read-all` | Mark the caller's inbox read |

In integrated mode the legacy `POST /events/:eventId/conversation/membership`
only resolves an existing membership; it does not change RSVP status.
`PATCH /UpdateGroupChat/:id` and `DELETE /DeleteGroupChat/:id` return
`409 USE_EVENTS_API`. Development-only `POST /CreateGroupChat` resolves a real
owned event and cannot invent one. The standalone `createChatServer({ devMode:
true })` memory fixture remains for isolated tests; the normal startup always
injects `PostgresChats` and `PostgresEventMembership`, including in development.
Production startup requires an identity verifier, an authoritative membership
source, and persistent chat storage. `/health` reports `storage: postgresql`.

New direct conversations start as message requests. The recipient must accept
before either person can send messages; the recipient can decline instead.
Existing direct conversations remain accepted.

Socket.IO `message:send` accepts `{ conversationId, body }` and acknowledges a
saved message or error. The sender comes from the verified socket identity.
`message:created`, `message:deleted`, `conversations:changed`,
`notification:created`, and `notifications:changed` update connected clients.
Message bodies contain 1–2000
non-whitespace characters; request bodies are limited to 16 KB. Read receipts are
not implemented.

For a known chat, the frontend updates `lastMessage` and re-sorts its conversation
list directly from `message:created`, without refetching the chat list or inbox.
Duplicate or older deliveries cannot regress the preview, and an in-flight list
response preserves newer live messages. The server list remains authoritative
for membership: reconnects, RSVP/event changes, `conversations:changed`, and
messages for unknown chats refresh it.

## Socket.IO payload examples

The following example runs against the local development server with an existing
`demo-cathy` profile. Install/use `socket.io-client` in your client project. Resolve
a conversation through `GET /events/:eventId/conversation` or
`POST /conversations/direct` first; `event-7` below is an illustrative ID, not a
guaranteed seed ID. The server identifies the sender from the connection, so do
not put a sender ID in `message:send`.

```js
import { io } from 'socket.io-client'

const socket = io('http://127.0.0.1:4002', {
  auth: { demoUserId: 'cathy' }, // Local CHAT_DEV_MODE only.
})
socket.on('connect', () => {
  socket.timeout(8000).emit('message:send', {
    conversationId: 'event-7',
    body: 'Meet at the main entrance?',
  }, (transportError, result) => {
    if (transportError) { console.error('Acknowledgement timed out'); return }
    if (!result.ok) { console.error(result.error.code, result.error.message); return }
    console.log('Saved message:', result.data)
  })
})
socket.on('message:created', (message) => console.log('New message:', message))
socket.on('notification:created', (notification) => console.log('Event alert:', notification))
socket.on('conversations:changed', () => console.log('Reload conversation membership'))
socket.on('notifications:changed', () => console.log('Reload saved inbox/read state'))
socket.on('connect_error', (error) => console.error(error.message))
```

For Firebase-integrated deployments, use handshake `auth: { token: idToken }`
and REST `Authorization: Bearer <idToken>`, with the server's `verifyIdentity`
configured to verify that token. The supplied standalone startup is local-demo
only; production identity verification must be injected. A client-supplied
`demoUserId` or `x-demo-user-id` is never production authentication.

A successful acknowledgement has this shape. `message:created` carries exactly
the `data` object to the sender's and each eligible recipient's connected tabs,
after the database commit. IDs are strings and times are UTC ISO timestamps.

```json
{
  "ok": true,
  "data": {
    "id": "42",
    "conversationId": "event-7",
    "senderUserId": "cathy",
    "senderDisplayName": "Cathy Chen",
    "body": "Meet at the main entrance?",
    "createdAt": "2026-11-22T03:00:00.000Z"
  }
}
```

A socket rejection wraps the error; for example, sending after withdrawal:

```json
{
  "ok": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "Join this event before accessing its chat."
  }
}
```

REST errors return the inner `{ "code", "message" }` object with an HTTP status.
Socket acknowledgements use `ok: false` rather than an HTTP status.

| HTTP status | Code | Example cause |
| --- | --- | --- |
| 401 | `UNAUTHENTICATED` | Missing local identity or rejected authentication |
| 403 | `FORBIDDEN` | Withdrawn event participant, unrelated DM recipient, or conversation outsider |
| 400 | `INVALID_INPUT` | Empty body, non-string body, or body longer than 2000 characters after trimming |
| 400 | `INVALID_CURSOR` | Malformed message cursor or cursor from another conversation |
| 404 | `CONVERSATION_NOT_FOUND` | Unknown conversation |
| 503 | `CHAT_STORAGE_UNAVAILABLE` | Database lookup, message insert, or commit failure; failed sends emit no message |

`notification:created` carries a saved inbox item, for example:

```json
{
  "id": "91",
  "kind": "event_updated",
  "eventId": "7",
  "eventTitle": "Neighbourhood Music Night",
  "message": "Neighbourhood Music Night updated its location.",
  "createdAt": "2026-11-22T03:05:00.000Z"
}
```

Cancellation uses `kind: "event_cancelled"` and a message such as
`"Neighbourhood Music Night has been cancelled."`. `eventId` is the public alias
when present, otherwise the database ID string. `readAt` is omitted until read.
Event changes save alerts for interested, pending-approval, and going attendees,
excluding the actor and withdrawn/declined users. The outbox delivers to online
tabs; offline users retrieve the same saved IDs from the inbox after reconnect.
`conversations:changed` and `notifications:changed` carry no payload and require
an authoritative refresh. Known `message:created` deliveries update previews
locally; reconnect also refreshes membership, history, and inbox state.

## REST examples

These local examples require `CHAT_DEV_MODE=true`. Replace the conversation ID
with one returned by the API. For example, create/reuse a DM after a shared RSVP:

```sh
curl -sS http://127.0.0.1:4002/conversations/direct \
  -H 'x-demo-user-id: cathy' -H 'Content-Type: application/json' \
  -d '{"userId":"mina"}'
```

The `201` response is a conversation detail with `id: "direct-<database-id>"`,
`kind: "direct"`, `title`, `createdAt`, `memberCount`, optional `lastMessage`,
`members: [{ "userId", "displayName" }]`, and `messages: { "items", "nextCursor" }`.
Repeated or reverse requests reuse the same conversation. Load a history page:

```sh
curl -sS 'http://127.0.0.1:4002/conversations/event-7/messages?limit=2' \
  -H 'x-demo-user-id: cathy'
```

```json
{
  "items": [
    { "id": "41", "conversationId": "event-7", "senderUserId": "mina", "senderDisplayName": "Mina Park", "body": "See you there!", "createdAt": "2026-11-22T02:59:00.000Z" },
    { "id": "42", "conversationId": "event-7", "senderUserId": "cathy", "senderDisplayName": "Cathy Chen", "body": "Meet at the main entrance?", "createdAt": "2026-11-22T03:00:00.000Z" }
  ],
  "nextCursor": "41"
}
```

`items` is in chronological order. When `nextCursor` exists, pass
`?limit=2&before=41` to request older messages. It is omitted on the oldest page.
The limit defaults to 50 and must be between 1 and 100.

```sh
curl -sS http://127.0.0.1:4002/me/notifications -H 'x-demo-user-id: cathy'
curl -sS -X PATCH http://127.0.0.1:4002/me/notifications/91/read -H 'x-demo-user-id: cathy'
curl -i -X PATCH http://127.0.0.1:4002/me/notifications/read-all -H 'x-demo-user-id: cathy'
```

The inbox response is `{ "items": [<notification above>], "unreadCount": 1 }`,
with `nextCursor` only when another page exists. Pass `?before=<nextCursor>` for
older alerts. Reading one notification returns that item with `readAt`; reading
all returns `204` with no body. A user cannot read another account's notification.

## State across a chat service restart

| State | Behavior after restart |
| --- | --- |
| Saved group/DM messages, conversation IDs, direct members, latest-message previews | Restored from PostgreSQL; existing seeded history remains readable |
| Event chat access | Recomputed from current RSVP; historical sender membership cannot restore withdrawn access |
| Notification inbox, unread/read state, pending outbox deliveries | Preserved in PostgreSQL; reconnect loads saved state |
| Unsent drafts and live socket connections | Not stored by chat-api; the browser reconnects and reloads saved history |

## Verification

```sh
pnpm --filter @event-buddy/chat-api test
pnpm --filter @event-buddy/chat-api typecheck
```

The database regression runs the actual merged events API with real HTTP and
Socket.IO requests, using migrations 001–007 in a disposable database:

```sh
TEST_DATABASE_URL="$DATABASE_URL" pnpm --filter @event-buddy/chat-api test:membership
TEST_DATABASE_URL="$DATABASE_URL" pnpm --filter @event-buddy/chat-api test:persistence
```

`TEST_DATABASE_URL` must identify a PostgreSQL server on which the test user can
create a temporary database. The suite creates its own schema/profiles, exercises
real event creation and RSVP endpoints, verifies REST/socket revocation, restart,
and fail-closed behavior, and drops only its own test database. The general test
command skips these suites without `TEST_DATABASE_URL`; the explicit database
commands require it. Persistence tests restart the actual server process and
verify group/direct history, seeded data, pagination, withdrawal, and failed commits. `EVENTS_API_TEST_ROOT` optionally selects a separate events-api checkout for
compatibility testing; by default the suite uses this repository's events-api.
