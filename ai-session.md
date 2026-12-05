# AI Interaction Record

These examples describe database integration and debugging work we did with AI's assistance.

## 1. Consolidating the database from 13 tables to six

### Prompt

We want to simplify our database from 13 tables to six while preserving the features in our project scope. Review the entire schema, identify which tables and relationships can be consolidated, and explain the tradeoffs.

### AI Response

Keep six application tables: `app_users`, `events`, `event_participations`, `conversations`, `messages`, and `notifications`. Replace the fixed category catalog and join tables with checked category arrays on users and events. Store direct-chat participants as an ordered pair on the conversation, derive event-chat access from the organizer and RSVP, and move outbox publication state into `notifications.published_at`. Remove group-related tables only after confirming that unsupported group records are absent. Backfill supported data transactionally and update the dependent service queries, Prisma models, seeds, and database diagrams.

The main tradeoff is a simpler schema tailored to the current application in exchange for less flexibility as requirements grow:

- **Category arrays instead of category and join tables:** Profile and event queries need fewer joins, and PostgreSQL checks can enforce the fixed catalog. However, categories are no longer independently managed records. Adding, renaming, or attaching metadata to categories requires coordinated application and database changes. A normalized category model would be preferable if administrators needed to manage categories dynamically.
- **Two participant columns instead of direct-chat membership rows:** An ordered user pair makes two-person conversations compact and allows a unique index to prevent duplicate DMs. It cannot represent a conversation with three or more participants; that feature would require a membership table again. Deriving event-chat membership from RSVPs also avoids duplicated membership state, but ties chat access to participation rules and requires those rules to remain consistent across services.
- **Publication state on the notification row instead of a separate outbox:** Keeping `published_at` with the inbox record simplifies the worker query and removes a second row to maintain for each alert. The inbox and publisher now share the same record and lifecycle, so future retention or delivery-channel requirements need to account for both. This change does not guarantee browser receipt: publication state records publisher progress, while the saved inbox supports later retrieval.
- **Removing group-related tables:** This reduces ownership and permission logic for the agreed scope of individually organized events. It also removes support for group profiles, group roles, and group-owned events. Existing group data must be resolved or exported before migration; silently deleting it would not preserve functionality.

Fewer tables do not automatically mean faster queries. The benefit here is simpler queries and fewer duplicated relationships for the current feature set. The cost includes coordinated changes across services sharing the schema and a one-way migration that needs a tested backup for rollback. Keep foreign keys, uniqueness checks, and migration preflight checks even when reducing the table count. [Documented tradeoffs](docs/database-consolidation.md#tradeoffs-and-limits)

### What Your Team Did With It

We implemented the six-table schema and updated the Prisma models, service queries, and seeds, accepting its limits for our project scope. [PR #15](https://github.com/IreneLime/event-buddy-finder/pull/15). During human review, we found that cascading user deletion could erase chat history. We changed the relevant foreign keys to `ON DELETE RESTRICT`. [Review and correction](https://github.com/IreneLime/event-buddy-finder/pull/15#discussion_r4656442337). We reviewed migration checks and used the PostgreSQL service tests and two-user Chromium workflow documented in PR #14. Chat still used memory storage at this stage, so these checks did not verify PostgreSQL message persistence. [Verification scope](https://github.com/IreneLime/event-buddy-finder/pull/14)

## 2. Preventing delayed HTTP responses from overwriting live chat previews

### Prompt

A new chat message updates the conversation preview through Socket.IO, but a delayed conversation-list response can replace it with an older message. Incoming messages also trigger unnecessary list reloads. Can you help us understand the situation and fix the behavior?

### AI Response

This is a race between two independent update paths: the conversation list loaded through REST and new messages delivered through Socket.IO. For example, a list request starts while message A is the latest message. Before that request finishes, message B arrives through the socket and updates the preview. If the older HTTP response then replaces the entire list, the preview goes back to A. Socket.IO preserves ordering within its event stream, but it cannot order events relative to independent HTTP responses.

You should merge updates according to message freshness while continuing to let the server determine conversation membership:

1. **Update known conversations directly.** When `message:created` arrives for a conversation already in the list, update its `lastMessage` if the incoming message is newer, then reorder the list. Avoid requesting the whole conversation list and inbox for each message. Notification events can update the inbox separately.
2. **Merge delayed list responses with current previews.** Keep access to the latest conversation state in a ref so asynchronous handlers do not rely on an old render's snapshot. When a REST response arrives, compare each returned conversation's last message with the current preview and keep the newer one. A request-generation check can reject superseded list requests, but it does not by itself protect a newer socket update from an older HTTP snapshot.
3. **Handle duplicate and tied messages.** Compare message timestamps first and use numeric message IDs when timestamps match. Otherwise, a delayed message with ID `9` could incorrectly replace ID `10` under ordinary string comparison. Merge transcript messages by their saved IDs so an acknowledgement, socket push, and history response do not display the same record multiple times. This does not make separate send attempts idempotent.
4. **Preserve authoritative membership.** Merge previews only for conversations returned by the server; do not union the response with every cached conversation, which could restore a chat the user has left. Fetch the authoritative list for an unknown conversation, a membership-change event, or a reconnect. Client-side previews do not replace server permission checks.
5. **Preserve the open conversation and draft.** Apply incoming messages without remounting the conversation or composer. Reproduce the race in a regression test by holding an old HTTP response, delivering a newer socket message, and then releasing the response. Also check duplicate delivery, tied timestamps, removal after withdrawal, and whether an unsent draft survives live updates.

### What Your Team Did With It

We updated known conversation previews directly from socket messages and merged delayed REST responses with the latest state, avoiding list and inbox requests for every message. We added numeric ID comparison when timestamps match and kept the server's conversation list authoritative so cached chats do not reappear after withdrawal. We added a regression that delays an old list response, delivers a newer socket message, and checks that releasing the response does not overwrite the preview. We also added checks for duplicate and older messages, tied timestamps, 25 additional conversations, and preservation of the composer and unsent draft. These React/Socket.IO tests cover the specified cases.


## 3. Debugging a direct message that never opens from a public profile

### Prompt

After two users RSVP to the same event, clicking Message on another user's public profile repeatedly starts the direct-conversation request, but the chat composer never opens. Can you help us understand the situation and fix the behavior?

### AI Response

The loading loop comes from using the same React effect for two different tasks: initiating a direct conversation and refreshing conversation history. Creating a conversation emits `conversations:changed`, which increases the chat revision. Because the initiation effect depends on that revision, the socket event can trigger its cleanup before the creation response arrives. The response handler then treats the result as inactive and skips navigation, while the next effect run starts another request. The server may have created the conversation successfully even though the browser never opens it.

Separate these responsibilities so that a membership notification can refresh existing data without restarting conversation creation:

1. **Isolate DM initiation.** Use a dedicated component for the profile-to-DM route. It should resolve the target user to a conversation once, then navigate to the canonical conversation ID returned by the server. Keep history refreshes in the conversation view rather than making creation depend on the chat revision.
2. **Reuse the pending request.** Store the creation promise in a ref. React StrictMode can replay effect setup and cleanup during development; the next setup should attach to the same pending request instead of issuing another one. Keep a local active flag to prevent a response from navigating after that effect has been cleaned up. The ref covers effect replays within the mounted component, not arbitrary remounts or network retries.
3. **Make failure recovery explicit.** If initiation fails, display the error and a Try again action. On that action, clear the stored promise and trigger a new attempt. Otherwise, a rejected promise would be reused indefinitely. Avoid automatic retry loops that repeatedly contact the server without user action.
4. **Keep navigation separate from messaging permission.** Resolving a conversation does not mean the user can immediately send. Under the current message-request flow, show the pending state and wait for recipient acceptance before exposing the composer. Let the server enforce those permissions and reuse the canonical conversation for the same user pair.

To verify the race, deliberately deliver `conversations:changed` before resolving the creation request and check that one click still completes navigation with one initiation request. Also test a single service failure followed by an explicit retry, then use two browser sessions to verify recipient acceptance, first-message delivery, conversation reuse, and history after a service restart.

### What Your Team Did With It

We separated DM initiation from history refreshes, reused the pending request under StrictMode, and added an explicit retry action. [Fix commit](https://github.com/IreneLime/event-buddy-finder/commit/a594a1c3ee1ab6f5bda9990054a7b14b6d753e93)
We updated the outdated retry test to inject one HTTP 503 failure and expect a pending message request after retry, preserving recipient acceptance. [Test correction](https://github.com/IreneLime/event-buddy-finder/commit/7f5223eb9d219db0166ca6f535cd69a8ad7bc232)
We added a regression that delivers the socket event before the creation response and checks that initiation runs once. We also added browser checks for acceptance, message delivery, conversation reuse, and restart recovery. [Recorded validation](https://github.com/IreneLime/event-buddy-finder/pull/24)
