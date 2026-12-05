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

Event Buddy Finder follows **Option B: separate React frontend and Express backend**. We chose this approach to keep the browser UI and server-side business logic in clear, independently testable parts, while using the REST API pattern taught in the course. The tradeoff is that the team must maintain API contracts, local service configuration, and authentication checks across the frontend and backend. Both sides use TypeScript; the backend is organized as five Express services around one PostgreSQL database. Firebase Authentication provides user identity, DigitalOcean Spaces stores images, and Socket.IO delivers live chat and event alerts.

![Event Buddy Finder architecture showing the React frontend, five Express APIs, Firebase Authentication, PostgreSQL, DigitalOcean Spaces, and OpenStreetMap](images/final-report-architecture.png)

### Frontend

The frontend in `apps/web` uses **React 19** and **TypeScript**, with **Vite** for development and builds and **React Router** for navigation. **Tailwind CSS** provides responsive styling. Reusable project components use Radix UI primitives and `class-variance-authority` for accessible button variants, alongside shared card, field, input, and badge components. **Lucide** supplies interface icons. Explore renders event records as cards, a calendar, or an interactive **Leaflet** map with **OpenStreetMap** tiles. The Firebase Web SDK handles browser sign-in, and the Socket.IO client receives messages and notifications. Shared React state keeps the bell count and inbox in sync when alerts arrive.

### Backend services

The **Node.js** backend runs five **Express 5** APIs written in **TypeScript**. A **pnpm** workspace manages the web app, APIs, and shared request and response contracts. The Events, User, and Image APIs use **Zod** for runtime request validation. REST endpoints handle browsing, profile and event changes, and chat history; Socket.IO is used for messages and alerts that need to arrive while a page is open. This keeps ordinary data access on request/response APIs and uses a persistent socket connection only for live updates.

| Service | Responsibility |
| --- | --- |
| Auth API | Verifies Firebase ID tokens with the Admin SDK and exposes the authenticated UID, email, and verification status. |
| User API | Creates and edits profiles and serves public profiles and paginated past events. Public responses omit private profile details. |
| Events API | Lists and filters events, records RSVPs, and checks owner permissions for editing and cancellation. It verifies tokens directly with the Firebase Admin SDK. |
| Chat API | Checks conversation access, persists messages, serves history and the inbox over HTTP, and delivers updates over Socket.IO. |
| Image API | Receives multipart uploads through Multer, checks ownership and file contents and size, and uses the shared storage package to access Spaces. |

The Chat API uses **Socket.IO** to deliver chat messages and event notifications in real time, without a page refresh. It checks event-chat access against the current RSVP and saves messages to PostgreSQL before broadcasting them. Withdrawing an RSVP revokes attendee access even on an open connection. [Chat API](services/chat-api/README.md) · [Chat membership tests](services/chat-api/tests/event-membership.test.ts)

### Final PostgreSQL schema

The services share one **PostgreSQL** database, with `pg` parameterized SQL queries in their repositories. Ordered SQL migrations define constraints, indexes, and triggers. The database workspace also has a **Prisma** schema and generated TypeScript client; Prisma is used by the demo seeding code, while the API repositories currently use `pg` rather than Prisma ORM queries. This keeps migrations and service queries explicit, but means query result types are maintained alongside the SQL. The final schema has six application tables.

| Table | Purpose and key relationships |
| --- | --- |
| `app_users` | Profiles keyed by Firebase UID, including preferences and an optional image object key. |
| `events` | Listing, schedule, location, status, and cover object key. The organizer references `app_users`. |
| `event_participations` | RSVP state with one row per event and user, enforced by the composite primary key. |
| `conversations` | One event conversation per event or one direct conversation per ordered user pair, with direct-request state. |
| `messages` | Message body, time, conversation, and sender. An index supports paginated conversation history. |
| `notifications` | Recipient, related event or conversation, alert content, read timestamp, and publication timestamp. |

The design derives event-chat access from event ownership and RSVPs, so participation and access use the same data. The fixed category catalog fits indexed PostgreSQL arrays on profiles and events. Notification delivery state lives on the same row as the inbox item, so live publication and later reads reference the same alert. Sharing the database enables direct relational queries and transactional event alerts, with the tradeoff that schema updates must be coordinated across services. [Schema decisions and tradeoffs](docs/database-consolidation.md)

For event updates and cancellations, a PostgreSQL trigger inserts alerts in the same transaction as the event change. The Chat API uses `LISTEN/NOTIFY` and a recovery poll to deliver alerts through Socket.IO. The inbox and read state remain available after reconnecting. Tests verify that a rolled-back change produces no alert and that the inbox survives a Chat API restart. [Notification delivery](docs/realtime-event-notifications.md) · [Event notification tests](services/events-api/tests/event-notifications.test.ts)

![Entity-relationship diagram of the six PostgreSQL application tables](images/database-erd.png)

### Cloud integrations

**Firebase Authentication** handles email/password sign-in and email verification. The browser sends its ID token with protected HTTP requests and when opening a Socket.IO connection. The Events API verifies tokens directly with the Firebase Admin SDK. The User, Image, and Chat APIs delegate verification to the Auth API. Each service applies its own permissions using the verified identity.

**DigitalOcean Spaces** stores private event covers and profile photos. For a new event, the Events API saves the listing first. The Image API then checks ownership and validates the cover’s bytes and size before uploading it through the S3-compatible API. PostgreSQL stores the object key. The browser obtains a temporary signed URL from the Image API and downloads the file directly from Spaces. Separating the upload from event creation lets organizers retry a failed upload against the saved listing. The recorded cloud check verified the downloaded bytes and cleanup after replacement or removal. [Storage flow](images/cloud-storage-flow-simple.png) · [Spaces verification](docs/spaces-roundtrip-verification.md)

### API Reference

- [Auth API](services/auth-api/README.md)
- [User API](services/user-api/README.md)
- [Events API](services/events-api/README.md)
- [Chat and Notifications API](services/chat-api/README.md)
- [Image API](services/image-api/README.md)

These public requests search scheduled Toronto listings and list supported categories through the Docker Events API on port `14001`. The search matches event text and location fields.

```sh
curl --get 'http://localhost:14001/events' \
  --data-urlencode 'city=Toronto' \
  --data-urlencode 'search=walk' \
  --data-urlencode 'page=1' \
  --data-urlencode 'limit=10'
curl 'http://localhost:14001/categories'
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

- Running Docker Desktop or Docker Engine with Compose v2.
- Node.js on the host so the installer can validate the Firebase Admin JSON.
- The team’s Firebase project and DigitalOcean Spaces credentials are required for real sign-in and image uploads. Do not commit `.env` or the Firebase Admin JSON file.

### Configure Firebase and image storage

For grading, extract the supplied ZIP into the repository root. The archive contains the configured `.env` and `firebase-admin.json`. The installer resolves the credential path relative to that folder. If your archive tool cannot open the encrypted ZIP, use an AES-capable ZIP extractor.

For a separate development setup with your own credentials, copy the template if you do not already have a root `.env`.

```sh
cp -n .env.example .env
```

Fill in the Firebase web settings (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID`), and set `GOOGLE_APPLICATION_CREDENTIALS` to the path of a Firebase Admin service-account JSON from that same project. Enable Email/Password sign-in in Firebase and authorize `localhost` for the web app.

Set `SPACES_ENDPOINT`, `SPACES_BUCKET`, `SPACES_ACCESS_KEY_ID`, and `SPACES_SECRET_ACCESS_KEY` in `.env`. The Spaces key needs permission to upload, read, and delete objects. The app stores image object keys in PostgreSQL and the image files in DigitalOcean Spaces.

### Start the application

From the repository root, run:

```sh
./install.sh
```

Open [http://localhost:5180](http://localhost:5180). The installer builds and starts the application and PostgreSQL, applies any pending migrations, and inserts demo records when the database is new. PostgreSQL data remains in a named Docker volume across restarts and rebuilds. To stop the containers without deleting that data:

```sh
./install.sh --stop
```

### Verify the main flows

1. Open **Explore** and confirm the seeded event listings load without signing in.
2. Register with an email you can access, follow Firebase’s verification email, then return to complete the profile.
3. Create an event with a cover image. Confirm the image appears in the app; its file is in Spaces and its object key is in the local PostgreSQL record.
4. Sign in as a second verified user in another browser session. Mark interest, send a group-chat message, and confirm it appears live in the organizer’s session.
5. Edit or cancel the event. Confirm the other session receives an alert, then reload **Notifications** to verify the saved alert remains.

For service startup errors, check the installer output. With Docker, inspect logs using:

```sh
docker compose --project-name event-buddy-local --file deploy/local/compose.yaml logs --tail=50
```

### Automated checks

Node.js 20.19 or newer and pnpm 11.25 are needed for the workspace checks:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test:unit
```

The Chromium end-to-end suite is an optional isolated test. It uses a disposable PostgreSQL database and Firebase Auth Emulator test accounts; it does not verify real Firebase sign-in or upload images to Spaces. See [browser test setup](apps/web/E2E.md) for its database and Java prerequisites. Real Firebase and Spaces image behavior is covered by the [recorded cloud round-trip check](docs/spaces-roundtrip-verification.md).

**Credential handoff pending.** The team submits the password-protected ZIP to TA Xindan Zhang and sends the password separately. After sending both emails, update this line to **Credentials sent to TA**. [Course submission instructions](https://www.eecg.utoronto.ca/~cying/courses/ece1724-web/project/handout/#source-code)

## Deployment Information

**Live application:** [Event Buddy Finder](https://event-buddy-finder-zqiu.onrender.com/)

**Hosting:** Render hosts the deployed application and PostgreSQL database. Firebase Authentication provides user sign-in, and DigitalOcean Spaces stores event and profile images. The Docker setup above uses real Firebase and Spaces services with a local PostgreSQL database.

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

Future work could include expanding performance, accessibility, security, and cross-browser testing. In conclusion, Event Buddy Finder strengthened the team's understanding of full-stack integration and collaboration.

## Video Demo

The team will add the narrated video link here after recording.

