# Run and verify Event Buddy Finder locally

The integrated app runs the React frontend, five Express APIs, and PostgreSQL on your computer. Firebase Authentication and DigitalOcean Spaces are managed cloud services. Use Docker for the bundled setup or run the services directly for development. Run the commands below from the repository root.

## Prerequisites

- **Docker:** Docker Desktop or Docker Engine with Compose, plus Node.js on the host so the installer can validate the Firebase Admin file.
- **Native or manual setup:** Node.js 24, PostgreSQL with `psql` and `createdb`, and [pnpm 11.25.0](../../package.json). The native installer can invoke the pinned pnpm version through `npx`. Compose and CI use PostgreSQL 15.
- **Integrated account and image workflows:** Access to a Firebase project with a web app and an Admin service account, plus a private DigitalOcean Space. Use development resources for local verification.
- **Browser tests:** Java 21 for the Firebase Auth Emulator, Chromium, and a disposable PostgreSQL database. The emulator-based tests use local storage substitutes or image fallbacks.

## Configure Firebase and Spaces

Use `.env` for Docker or manual development and `.env.local-install` for the native installer. Keep populated environment files and the Firebase Admin JSON out of Git.

1. In Firebase Authentication, enable **Email/Password** and authorize `localhost` for the verification return flow. Copy the web app values into the corresponding `VITE_FIREBASE_*` settings in the selected template. Use matching Firebase projects for the web SDK and Admin SDK. For manual development, set `FIREBASE_PROJECT_ID` to the same value as `VITE_FIREBASE_PROJECT_ID`.
2. Set `GOOGLE_APPLICATION_CREDENTIALS` to the readable absolute path of the Admin service-account JSON. Docker mounts this file read-only. For manual development, keep `VITE_EMAIL_VERIFICATION_CONTINUE_URL=http://localhost:5173/verify-email` when using the default web origin.
3. In DigitalOcean Spaces, use a private bucket and a bucket-scoped key with read, write, and delete access. Set `SPACES_ENDPOINT` to the bucket's regional endpoint, such as `https://tor1.digitaloceanspaces.com`, `SPACES_BUCKET` to the bucket name, and `SPACES_ACCESS_KEY_ID` and `SPACES_SECRET_ACCESS_KEY` to the matching key. The Docker and manual examples use `SPACES_REGION=us-east-1` for S3 signing. Signed reads expire after 900 seconds by default. Replacement and removal use the key's delete permission. [Image API configuration](../../services/image-api/README.md)

Firebase web settings and API URLs are browser configuration. The Admin JSON, database connection string, and Spaces secret are server configuration. PostgreSQL stores image object keys, and the Image API gives the browser expiring signed URLs. Seeded covers may have a fallback if their objects are missing from your bucket.

## Start the app

### Docker

```sh
test -f .env || cp .env.example .env
# Fill in the Firebase and Spaces settings above.
./install.sh
```

Open [http://localhost:5180](http://localhost:5180). The installer validates configuration, starts the database, runs a one-off migration service, and waits for the frontend and five API health checks. Docker stores PostgreSQL data in a named volume. Rerun `./install.sh` after pulling updates to rebuild and apply pending migrations. Stop the stack with `./install.sh --stop` to retain the volume.

### Native installer

```sh
./install.sh --cloud
# On first run, fill in the generated .env.local-install and run again.
./install.sh --cloud
```

Open [http://localhost:5173](http://localhost:5173). The installer uses the running local PostgreSQL server and defaults to the PostgreSQL role matching your OS username. Set `DATABASE_URL` in `.env.local-install` when using a different role, port, or database. The role needs permission to create the database if it does not exist. Use `./install.sh --cloud --setup-only` to install dependencies and initialize or upgrade the database without starting the services. Press Ctrl+C to stop the foreground services.

### Manual workspace development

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

### Database initialization and upgrades

Both installers use the checked-in SQL migrations. Migration 004 consolidates the original schema into six application tables. Migrations 005–007 add chat notifications, seeded image keys, and direct-message request state. The installer serializes migrations and records applied files in `deployment.applied_step`. A fresh database initialized with `--seed` receives sample profiles, upcoming events, RSVPs, and chat history. Existing installer-managed databases retain their records on rerun. Back up an existing database before upgrading and consult the migration notes for legacy data. Seeded profiles are application records. Register and verify Firebase accounts for sign-in. [Database setup](../../database/README.md) · [Schema consolidation](../database-consolidation.md)

## Verify the running app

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

## Automated verification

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

[CI workflow](../../.github/workflows/ci.yml) · [Browser test setup](../../apps/web/E2E.md) · [Real-time test setup](../realtime-testing.md) · [Cloud verification procedure](../live-cloud-testing.md) · [Recorded Spaces round trip](../spaces-roundtrip-verification.md)

## Deployment information

The documented deployment is local, with no public app URL listed. Docker serves the app at [localhost:5180](http://localhost:5180), and native and manual setups use [localhost:5173](http://localhost:5173). Compose binds the web and API ports to loopback and keeps PostgreSQL on its internal network. Firebase hosts authentication and DigitalOcean Spaces hosts private image objects. The local stack runs a single Chat API instance for socket delivery.
