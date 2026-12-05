# Event Buddy Finder

Event Buddy Finder is a social event-discovery platform for people across the Greater Toronto Area who want to explore local events and connect with others who share their interests. Users can browse a shared calendar and discover events by category, location, attendance, and other details. They can track events that interest them, join event-specific group chats, and directly message others with similar plans and interests.

## Table of Contents

- [Team Information](#team-information)
- [Motivation](#motivation)
- [Objectives](#objectives)
- [Technical Stack and Architecture](#technical-stack-and-architecture)
- [Features](#features)
- [User Guide](#user-guide)
- [Development Guide](#development-guide)
- [Deployment Information](#deployment-information)
- [AI Assistance and Verification](#ai-assistance-and-verification)
- [Individual Contributions](#individual-contributions)
- [Lessons Learned and Concluding Remarks](#lessons-learned-and-concluding-remarks)
- [Video Demo](#video-demo)

## Team Information


| Team member | Student number | Email                                                                 |
| ----------- | -------------- | --------------------------------------------------------------------- |
| Bella Huang | 1007243715     | [bella.huang@mail.utoronto.ca](mailto:bella.huang@mail.utoronto.ca)   |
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

![Cloud integration flow from Firebase sign-in to protected API calls, with image uploads to DigitalOcean Spaces and object keys stored in PostgreSQL](images/cloud-integrations.svg)

#### Firebase Authentication

Users register and sign in with email and password through the Firebase Web SDK. Firebase sends a verification email. After the user follows the link, the app refreshes the session so the backend can see the updated verification status. Firebase manages credentials, and PostgreSQL uses the Firebase user ID (`firebase_uid`) to link the account to its application profile.

The browser sends its Firebase ID token as a bearer token on protected REST requests and in the Socket.IO handshake. The Events API verifies tokens with the Firebase Admin SDK. The User, Image, and Chat APIs delegate verification to the Auth API. The backend then applies rules based on the verified identity, such as requiring a verified email for profile setup or event posting, limiting event edits to the organizer, and checking membership for event chat. Public listings remain open to guests. [Auth API reference](services/auth-api/README.md)

#### DigitalOcean Spaces

DigitalOcean Spaces stores private event covers and profile photos. For a new event, the Events API saves the listing first. The Image API then checks ownership and validates the cover’s bytes and size before uploading it through the S3-compatible API. PostgreSQL stores the object key. The browser obtains a temporary signed URL from the Image API and downloads the file directly from Spaces. Separating the upload from event creation lets organizers retry a failed upload against the saved listing. The recorded cloud check verified the downloaded bytes and cleanup after replacement or removal. [Spaces verification](docs/spaces-roundtrip-verification.md)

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

![Event Buddy Finder workflow from sign-in and profile setup through event discovery, RSVP, chat, event management, notifications, and sign-out](images/user-workflow.svg)

*Follow the main flow from sign-in to making plans. Dashed branches show optional profile, direct-message, and organizer actions.*

### Getting started

Open the deployed Event Buddy Finder website in your browser. No local installation is required. Guests can browse public events through **Explore**, including the Cards, Calendar, and Map views. To RSVP, chat, or publish events, select **Sign in** and either sign in to an existing account or choose **Need an account? Register**. New users must verify their email and complete their profile before participating.

For local installation and development, see the [Development Guide](#development-guide).

### 1. Find an event

1. Open **Explore** and choose a GTA city from the city selector.
2. Enter a keyword in the search box, select a category, or enter a venue/address in **Location**. Open **Filters** to narrow results by date or price; use **Clear all** to reset them.
3. Switch between **Cards**, **Calendar**, and **Map**. In Calendar, move between months to find events by date. Use **Sort by** to order results by soonest, popularity, or price.
4. Open an event to view its date, venue, description, organizer, and participant count. Check the meeting details before choosing an attendance status.

![Signed-in Explore page with Toronto events, category controls, expanded date and price filters, and view selection](images/user-guide-explore-live.jpg)

*Explore: choose a city, search, filter, and open an event. The demonstration event appears alongside seeded listings.*

<details>
<summary>Calendar and map views</summary>

![December calendar with dated event links and month navigation](images/user-guide-calendar.jpg)

*Calendar: browse events by date and move between months.*

![Toronto map with event markers, event list, zoom controls, and map attribution](images/user-guide-map.jpg)

*Map: browse events with saved coordinates. Listings without coordinates remain available in Cards and Calendar.*

</details>

### 2. Register and manage your profile

1. Select **Sign in**, then **Need an account? Register**. Enter your email and password and select **Create account**. Existing users can sign in with their registered credentials.
2. Open the verification link in your email, return to the app, and select **I’ve verified my email**. Use **Resend email** if needed.
3. On **Finish setting up your profile**, enter a display name. Optionally choose public interests, add a bio and photo, and fill in your private age range and affiliation. Select **Create profile**. Photos must be JPEG, PNG, or WebP and no larger than 5 MB.
4. Open **My profile** to review your details and event history. Select **Edit profile** to change your information or photo, then **Save profile**. Use **Remove photo** to delete a saved photo.
5. Open another user's public profile to view their public details and past Going events. Their private account details are not shown.

![Profile editor with display name, public bio, interests, optional private fields, photo controls, and Save profile](images/user-guide-profile-edit.jpg)

*Profile editor: update your public details and interests, then save.*

<details>
<summary>Registration, verification, and public profile screenshots</summary>

![Registration form with email and password fields and Create account](images/user-guide-register.jpg)

*Registration: choose Create account after entering your credentials.*

![Email verification page with I've verified my email and Resend email](images/user-guide-verification.jpg)

*Verification: return after following the email link and refresh your verification status. The screenshot uses a local emulator account.*

![Public profile showing a bio, interests, event history, and Message action](images/user-guide-public-profile.jpg)

*Public profile: other members see public details and a Message action.*

</details>

### 3. Mark interest or attendance

1. While signed in with a verified account, open a scheduled event and select **Interested** or **Going**. The selected button indicates your current RSVP.
2. Select the other status to switch, or select the active status again to withdraw. The participant count combines Interested and Going attendees.
3. After joining, select **Open event chat**. Withdrawing removes your access to that event chat and future group-message delivery; it does not delete previous messages for remaining members.

![Signed-in attendee viewing Toronto Waterfront Walk with Interested selected and Open event chat available](images/user-guide-event-rsvp.jpg)

*RSVP: Interested is selected, the participant count is updated, and event chat is available.*

### 4. Use group chat and direct messages

1. Open **Chats** and select an available conversation, or use **Open event chat** from an event you joined.
2. Type a message and press **Enter** or select the send arrow. Use **Shift + Enter** for a new line and **Load earlier messages** to retrieve older history.
3. To start a direct conversation, select **Message** on another user's public profile or the message icon beside a chat member. The sender sees **Message request sent**. The recipient opens the conversation in **Chats** and selects **Accept request** or **Decline**. Neither person can send until the request is accepted.
4. Return to **Chats** to reopen saved conversations. If the app shows **Reconnecting…**, you can keep drafting; wait for the connection before sending. If a send times out, check the conversation before retrying to avoid sending the same text twice.

![Event group chat displaying messages from the organizer and attendee with the message composer](images/user-guide-group-chat.jpg)

*Event chat: the organizer and attendee exchange messages in the same event conversation.*

<details>
<summary>Direct-message request and accepted conversation</summary>

![Recipient view of a pending direct-message request with Accept request and Decline actions](images/user-guide-dm-request.jpg)

*Pending request: the recipient chooses whether to open the conversation.*

![Accepted direct conversation with messages from both accounts and an enabled composer](images/user-guide-direct-chat.jpg)

*Accepted request: both users can exchange messages and return to the saved conversation.*

</details>

### 5. Publish, edit, or cancel an event

1. Select **Create event**. Enter a title, description, category, future start date/time, city, and venue. Add an end time, attendee notes, and a price in CAD if needed; a price of 0 means free. When using address search, select a suggested result to save its location.
2. Optionally choose a JPEG, PNG, or WebP cover image up to 5 MB, then select **Post event**.
3. On the resulting detail page, confirm the title, date/time, venue, and cover. If the photo upload fails after the event is saved, retry through the form rather than posting a duplicate event.
4. To change your own listing, open its detail page, select **Edit event**, update the fields, and select **Save changes**. You can replace the cover or select **Remove photo**.
5. To cancel your listing, select **Cancel event**, then **Confirm cancellation**. The detail page shows the cancelled status, and eligible attendees receive an alert. Other users cannot edit or cancel your event.

![Create event form containing the demonstration title, description, date, category, and city](images/user-guide-create-event.jpg)

*Publish: enter the event details. The optional end time can remain blank.*

<details>
<summary>Location, cover-image controls, and cancellation</summary>

![Lower part of the event form showing the selected address, attendee notes, price, optional image selector, and Post event](images/user-guide-create-event-details.jpg)

*Complete the form: select an address, add meeting instructions, and choose Post event. No image was uploaded in this example.*

![Organizer's event detail page with Confirm cancellation and Keep event actions](images/user-guide-cancel-event.jpg)

*Cancel: the organizer reviews the confirmation before cancelling the listing.*

![Attendee opening a cancellation alert and viewing the event's cancelled status](images/user-guide-cancelled-event.jpg)

*After cancellation: the saved event remains accessible from its alert and displays the cancelled status.*

</details>

### 6. Read notifications

1. Open the notification bell or **Notifications** to see saved event updates, cancellations, and chat alerts. The unread count indicates items needing attention.
2. Select an alert to mark it read and open its event or conversation. Use **Unread** to filter, **All** to restore the list, **Mark all as read** to clear unread status, and **Load earlier notifications** for older items.
3. Under **Browser notifications**, select **Enable browser alerts** and allow permission in the browser prompt. These alerts require the app to remain open in a tab; in-app notifications still work if browser permission is blocked.
4. After being offline, sign in again and open **Notifications** to retrieve saved alerts.

![Attendee notification inbox containing unread cancellation, event update, and chat alerts, with filters and browser notification settings](images/user-guide-notifications.jpg)

*Notifications: saved alerts remain in the inbox; opening an alert marks it read and opens the related page.*

<details>
<summary>Live alerts while using another page</summary>

![Attendee receiving live chat, event-update, and cancellation alerts while a direct conversation is open](images/user-guide-live-alerts.jpg)

*Live alerts: updates also appear while the attendee is using another part of the app.*

</details>

### Two-account walkthrough

Use two verified accounts with completed profiles in separate browser sessions, such as a regular window and a private window. This keeps the organizer and attendee signed in independently. Keep both sessions open during live checks.

1. **Publish and discover:** The organizer creates a future Toronto event with a distinctive title and cover. The attendee selects Toronto, searches for the title, and checks the same details and cover.
2. **Join and chat:** The attendee selects Interested and sends a group message. The organizer receives it and replies without a page refresh.
3. **Request a DM:** One user sends a direct-message request; the other accepts. Send a message and check that it appears in both sessions.
4. **Check saved updates:** The organizer edits the meeting point or start time. The attendee opens the resulting alert. Close the attendee session before another edit, then sign back in and check the saved inbox.
5. **Cancel:** The organizer confirms cancellation. The attendee opens the cancellation alert and checks that the detail page displays the cancelled status.

### Common questions

| Situation | What to do |
| --- | --- |
| An event is missing from Explore | Check the selected city, future start date, cancellation status, and active filters. Clear filters and search by the exact title. |
| Email verification still appears | Open the email link, return to the app, and select **I’ve verified my email**. |
| Event chat is unavailable | Sign in, verify your email, and choose **Interested** or **Going** on a scheduled event. |
| A direct chat has no composer | Wait for the recipient to accept the message request. |
| An image upload fails | Follow the displayed error, check the file type and 5 MB limit, and retry on the saved event or profile. |
| Desktop alerts do not appear | Check browser permission and keep an app tab open. Read saved alerts in **Notifications**. |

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

**Credentials sent to TA**

## Deployment Information

**Live application:** <https://event-buddy-finder-zqiu.onrender.com/>

**Hosting:** Render hosts the deployed application and PostgreSQL database. Firebase Authentication provides user sign-in, and DigitalOcean Spaces stores event and profile images. The Docker setup above uses real Firebase and Spaces services with a local PostgreSQL database.

## AI Assistance and Verification

We first defined the core event-discovery and attendee-coordination workflow, database schema, architecture, and high-level API contracts through team discussion. We wrote service endpoints and designed the test framework and unit-test cases. Our initial technical questions concerned keeping event participation and chat permissions consistent and delivering live updates without losing saved data. These requirements guided our evaluation of AI suggestions.

We used AI to explore design tradeoffs, refine database queries and frontend/backend integration, investigate difficult bugs, and simulate browser interactions to reproduce user-facing problems. For architecture, AI emphasized microservice scalability; we weighed that against integration costs and retained a shared PostgreSQL database with services divided by application responsibility.

We treated AI-assisted designs and fixes as proposals requiring review. One limitation was that a simpler schema did not by itself establish safe data-deletion behavior: during consolidation review, we found that cascading user deletion could erase historical messages and changed the relevant foreign keys to `ON DELETE RESTRICT`. We also corrected an outdated DM retry test to respect recipient acceptance. These are documented team corrections within the AI-assisted work, rather than claims that every original mistake came from AI.

We verified changes through manual user-flow testing and GitHub Actions, which runs builds, type checks, unit/service tests, PostgreSQL integration tests, and Chromium browser journeys. Focused regressions reproduce delayed-response races, duplicate messages, and failed requests; two-account workflows check chat and notifications, while restart tests check persistence. Real Firebase and Spaces behavior was checked separately from emulator-based CI.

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

[Watch the Event Buddy Finder demo on YouTube](https://youtu.be/93rP2y4X4cs).

