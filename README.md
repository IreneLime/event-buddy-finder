# Event Buddy Finder

Event Buddy Finder is a social event-discovery platform for people across the Greater Toronto Area who want to explore local events and connect with others who share their interests. Users can browse a shared calendar and discover events by category, location, attendance, and other details. They can track events that interest them, join event-specific group chats, and directly message others with similar plans and interests.

## Team Information


| Team member | Student number | Email                                                                 |
| ----------- | -------------- | --------------------------------------------------------------------- |
| Bella Huang | 1007243715     | [bella.huang@mail.toronto.ca](mailto:bella.huang@mail.toronto.ca)     |
| Cathy Chen  | 1006712675     | [mycathy.chen@mail.utoronto.ca](mailto:mycathy.chen@mail.utoronto.ca) |
| Grace Li    | 1007098533     | [mengshu.li@mail.utoronto.ca](mailto:mengshu.li@mail.utoronto.ca)     |
| Irene Li    | 1007033620     | [ireneyr.li@mail.utoronto.ca](mailto:ireneyr.li@mail.utoronto.ca)     |


## Motivation

The team chose this project after identifying a gap between discovering events and finding people with similar interests to attend them with. We wanted to explore how a centralized platform could connect these activities and make attending unfamiliar events feel more approachable.

### Problem

Many people who want to explore local events may not want to attend alone, may have friends who do not share the same interests, or may feel uncertain about trying an unfamiliar activity. Interest in an event usually forms at the moment of discovery, yet there is no direct way at that moment to find others who plan to attend.

### Target Users

- **Attendees:** Greater Toronto Area residents who want to try local events but prefer not to attend alone.
- **Organizers:** Individual users who post and manage event listings.

### Limitations of Existing Approaches

Eventbrite primarily supports event discovery and ticketing, while Bumble For Friends focuses on forming social connections. Neither platform is centered on the combined workflow of discovering a public event and immediately finding and coordinating with other prospective attendees.

![Existing approaches and their gaps](images/existing-approaches.png)

*Figure 1: Comparison of Existing Approaches*

### Why It Is Worth Solving

Event Buddy Finder addresses this gap by bringing event discovery, communication, and companion finding into one centralized platform, where users can join an event's group chat or directly message others interested in attending, creating a clearer path from interest to conversation, planning, and attendance while reducing the social pressure of joining an unfamiliar activity alone. Organizers also gain a direct way to answer questions, share updates, and understand attendee interests, helping them build stronger communities around recurring activities.

## Objectives

Event Buddy Finder was developed with three main objectives:

1. Provide an end-to-end workflow in which users can discover events, mark themselves Interested or Going, and connect with prospective attendees through event group chats and direct messages.
2. Protect user and event data through Firebase authentication, profile privacy, event ownership checks, and participation-based access control.
3. Integrate a React frontend, Express services, PostgreSQL, Socket.IO, and private DigitalOcean Spaces storage into a persistent and reproducible system.

Successful implementation means that two or more users can complete this workflow across separate sessions while event data, RSVPs, messages, notifications, and image references remain consistent.

## Technical Stack and Architecture

The project follows the course's **Option B**, with a React frontend and a separate Express backend. The TypeScript single-page app uses Vite, React Router, Tailwind CSS, and Leaflet with OpenStreetMap. It calls five TypeScript services over HTTP and connects to the Chat API over Socket.IO. The pnpm workspace shares request and response types through `packages/contracts`.


| Component  | Responsibility                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| Web app    | Event discovery, event and profile forms, chat, and the notification inbox                                                |
| Auth API   | Verify Firebase ID tokens and expose trusted identity and email verification claims                                       |
| User API   | Create and edit profiles, and serve public profiles and event history                                                     |
| Events API | Search and filter listings, enforce event ownership, record RSVPs, and create event change alerts                         |
| Chat API   | Authorize event and direct conversations, persist messages, and deliver real-time messages and notifications              |
| Image API  | Check upload permissions and image contents, store files in DigitalOcean Spaces, and issue temporary signed download URLs |


Firebase Authentication handles email/password sign-in and email verification. The browser sends a Firebase ID token with protected requests. Backend services use the authenticated identity to apply permissions such as event ownership and chat membership.

The services share PostgreSQL. Six application tables store users, events, participation, conversations, messages, and notifications. SQL migrations define the schema and constraints, and the database workspace provides Prisma models and generated types. [Database overview](docs/database-overview.md)

![Entity-relationship diagram of the application’s six PostgreSQL tables](images/database-erd.png)

Profile photos and event covers are stored as private objects in DigitalOcean Spaces. PostgreSQL stores their object keys. The image service uses the S3-compatible API to upload files and generate expiring URLs for the browser. [Storage flow](images/cloud-storage-flow-simple.png)

### Design decisions and data flow

The separate frontend and backend let the team develop screens and services in parallel against shared TypeScript contracts. Express routes validate inputs and enforce permissions. The Events API identifies the creator from the authenticated request and can include the viewer's RSVP on a signed-in read. Guests can read public listings without a token. Profile creation requires a verified Firebase identity, and public profile responses omit email, age range, and affiliation.

PostgreSQL constraints maintain relationships among listings, organizers, RSVPs, and conversations. A composite key allows one current RSVP per attendee and event. A conversation links to an event or an ordered pair of users, and a uniqueness constraint prevents duplicate direct conversations. Message history is paginated by timestamp and ID. The shared schema gives the Chat API access to the same RSVP records the Events API updates, so both services must account for changes to those records.

PostgreSQL creates notification rows in the same transaction as an event update or cancellation. A database signal wakes the Chat API's publisher, which delivers alerts to eligible authenticated Socket.IO sessions. A periodic poll handles missed signals. The browser refreshes event details and the unread count, and the inbox retrieves saved alerts after reconnecting. The browser deduplicates alerts by ID if the publisher sends an alert again after an interruption.

The Chat API commits messages before acknowledgment or delivery. It resolves event chats by event ID and checks organizer status and current RSVPs when reading history, sending messages, and determining recipients. Withdrawal revokes access and future delivery even on an existing connection. Eligible members retain access to past messages. Direct chats start with a request. Only the recipient can accept it, and messages are enabled for the two participants after acceptance.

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

### Basic Features

| Feature                       | Description                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User profile management       | After email verification, a user creates a profile with a display name, an optional photo, a short bio, a city, and preferred event categories. Those categories appear on the public profile so other attendees can recognize shared interests. A public profile also lists events the user marked Going. Email, age range, and affiliation stay on the private profile.                                                          |
| Event discovery and search    | Guests and signed-in users browse paginated listings for a Greater Toronto Area city. They can search by keyword and filter by category, date, location, or price, then switch among cards, a monthly calendar, and a map. Opening a listing shows the venue, time, organizer, cover image, and attendance count.                                                                                                                  |
| Event creation and management | A verified user can publish, edit, or cancel their own events, including the venue, date and time, category, notes, price, and an optional cover. The Events API records the creator from the authenticated session and allows only that user to edit or cancel the listing. Attendees can mark an event Interested or Going, switch between the two, or withdraw. The detail page counts interested and going attendees together. |
| File management               | Profile photos and event covers are stored as private objects in DigitalOcean Spaces, and PostgreSQL stores each object key on the related user or event. The image service checks that the caller may upload, validates the file, and returns a temporary signed URL when the app displays the image.                                                                                                                             |

### Advanced Features

**1. User Authentication and Authorization**

Firebase Authentication handles email and password registration, sign-in, and email verification. The browser sends the Firebase ID token with protected requests, and each service applies resource rules from that identity. A user can edit or cancel only events they created. Profile updates and image uploads require a verified email. Event chat is limited to the organizer and attendees currently marked Interested or Going. Withdrawing an RSVP removes that access, including on an already open connection. A direct conversation stays closed until the recipient accepts the request.

**2. Real-Time Functionality: Group Chats, Direct Messages, and Notifications**

Each event has a group chat where participants can ask questions and coordinate attendance. A user can also request a direct conversation with someone else who is interested, from the event member list or from that person's public profile. When a user sends a message, the Chat API checks permission, saves the message in PostgreSQL, and broadcasts it to authorized participants without a page refresh. Earlier messages remain available when the user returns, including after the chat service restarts.

When an event changes or is cancelled, the backend saves an alert for users marked Interested or Going in the same database transaction as the change. Socket.IO delivers it to people who are online. The inbox keeps the alert for anyone who reconnects later. The app shows an in-app alert, and the user can turn on an optional browser notification while the app is open. A new chat message can raise the same kind of alert.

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



### Prerequisites

- Docker setup requires a running Docker Desktop or Docker Engine with Compose. The installer also uses Node.js on the host to validate the Firebase service-account file.
- A native install requires Node.js 24 or newer and a running PostgreSQL instance with `psql`. The installer uses pnpm 11.25.0 and can invoke it with `npx`.
- The integrated setup requires a Firebase project and a DigitalOcean Spaces bucket. The browser test uses the Firebase Auth Emulator and requires Java 21.



### Environment Configuration

The commands in this guide run from the repository root. Docker and manual workspace setups use `.env`, created from the root template with the command below. The native installer, `./install.sh --cloud`, creates `.env.local-install` from its own template on the first run.

```sh
cp .env.example .env
```

The environment file requires the Firebase and Spaces settings described below. For a manual workspace setup, `DATABASE_URL` points to the local database, `WEB_ORIGIN` matches the web app's origin, and the API URLs follow the template. The populated settings and Firebase Admin JSON belong outside version control. [Docker and native setup](docs/deployment/README.md) · [Docker and workspace environment template](.env.example) · [Native installer environment template](local-install.env.example)

**Credential handoff status** is pending confirmation from the team. [Course submission instructions](https://www.eecg.utoronto.ca/~cying/courses/ece1724-web/project/handout/#final-project-deliverable)

The browser receives `VITE_FIREBASE_*` and `VITE_*_API_URL` settings. API URLs must be reachable from the machine running the browser. The server uses `GOOGLE_APPLICATION_CREDENTIALS`, the Spaces secret, and the database connection string. `AUTH_API_URL` directs services that delegate token verification to the Auth API. The client and server must use the same Firebase project. The data services, especially Events and Chat, must use the same `DATABASE_URL`.

### Database Initialization

Both installers apply the checked-in SQL migrations in order and load demo data on a fresh database. Docker uses a persistent PostgreSQL volume, while the native installer uses the local PostgreSQL instance. For a manual workspace setup, the developer creates a local database, exports its connection string as `DATABASE_URL`, and runs the same migration script from the repository root.

```sh
sh deploy/local/migrate.sh --seed
```

The seeded users and events are application records. Authenticated workflows require an account registered through Firebase. [Database setup and schema](database/README.md)

The early migrations establish the schema, add event city and notes, and introduce event notifications. Migration 004 consolidates the schema while preserving supported records. Migration 005 adds chat notifications, 006 associates demo events with image object keys, and 007 adds direct-message requests. The installer tracks applied migrations and serializes concurrent runs. In a manual setup, the developer creates the database with the role in `DATABASE_URL` before running the migration. The optional seeds include fictional profiles, venues, RSVPs, and chat history. [Migration and seed files](database)

### Firebase Configuration

1. The Firebase project needs a web app with **Email/Password** enabled under Authentication.
2. The web app's client settings go in the corresponding `VITE_FIREBASE_*` variables. Services started manually use the same project ID in `FIREBASE_PROJECT_ID`.
3. `GOOGLE_APPLICATION_CREDENTIALS` points to the readable absolute path of a Firebase Admin service-account JSON file from that project.
4. `VITE_EMAIL_VERIFICATION_CONTINUE_URL` specifies the return URL after verification. Its domain must appear in Firebase Authentication's authorized domains. The web setup guide covers emulator-based development. [Web app configuration](apps/web/README.md)



### DigitalOcean Spaces Configuration

The application requires a private Space configured through `SPACES_ENDPOINT`, `SPACES_BUCKET`, `SPACES_ACCESS_KEY_ID`, and `SPACES_SECRET_ACCESS_KEY`. The example uses the Toronto endpoint and `SPACES_REGION=us-east-1` for S3 signing. The endpoint must match the Space. Image downloads use signed URLs that expire after 15 minutes by default. [Image API and storage settings](services/image-api/README.md)

The application's Spaces key needs read, write, and delete access to the configured bucket so image replacement can remove the previous object. Verification consists of uploading a new profile or event image and opening it from another browser session. Demo images may show a fallback if their objects are absent from the configured bucket. [Real Spaces verification procedure](docs/spaces-roundtrip-verification.md)

### Running the Application


| Mode                                 | Command                                                                                  | Web app                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------- |
| Docker with local PostgreSQL         | `./install.sh` after `.env` is configured                                                | [localhost:5180](http://localhost:5180) |
| Native install with local PostgreSQL | A second run of `./install.sh --cloud` after `.env.local-install` is configured          | [localhost:5173](http://localhost:5173) |
| Manual workspace development         | `pnpm install` and `pnpm dev` after `.env` is configured and the database is initialized | [localhost:5173](http://localhost:5173) |
| Frontend-only demo                   | `pnpm install` and `pnpm dev:web` with Firebase and the Events API unconfigured          | [localhost:5173](http://localhost:5173) |


In manual workspace mode, event, chat, auth, user, and image APIs default to ports 4001 through 4005 respectively. Each exposes `/health`. The `./install.sh --stop` command stops the Docker deployment and retains its database volume. [Local deployment guide](docs/deployment/README.md)

The frontend-only demo uses fixed sample dates, so older events can age out of Explore. The integrated setup seeds upcoming events relative to the date of initialization. [Web demo setup](apps/web/README.md)

The commands `pnpm dev:web`, `pnpm dev:events`, `pnpm dev:chat`, `pnpm dev:auth`, `pnpm dev:users`, and `pnpm dev:images` each start one process against an existing local stack. For discovery failures, the first checks are the Events API's health endpoint and the browser's configured API URL. Account and profile workflows require the Auth and User APIs to be running and the client and Admin credentials to match the same Firebase project. Live updates require Events and Chat to use the same migrated database and the browser to reach the configured chat origin.

### Running Tests

```sh
pnpm build
pnpm typecheck
pnpm test:unit
```

Browser verification requires an empty PostgreSQL test database whose name starts with `event_buddy_e2e`. The commands below use its connection string from `E2E_DATABASE_URL`.

```sh
pnpm --filter @event-buddy/web exec playwright install chromium
bash scripts/prepare-e2e-database.sh
pnpm test:e2e
```

The browser test registers two users through the Firebase Auth Emulator, completes their profiles, then covers event discovery, RSVP, live chat, cancellation, and the saved alert. GitHub Actions runs build, type checks, service tests with PostgreSQL, and the Chromium test. A separate cloud check exercises real Firebase and Spaces. [Browser test setup](apps/web/E2E.md) · [CI workflow](.github/workflows/ci.yml) · [Live cloud testing](docs/live-cloud-testing.md)


| Check                           | What it exercises                                                                                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth, user, and image API tests | Bearer-token errors, verified-only auth, public profile field selection, profile updates, and image upload and URL responses with a test storage adapter                                       |
| PostgreSQL real-time tests      | Chat history across restarts, direct conversation uniqueness, RSVP withdrawal on an existing socket, and saved alerts for eligible recipients                                                  |
| Chromium workflow               | Separate verified organizer and attendee sessions, a real event and RSVP in the test database, messages arriving in both browsers, and the attendee's live and saved cancellation notification |
| Real Firebase and Spaces check  | Integration with the cloud providers, including whether a signed URL returns the bytes that were uploaded                                                                                      |


The `pnpm test:realtime` command runs focused chat and frontend tests. The `pnpm test:realtime:db` command uses `TEST_DATABASE_URL` and requires a PostgreSQL role that can create disposable databases. The Firebase browser test uses its own dedicated database, and its setup refuses to seed an existing application schema. A clean rerun requires an empty test database. With Chromium installed, `pnpm test:e2e:chat` uses `TEST_DATABASE_URL` to create a separate disposable database. It exercises public-profile DMs, group chat, live notifications, and chat-service restarts. [Chat test setup](docs/realtime-testing.md)


## Deployment Information

The documented deployment runs the app and PostgreSQL locally, with managed Firebase Authentication and DigitalOcean Spaces. Docker applies database migrations before starting the application. The app is available at [localhost:5180](http://localhost:5180) with Docker or [localhost:5173](http://localhost:5173) with the native install. [Deployment guide](docs/deployment/README.md)

Compose binds the web app to loopback on port 5180 and the APIs to loopback on ports 14001 through 14005. PostgreSQL stays on the internal network and stores data in a named volume across stops and rebuilds. Startup checks cover the web app and all five APIs. The local setup uses one Chat API instance to publish notifications. Multiple instances would require coordination to route each alert to the correct clients.

## AI Assistance and Verification

The team used AI to compare architectures and review frontend and API integration, PostgreSQL-backed chat, and the Firebase and Spaces workflows. The architecture review emphasized the scalability and independent deployment of microservices and gave less weight to integration costs for a course prototype. The team kept a shared PostgreSQL database and split the backend by application responsibility. [Proposal discussion](docs/event-buddy-finder-proposal.md#42-exploration-and-evaluation) · [AI interaction record](ai-session.md) · [Earlier integration notes](https://github.com/IreneLime/event-buddy-finder/blob/6debd79/ai-session.md)

The team evaluated integration behavior with service tests and a two-user Chromium flow. PostgreSQL tests cover chat persistence, participation-based access, and event notifications. The recorded real-cloud check verified that a second account could download the exact bytes of an uploaded cover through a signed URL, that an unauthorized delete was rejected, and that replacing and deleting the cover cleaned up the corresponding Spaces objects. [Real-time verification](docs/realtime-testing.md) · [Browser verification](apps/web/E2E.md) · [Spaces round-trip results](docs/spaces-roundtrip-verification.md)

## Individual Contributions

During weekly team meetings, the team defined the database schema, the system architecture, and the high-level API contracts together. The team also wrote the service endpoints and designed the test framework and the list of unit tests. The team used AI to generate the initial project proposal and the initial draft of the final report, before splitting the remaining work and assigning it to individual members.

### Bella Huang

Owned event management. Implemented event discovery, creation, updates, and participation, including search, filters, and attendance.

### Cathy Chen

Owned the database and the frontend. Built the discovery, profile, and event screens, connected them to the backend services, and maintained the PostgreSQL schema and local setup.

### Grace Li

Owned chat and notifications. Implemented event group chats, direct messages, and real-time alerts, including the chat interface and message delivery.

### Irene Li

Owned user management and cloud storage. Implemented Firebase authentication, user profiles, and image upload and retrieval for profile photos and event covers.



## Lessons Learned and Concluding Remarks

Through this project, the team learned how an idea becomes an integrated web application by defining requirements and scope, translating them into Express APIs and database relationships, implementing frontend and backend components, and verifying workflows.

The team also identified improvements for future projects. Integration and testing should occur in smaller, more frequent steps. For example, design or database schema changes introduced during development can affect already-implemented APIs, services, and frontend components. Regular design reviews and early end-to-end testing would help the team identify these effects sooner.

Future work could include deploying the application, migrating PostgreSQL to a managed cloud database, and expanding performance, accessibility, security, and cross-browser testing. In conclusion, Event Buddy Finder strengthened the team's understanding of full-stack integration and collaboration.

## Video Demo

The team will add the narrated video link here after recording.

