# AI Interaction Record

These three interactions summarize AI assistance recorded in the [earlier integration notes](https://github.com/IreneLime/event-buddy-finder/blob/6debd79/ai-session.md) and the team’s subsequent verification.

## Frontend and API integration review

### Prompt

Review and exercise the connected user journey, including sign-in, event browsing, event details, chat, event creation, and cancellation.

### AI Response

The review identified an optional end-time regression. Changing the start date could submit an unintended end time. It proposed a test that exercises the event form as a user would.

### What Our Team Did With It

- The team checked the form and used targeted regression coverage for optional end times. The browser and service jobs on the frontend integration PR also checked the broader flow. [Frontend integration](https://github.com/IreneLime/event-buddy-finder/pull/14)
- The broader Chromium run covers the principal two-user journey. The focused form test is the evidence for the end-time behavior.

## Persistent chat and the consolidated schema

### Prompt

Check how PostgreSQL chat persistence should work with the consolidated schema and maintain RSVP-based access.

### AI Response

The review explained that the original persistence branch reads and writes conversation membership rows that the consolidation removes. It identified the need to align the queries and rerun persistence and access tests on the combined schema.

### What Our Team Did With It

- The persistent chat implementation uses the ordered participant pair for direct conversations and the event owner and current RSVP for group access. The team verified membership changes, restart persistence, and failed commits with PostgreSQL and verified profile-to-DM navigation in Chromium. [Schema discussion](https://github.com/IreneLime/event-buddy-finder/pull/17#issuecomment-7073213617) · [Integrated implementation](https://github.com/IreneLime/event-buddy-finder/pull/24)
- The earlier adapter was useful for the transaction and access design. Its database queries needed adaptation before the old-schema test results could support the consolidated release.

## Firebase and Spaces image verification

### Prompt

Check whether the app can use real Firebase accounts and DigitalOcean Spaces images, and verify that demo photos have database references.

### AI Response

The work introduced demo image fixtures and scripts for an authenticated upload and signed download. The initial CI results verified the emulator flow and script checks while the credentialed cloud job was skipped.

### What Our Team Did With It

- The team retained an explicitly dispatched live workflow with dedicated credentials and ordinary CI with the emulator. [Cloud integration PR](https://github.com/IreneLime/event-buddy-finder/pull/25)
- The team recorded a separate real-provider run. It checked byte equality on the signed download, rejected deletion by a second user, and observed replacement and deletion in PostgreSQL and Spaces. [Recorded round trip](docs/spaces-roundtrip-verification.md)
