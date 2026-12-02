# Event Buddy Finder

Event Buddy Finder is a web application for discovering events and meeting other attendees in the Greater Toronto Area (GTA). Visitors can browse public listings. Registered users can RSVP, coordinate in event chats, and publish their own events.

## Team Information


| Team member | Student number | Email                                                                 |
| ----------- | -------------- | --------------------------------------------------------------------- |
| Bella Huang | 1007243715     | [bella.huang@mail.toronto.ca](mailto:bella.huang@mail.toronto.ca)     |
| Cathy Chen  | 1006712675     | [mycathy.chen@mail.utoronto.ca](mailto:mycathy.chen@mail.utoronto.ca) |
| Grace Li    | 1007098533     | [mengshu.li@mail.utoronto.ca](mailto:mengshu.li@mail.utoronto.ca)     |
| Irene Li    | 1007033620     | [ireneyr.li@mail.utoronto.ca](mailto:ireneyr.li@mail.utoronto.ca)     |


## Motivation

People often discover an event before they know anyone who plans to attend. Friends may be unavailable or have different interests, and attending an unfamiliar activity alone can be a barrier. The project gives attendees a way to connect through the listing and organizers a place to answer questions and share updates.

A guest can check a pottery workshop's date and location before registering, then join its chat to arrange where to meet. If an organizer moves the meeting point for a neighbourhood walk, attendees can retrieve the update from their inbox even if they missed the live alert.

## Objectives

- Support public event discovery through searchable cards, a calendar, and a map.
- Let organizers manage their own listings and attendees manage their own RSVPs.
- Support attendee coordination through real-time event chats, direct messages, and a persistent notification inbox.

The initial project scope focuses on individual organizers and attendee coordination. Group-managed events, waitlists, automated matching, recommendations, and payments are outside that scope.

The end-to-end objective was a two-account workflow. An organizer publishes an event with a cover image. An attendee finds it, marks interest, and exchanges messages with the organizer. An event change or cancellation then reaches the attendee as both a live and a saved alert. This workflow exercises the course requirements for TypeScript, server-side authorization, relational data, cloud file storage, and real-time communication.

## Technical Stack and Architecture

Event Buddy Finder follows **Option B**, with a React single-page application and a separate Node.js and Express backend, both written in TypeScript. The backend has five services organized by responsibility and one shared PostgreSQL database. Firebase Authentication provides user identity, DigitalOcean Spaces stores images, and Socket.IO delivers live chat and event alerts.

```mermaid
flowchart LR
    Web["React and TypeScript"]
    Firebase["Firebase Authentication"]
    DB[("PostgreSQL")]
    Spaces[("DigitalOcean Spaces")]
    Tiles["OpenStreetMap tiles"]
    subgraph API["Node.js backend · Express and TypeScript"]
        Auth["Auth API"]
        Users["User API"]
        Events["Events API"]
        Chat["Chat API"]
        Images["Image API"]
    end
    Web <-->|"Sign-in and ID token"| Firebase
    Web -->|"Map tiles"| Tiles
    Web -->|"HTTP profiles and history"| Users
    Web -->|"HTTP events and RSVPs"| Events
    Web <-->|"HTTP history and inbox · Socket.IO updates"| Chat
    Web <-->|"HTTP upload and signed URL request"| Images
    Web -->|"Signed image download"| Spaces
    Auth -->|"Firebase Admin verification"| Firebase
    Events -->|"Firebase Admin verification"| Firebase
    Users -->|"Verify identity"| Auth
    Chat -->|"Verify identity"| Auth
    Images -->|"Verify identity"| Auth
    Users <-->|"Profiles and history"| DB
    Events <-->|"Events and attendance"| DB
    Chat <-->|"Membership, messages and inbox"| DB
    DB -->|"LISTEN / NOTIFY"| Chat
    Images <-->|"Ownership and image keys"| DB
    Images <-->|"S3-compatible API"| Spaces
```

### Frontend and service interfaces

The frontend in `apps/web` uses **Vite** for development and builds, **React Router** for navigation, and **Tailwind CSS** for styling. Explore renders event records as cards, a calendar, or an interactive **Leaflet** map with **OpenStreetMap** tiles. The Firebase Web SDK handles browser sign-in, and the Socket.IO client receives messages and notifications. Shared React state keeps the bell count and inbox in sync when alerts arrive. A **pnpm** workspace contains the web app, APIs, and shared TypeScript contracts. Services validate incoming data at runtime, including Zod request schemas in the Events, User, and Image APIs.

| Service | Responsibility |
| --- | --- |
| Auth API | Verifies Firebase ID tokens with the Admin SDK and exposes the authenticated UID, email, and verification status. |
| User API | Creates and edits profiles and serves public profiles and paginated past events. Public responses omit private profile details. |
| Events API | Lists and filters events, records RSVPs, and checks owner permissions for editing and cancellation. It verifies tokens directly with the Firebase Admin SDK. |
| Chat API | Checks conversation access, persists messages, serves history and the inbox over HTTP, and delivers updates over Socket.IO. |
| Image API | Receives multipart uploads through Multer, checks ownership and file contents and size, and uses the shared storage package to access Spaces. |

The service split let the team develop against shared contracts. It also adds startup configuration and requires coordination when a schema change affects several services.

### How the components work together

**Sign-in and participation.** Firebase handles email/password sign-in and email verification. The browser presents the ID token with protected HTTP requests and when connecting to Socket.IO. Users, Images, and Chat delegate identity verification to the Auth API in the integrated setup. Each service enforces permissions using the verified identity. Guests can browse listings. An authenticated attendee's RSVP is written by Events and read by Chat when checking event access. Withdrawing ends attendee access and future live delivery even on an existing socket connection.

**Event creation and image upload.** The browser first creates the listing through the Events API, then sends the selected cover to the Image API. The Image API validates the file bytes and checks ownership, uploads a private object via the S3-compatible API, and saves the object key in PostgreSQL. To display a cover, the second browser requests a temporary signed URL and downloads directly from Spaces. The application can retry the cover upload after a successful event creation. Profile photos use the same storage path. [Storage flow](images/cloud-storage-flow-simple.png)

**Chat and alerts.** The Chat API checks event ownership and current RSVP state for event conversations. A direct conversation requires recipient acceptance before messaging. Messages are committed before acknowledgment and broadcast, and clients can retrieve saved history over HTTP. For a meaningful edit or cancellation, a PostgreSQL trigger writes alerts for eligible participants in the same transaction as the event change. The Chat API listens for a PostgreSQL signal and pushes alerts into authenticated per-user Socket.IO rooms. A recovery poll checks for pending alerts after missed signals. The saved inbox provides access after reconnecting, and alert IDs let the frontend deduplicate repeated delivery. [Chat API](services/chat-api/README.md) · [Notification delivery](docs/realtime-event-notifications.md)

**Verification.** The browser suites exercise sign-in, discovery, RSVP, two-user chat, and live and saved alerts. The notification suite checks that inbox entries and read state survive a Chat API restart. PostgreSQL-backed service tests check that rejected edits leave event records intact, a rolled-back event update produces no alert, and withdrawing an RSVP revokes access on an existing socket. The recorded cloud check verifies the cover download byte for byte and documents cleanup on replacement and removal. [CI workflow](.github/workflows/ci.yml) · [Event notification tests](services/events-api/tests/event-notifications.test.ts) · [Chat membership tests](services/chat-api/tests/event-membership.test.ts) · [Cloud round trip](docs/spaces-roundtrip-verification.md)

### Final PostgreSQL schema

The services query one PostgreSQL database using `pg`. SQL migrations define constraints, indexes, and triggers. The database workspace also provides Prisma models and generated types. The final schema has six application tables.

| Table | Purpose and key relationships |
| --- | --- |
| `app_users` | Profiles keyed by Firebase UID, including preferences and an optional image object key. |
| `events` | Listing, schedule, location, status, and cover object key. The organizer references `app_users`. |
| `event_participations` | RSVP state with one row per event and user, enforced by the composite primary key. |
| `conversations` | One event conversation per event or one direct conversation per ordered user pair, with direct-request state. |
| `messages` | Message body, time, conversation, and sender. An index supports paginated conversation history. |
| `notifications` | Recipient, related event or conversation, alert content, read timestamp, and publication timestamp. |

The design derives event-chat access from event ownership and RSVPs, so participation and access use the same data. The fixed category catalog fits indexed PostgreSQL arrays on profiles and events. Notification delivery state lives on the same row as the inbox item, so live publication and later reads reference the same alert. Sharing the database enables direct relational queries and transactional event alerts, with the tradeoff that schema updates must be coordinated across services. [Schema decisions and tradeoffs](docs/database-consolidation.md)

![Entity-relationship diagram of the six PostgreSQL application tables](images/database-erd.png)

### API Reference

- [Auth API](services/auth-api/README.md)
- [User API](services/user-api/README.md)
- [Events API](services/events-api/README.md)
- [Chat and Notifications API](services/chat-api/README.md)
- [Image API](services/image-api/README.md)

These public requests search scheduled Toronto listings and list supported categories in native mode. The search matches event text and location fields. The Docker deployment exposes the Events API on port `14001`.

```sh
curl --get 'http://localhost:4001/events' \
  --data-urlencode 'city=Toronto' \
  --data-urlencode 'search=walk' \
  --data-urlencode 'page=1' \
  --data-urlencode 'limit=10'
curl 'http://localhost:4001/categories'
```

The event collection returns `items`, `page`, `limit`, and `total`. Protected browser requests attach the Firebase ID token as a bearer credential. Event creation uses `POST /events`, while a change of attendance uses `PUT /events/:id/participation` with a body such as `{"status":"interested"}`. Event cover uploads use a separate multipart request to `POST /events/:id/image` on the Image API, with the file in the `image` field.

## Features


| Feature                      | What the application supports                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public event discovery       | Visitors can search by keyword, filter by date, category, city, location, and price, and view results in cards, a monthly calendar, or a map.                                                 |
| Accounts and profiles        | Users register and verify their email before setting up a profile with a display name, bio, preferred categories, and optional photo. Public profiles show past events marked Going.          |
| Event management and uploads | Organizers can publish, edit, or cancel their own events and add a venue, date and time, notes, and an optional cover image. The app stores covers and profile photos in DigitalOcean Spaces. |
| Participation                | Attendees can mark an event Interested or Going, switch between the two, or withdraw. Event details show the combined count of interested and going attendees.                                |
| Real-time communication      | Attendees can chat in event rooms, request a direct conversation with another user, and return to saved chat history.                                                            |
| Notifications                | Users receive event update, cancellation, and incoming message alerts. The inbox stores notifications for later, and users can enable browser alerts while the app is open.                   |


The project implements two of the course's advanced features, **authentication and authorization** and **real-time functionality**. It demonstrates them through verified accounts, organizer-only edits, RSVP-based chat access, and live messages and alerts backed by PostgreSQL.

### Discovery and participation

Explore shows upcoming events in the selected city. Search matches listing text, venue, address, and categories. The location field narrows results by venue or address, and **Filters** narrows results by date or price. Visitors can sort by soonest, popularity, or price. The calendar groups results by start date. The map pins events with coordinates, and a detail page can show an approximate city map when a listing has only a venue name.

The event's participant count includes attendees marked **Interested** or **Going**. Either status grants access to event chat, and selecting the active status again withdraws the RSVP. The event's cancellation status is independent of its RSVPs. Cancellation removes the event from scheduled results and keeps the detail page accessible from saved alerts.

### Profiles, photos, and alerts

After email verification, the app refreshes the Firebase ID token and checks for an existing profile. Submitting the setup form creates a PostgreSQL profile keyed by the Firebase user ID. Users can edit their display name, bio, and preferences and browse other profiles' public event histories.

Users can add, replace, or remove photos on their own profiles and events. The form saves the record before uploading its image, so a failed upload can be retried against the same record. The Image API validates file contents, records the object key in PostgreSQL, and cleans up old objects during replacement or deletion. Public image views use signed URLs and fall back to initials or event artwork.

The notification bell shows unread updates. Event alerts can identify changes to timing, location, or other listing details, and chat alerts link to the conversation. Opening an alert marks it read. The inbox supports filtering unread items, marking all read, and loading older entries. Optional browser alerts require permission and an open app tab.

## User Guide

1. **Event discovery.** Guests and signed-in users can open **Explore**, choose a GTA city, and search or filter by category, date, and location. They can switch between **Cards**, **Calendar**, and **Map** and open an event to see its venue, time, organizer, and attendance information.
2. **Account and profile setup.** A new user opens **Sign in**, chooses **Register**, and submits the form with **Create account**. The user follows the email verification link, returns to the app, and selects **I’ve verified my email** before completing the profile and optionally adding an image. **My profile** shows the user's profile and participation history.
3. **RSVP and chat.** An attendee selects **Interested** or **Going** on an event page and can select the active status again to withdraw. Attendees can select **Open event chat** to coordinate with the group, or start a direct conversation through the message button beside a chat member or **Message** on another user’s public profile. The recipient must accept the request before either person can send messages. Both conversation types are available under **Chats**.
4. **Event management.** An organizer selects **Create event**, enters the title, description, category, date, city, and venue, and selects **Post event**. The form accepts an optional JPEG, PNG, or WebP cover up to 5 MB. On the event page, the organizer can select **Edit event** to make changes or select **Cancel event** and **Confirm cancellation** to cancel it.
5. **Notifications.** The bell menu and **Notifications** page show alerts that link to the related event or conversation. Users can select **Enable browser alerts** under **Browser notifications** to receive desktop alerts while the app is open. The two-account walkthrough includes a cancellation alert check.

The screenshots show the frontend demo with sample events.

![Explore page with Toronto event cards, search, filters, and view controls](images/user-guide-explore.jpg)

![Event detail page with venue, time, organizer, and Interested and Going controls](images/user-guide-event.jpg)

### Two-account walkthrough

The walkthrough uses two verified accounts in separate browser sessions, such as a regular window and a private window. Both sessions stay open during the live update checks.

1. The organizer posts a Toronto event with a distinctive title, a future start date, a meeting point, notes, and a cover image. The organizer checks the cover, date, and venue on the detail page.
2. The attendee chooses **Toronto** in **Explore**, searches for the title, and opens the listing. The attendee checks the cover, selects **Interested**, and sends a message in the event chat.
3. The organizer replies in the event chat, and the attendee checks for the reply. Either user can select the message icon next to the other account in the member list to start a direct-message request. The recipient opens it in **Chats** and accepts it before either user sends a message.
4. The organizer selects **Edit event**, changes the meeting point or start time, and saves. The attendee opens the alert to verify the change. For the offline delivery check, the attendee closes the session before another change, then signs in again and opens **Notifications**.
5. The organizer selects **Cancel event** and confirms. The attendee opens the alert, checks that the detail page shows the event as cancelled, and uses **Unread** or **Mark all as read** to check the inbox state.

If a listing is missing from **Explore**, the city, start time, and filters are the first settings to check. A user who still sees a verification prompt can follow the email link and select **I’ve verified my email** to refresh the session. The same form supports retrying a failed image upload. The event and profile edit pages support replacing or removing saved images.

## Development Guide

The integrated app runs the React frontend, five Express APIs, and PostgreSQL on your computer. Firebase Authentication and DigitalOcean Spaces are managed cloud services. Use Docker for the bundled setup or run the services directly for development. Run the commands below from the repository root. Docker serves the app at [localhost:5180](http://localhost:5180), and native and manual setups use [localhost:5173](http://localhost:5173).

### Prerequisites

- **Docker:** Docker Desktop or Docker Engine with Compose, plus Node.js on the host so the installer can validate the Firebase Admin file.
- **Native or manual setup:** Node.js 24, PostgreSQL with `psql` and `createdb`, and [pnpm 11.25.0](package.json). The native installer can invoke the pinned pnpm version through `npx`. Compose and CI use PostgreSQL 15.
- **Integrated account and image workflows:** Access to a Firebase project with a web app and an Admin service account, plus a private DigitalOcean Space. Use development resources for local verification.
- **Browser tests:** Java 21 for the Firebase Auth Emulator, Chromium, and a disposable PostgreSQL database. The emulator-based tests use local storage substitutes or image fallbacks.

### Configure Firebase and Spaces

Use the [root environment template](.env.example) for Docker and manual development. The native installer creates `.env.local-install` from its [own template](local-install.env.example). Keep populated environment files and the Firebase Admin JSON out of Git. **Credential handoff status** is pending confirmation from the team. [Course submission instructions](https://www.eecg.utoronto.ca/~cying/courses/ece1724-web/project/handout/#final-project-deliverable)

1. In Firebase Authentication, enable **Email/Password** and authorize `localhost` for the verification return flow. Copy the web app values into the corresponding `VITE_FIREBASE_*` settings in the selected template. Use matching Firebase projects for the web SDK and Admin SDK. For manual development, set `FIREBASE_PROJECT_ID` to the same value as `VITE_FIREBASE_PROJECT_ID`.
2. Set `GOOGLE_APPLICATION_CREDENTIALS` to the readable absolute path of the Admin service-account JSON. Docker mounts this file read-only. For manual development, keep `VITE_EMAIL_VERIFICATION_CONTINUE_URL=http://localhost:5173/verify-email` when using the default web origin.
3. In DigitalOcean Spaces, use a private bucket and a bucket-scoped key with read, write, and delete access. Set `SPACES_ENDPOINT` to the bucket's regional endpoint, such as `https://tor1.digitaloceanspaces.com`, `SPACES_BUCKET` to the bucket name, and `SPACES_ACCESS_KEY_ID` and `SPACES_SECRET_ACCESS_KEY` to the matching key. The Docker and manual examples use `SPACES_REGION=us-east-1` for S3 signing. Signed reads expire after 900 seconds by default. Replacement and removal use the key's delete permission. [Image API configuration](services/image-api/README.md)

Firebase web settings and API URLs are browser configuration. The Admin JSON, database connection string, and Spaces secret are server configuration. PostgreSQL stores image object keys, and the Image API gives the browser expiring signed URLs. Seeded covers may have a fallback if their objects are missing from your bucket.

### Start the app

#### Docker

```sh
test -f .env || cp .env.example .env
# Fill in the Firebase and Spaces settings above.
./install.sh
```

Open [http://localhost:5180](http://localhost:5180). The installer validates configuration, starts the database, runs a one-off migration service, and waits for the frontend and five API health checks. Docker stores PostgreSQL data in a named volume. Rerun `./install.sh` after pulling updates to rebuild and apply pending migrations. Stop the stack with `./install.sh --stop` to retain the volume.

#### Native installer

```sh
./install.sh --cloud
# On first run, fill in the generated .env.local-install and run again.
./install.sh --cloud
```

Open [http://localhost:5173](http://localhost:5173). The installer uses the running local PostgreSQL server and defaults to the PostgreSQL role matching your OS username. Set `DATABASE_URL` in `.env.local-install` when using a different role, port, or database. The role needs permission to create the database if it does not exist. Use `./install.sh --cloud --setup-only` to install dependencies and initialize or upgrade the database without starting the services. Press Ctrl+C to stop the foreground services.

#### Manual workspace development

```sh
test -f .env || cp .env.example .env
pnpm install --frozen-lockfile
createdb event_buddy_finder
# Set DATABASE_URL in .env to match the database and role you just used.
# Fill in the Firebase and Spaces settings above.
set -a
. ./.env
set +a
sh deploy/local/migrate.sh --seed
pnpm dev
```

Run `createdb` only for a new database. For example, a local role with no password can use `postgresql://YOUR_LOCAL_DB_USER@localhost:5432/event_buddy_finder` if the server permits that connection. Export the environment so the API processes inherit it. `WEB_ORIGIN` should match the browser URL, and `AUTH_API_URL` should point to the Auth API. Events and Chat must use the same migrated database. To work on an individual process, use `pnpm dev:web`, `pnpm dev:events`, `pnpm dev:chat`, `pnpm dev:auth`, `pnpm dev:users`, or `pnpm dev:images`.

#### Database initialization and upgrades

Both installers use the checked-in SQL migrations. Migration 004 consolidates the original schema into six application tables. Migrations 005–007 add chat notifications, seeded image keys, and direct-message request state. The installer serializes migrations and records applied files in `deployment.applied_step`. A fresh database initialized with `--seed` receives sample profiles, upcoming events, RSVPs, and chat history. Existing installer-managed databases retain their records on rerun. Back up an existing database before upgrading and consult the migration notes for legacy data. Seeded profiles are application records. Register and verify Firebase accounts for sign-in. [Database setup](database/README.md) · [Schema consolidation](docs/database-consolidation.md)

### Verify the running app

Each API exposes `/health`. The expected HTTP status is 200. Use the correct web origin for your install mode.

| Service | Docker port | Native or manual port |
| --- | ---: | ---: |
| Web | 5180 | 5173 |
| Events | 14001 | 4001 |
| Chat | 14002 | 4002 |
| Auth | 14003 | 4003 |
| Users | 14004 | 4004 |
| Images | 14005 | 4005 |

For example, to check all Docker APIs:

```sh
for port in 14001 14002 14003 14004 14005; do
  curl --fail --silent --show-error "http://127.0.0.1:$port/health" || break
done
```

For a full check, use an organizer and an attendee in independent browser sessions. Use a disposable event and image.

| Workflow | Actions | Expected result |
| --- | --- | --- |
| Authentication and authorization | Browse as a guest, then register, verify email, and complete a profile. Compare an organizer's and an attendee's view of the same event. | Guests can browse. The signed-in attendee can RSVP. The organizer has edit and cancellation controls for the event they own. |
| Discovery and Spaces | Post a future event with a unique title and JPEG, PNG, or WebP cover up to 5 MB. In the second session, filter Explore by city and search for the title. Inspect Cards, Calendar, and Map using events with coordinates. Open the new listing. | The listing and uploaded image appear in the second session. The image request uses a signed URL. A reload still shows the listing and cover. |
| RSVP and chat | In the second session, select **Going** and open event chat. Exchange messages, reopen the chat, then withdraw the RSVP. | Messages reach both sessions without a refresh and remain in history. The attendee loses chat access after withdrawal. |
| Live and saved alerts | Rejoin as **Interested** and keep the attendee online while the organizer changes the event location. Open the alert, then revisit **Notifications** after a reload. | A live alert and unread indicator appear without refreshing. The alert opens the updated event and remains in the inbox after reload. |
| Profile and history | Edit the attendee's bio and save. Check **Interested in**. Use a demo profile with a past **Going** RSVP to check **Past events**. | The bio persists, upcoming interested events appear, and past Going events show in history. |

If Explore is empty, check the Events health endpoint, city, filters, and event date. For auth failures, check Firebase project IDs, authorized domains, and the Auth and Users APIs. If upload works but the image fails to load, check the Image API response, bucket endpoint, key permissions, and URL expiry. If chat or alerts stall, check the Chat API, the browser's socket connection, and the database shared with Events. For Docker startup failures, inspect `docker compose --project-name event-buddy-local --file deploy/local/compose.yaml logs --tail=50`.

### Automated verification

```sh
pnpm build
pnpm typecheck
pnpm test:unit
```

For the Firebase Emulator browser suite, use a fresh database whose name starts with `event_buddy_e2e`. Substitute your local PostgreSQL role in the URL. The preparation script refuses to seed an initialized schema.

```sh
pnpm exec playwright install chromium
createdb event_buddy_e2e
export E2E_DATABASE_URL=postgresql://YOUR_LOCAL_DB_USER@localhost:5432/event_buddy_e2e
bash scripts/prepare-e2e-database.sh
pnpm test:e2e
```

For a clean rerun, pick another empty database with the required prefix. For the PostgreSQL-backed real-time and chat browser suites, set `TEST_DATABASE_URL` to a local maintenance database with a role allowed to create disposable test databases.

```sh
export TEST_DATABASE_URL=postgresql://YOUR_LOCAL_DB_USER@localhost:5432/postgres
pnpm test:realtime:db
pnpm test:e2e:chat
```

The chat browser suite reserves ports 4180–4183 by default. If they are in use, choose four consecutive free ports and set the first one with `E2E_PORT_BASE`, for example `E2E_PORT_BASE=4390 pnpm test:e2e:chat`.

| Verification layer | Evidence |
| --- | --- |
| Unit and service tests | Input and permission checks, profile responses, and Image API behavior with test storage. |
| PostgreSQL real-time suite | Persisted chat history, participation-based access, and notification behavior. |
| Chromium suites | Two independent browser sessions, verified accounts via the emulator in the core flow, receipt of live updates, and recovery of inbox/read state after a Chat API restart in the chat suite. |
| Credentialed cloud check | Real Firebase token verification, signed Spaces download with byte comparison, and image lifecycle behavior. Run against dedicated test resources. |

[CI workflow](.github/workflows/ci.yml) · [Browser test setup](apps/web/E2E.md) · [Real-time test setup](docs/realtime-testing.md) · [Cloud verification procedure](docs/live-cloud-testing.md) · [Recorded Spaces round trip](docs/spaces-roundtrip-verification.md)

## Deployment Information

The documented deployment runs the app and PostgreSQL locally, with managed Firebase Authentication and DigitalOcean Spaces. Docker applies database migrations before starting the application. The app is available at [localhost:5180](http://localhost:5180) with Docker or [localhost:5173](http://localhost:5173) with the native install. [Deployment guide](docs/deployment/README.md)

Compose binds the web app to loopback on port 5180 and the APIs to loopback on ports 14001 through 14005. PostgreSQL stays on the internal network and stores data in a named volume across stops and rebuilds. Startup checks cover the web app and all five APIs. The local setup uses one Chat API instance to publish notifications. Multiple instances would require coordination to route each alert to the correct clients.

## AI Assistance and Verification

The team used AI to compare architectures and review frontend and API integration, PostgreSQL-backed chat, and the Firebase and Spaces workflows. The architecture review emphasized the scalability and independent deployment of microservices and gave less weight to integration costs for a course prototype. The team kept a shared PostgreSQL database and split the backend by application responsibility. [Proposal discussion](docs/event-buddy-finder-proposal.md#42-exploration-and-evaluation) · [AI interaction record](ai-session.md) · [Earlier integration notes](https://github.com/IreneLime/event-buddy-finder/blob/6debd79/ai-session.md)

The team evaluated integration behavior with service tests and a two-user Chromium flow. PostgreSQL tests cover chat persistence, participation-based access, and event notifications. The recorded real-cloud check verified that a second account could download the exact bytes of an uploaded cover through a signed URL, that an unauthorized delete was rejected, and that replacing and deleting the cover cleaned up the corresponding Spaces objects. [Real-time verification](docs/realtime-testing.md) · [Browser verification](apps/web/E2E.md) · [Spaces round-trip results](docs/spaces-roundtrip-verification.md)

## Individual Contributions



### Bella Huang

Implemented event discovery, creation, updates, and participation. Added rejected-mutation integration tests, documented the Events API, and corrected database setup for the browser suite. [Event mutation tests](https://github.com/IreneLime/event-buddy-finder/pull/26) · [Browser and service test fixes](https://github.com/IreneLime/event-buddy-finder/pull/40)



### Cathy Chen

Connected the React frontend to the APIs, consolidated the PostgreSQL schema, and made the local installer preserve database upgrades. Added the live Firebase and Spaces verification workflow. [Frontend integration](https://github.com/IreneLime/event-buddy-finder/pull/14) · [Database consolidation](https://github.com/IreneLime/event-buddy-finder/pull/15) · [Installer](https://github.com/IreneLime/event-buddy-finder/pull/31) · [Cloud verification](https://github.com/IreneLime/event-buddy-finder/pull/25)



### Grace Li

Integrated event chat and real-time notifications. Added persistent group and direct chat, corrected direct-message initiation from a profile, and tested chat and authorization across service restarts. [Chat and notifications](https://github.com/IreneLime/event-buddy-finder/pull/12) · [Persistent chat and browser workflows](https://github.com/IreneLime/event-buddy-finder/pull/24)



### Irene Li

Implemented Firebase identity verification, user profiles, and the Spaces image service. Added user and image API tests and refined the frontend event lifecycle. [Authentication](https://github.com/IreneLime/event-buddy-finder/pull/8) · [Profiles](https://github.com/IreneLime/event-buddy-finder/pull/9) · [Images](https://github.com/IreneLime/event-buddy-finder/pull/10) · [API tests](https://github.com/IreneLime/event-buddy-finder/pull/18) · [Event lifecycle](https://github.com/IreneLime/event-buddy-finder/pull/35)



## Lessons Learned and Concluding Remarks

- **Shared data needs a shared permission rule.** The Events and Chat APIs use the same PostgreSQL RSVP records. The team added a transaction lock around sends and RSVP changes after finding that membership can change while a message is being sent. The regression tests exercise withdrawal on a connected socket and verify that previously saved messages remain available to eligible readers. [Chat integration](https://github.com/IreneLime/event-buddy-finder/pull/24)
- **Object storage and PostgreSQL have separate failure modes.** The image API validates the upload, prepares its signed URL, and updates the database reference before deleting the old object. If URL signing or the database update fails after upload, it attempts to remove the new object. The live round trip checks byte integrity and object cleanup, and a service test checks the signing-failure path. [Image API](services/image-api/README.md) · [Live verification](docs/spaces-roundtrip-verification.md)
- **Different tests answer different questions.** Firebase emulation makes the two-account browser flow repeatable. A separate restart test checks durability, and a credentialed check verifies that real Firebase authentication and Spaces work together. These checks support the project's stated scope of event discovery and attendee coordination on a single local stack.

## Video Demo

The team will add the narrated video link here after recording. [Two-account recording script](docs/video-demo-script.md)

