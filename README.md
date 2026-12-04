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

We first defined the core event-discovery and attendee-coordination workflow, database schema, architecture, and high-level API contracts through team discussion. We wrote service endpoints and designed the test framework and unit-test cases. Our initial technical questions concerned keeping event participation and chat permissions consistent and delivering live updates without losing saved data. These requirements guided our evaluation of AI suggestions.

We used AI to explore design tradeoffs, refine database queries and frontend/backend integration, investigate difficult bugs, and simulate browser interactions to reproduce user-facing problems. For architecture, AI emphasized microservice scalability; we weighed that against integration costs and retained a shared PostgreSQL database with services divided by application responsibility.

We treated AI-assisted designs and fixes as proposals requiring review. One limitation was that a simpler schema did not by itself establish safe data-deletion behavior: during consolidation review, we found that cascading user deletion could erase historical messages and changed the relevant foreign keys to `ON DELETE RESTRICT`. We also corrected an outdated DM retry test to respect recipient acceptance. These are documented team corrections within the AI-assisted work, rather than claims that every original mistake came from AI.

We verified changes through manual user-flow testing and GitHub Actions, which runs builds, type checks, unit/service tests, PostgreSQL integration tests, and Chromium browser journeys. Focused regressions reproduce delayed-response races, duplicate messages, and failed requests; two-account workflows check chat and notifications, while restart tests check persistence. Real Firebase and Spaces behavior was checked separately from emulator-based CI.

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

The team will add the narrated video link here after recording.

