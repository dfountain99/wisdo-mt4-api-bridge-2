# Calendar Nexus V2 — Calendar & Trades
## What changed
- /app/calendar is the combined trading and scheduling workspace. /app/trades redirects there. Existing replay, WISDO notes/Drops, lessons and review center remain below the new calendar and trade ledger.
- Month, week, and agenda layers; recorded realized P/L heat cells and cumulative realized-close curve (not an equity curve); account wallet metrics, open/closed trade search, responsive layout, and reduced-motion styling.
- Execution buttons call the existing account-scoped immediate bulk-close and ticket-close routes. The selected account is shown and checked again before dispatch. Confirmation is mandatory in the UI. Queue acceptance is not execution confirmation; the latest bulk close tracker displays the recorded status.
- Private WISDO events can be made without Google. Google-authorized users can create, read, edit, delete and repeat events in an app-managed Google calendar named WISDO Nexus. A Sync button and period navigation read current Google changes. Existing personal calendars are not read by default.
- Selected-day report export is opt-in; the user separately chooses whether the report contains monetary P/L. One report ID per owner/account/day, updated rather than duplicated. Reports are private and non-blocking; no Google event can trigger trading.
- Ledger calculations isolate account and user, honor the browser time zone, and explicitly identify retained/incomplete history. Reporter retention remains unchanged; absent trades are not inferred. Do not market this as a complete broker statement or true tick-by-tick/market-candle replay.

## Google setup
1. In the existing Google Cloud project's OAuth web client, enable Google Calendar API and configure the OAuth consent screen and permitted audience. Public distribution may require Google's OAuth review.
2. Add this exact authorized redirect URI (or the production origin used by PUBLIC_BASE_URL followed by the same path):
   https://wisdo-mt4-api-bridge.onrender.com/api/v2/calendar/google/callback
3. In Render, configure the existing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PUBLIC_BASE_URL, DATABASE_URL and ENCRYPTION_KEY. ENCRYPTION_KEY must be at least 32 characters; do not change an in-use key without rotating previously encrypted data. No secret is in the repository.
4. Run npm run migrate:postgres during pre-deploy. The idempotent dedicated tables hold encrypted per-user refresh tokens and expiring one-time OAuth state. Authorization uses PKCE and the app-created calendar scope. Google login scopes and session creation are unchanged.
5. On /app/calendar, connect Google, consent to creating the WISDO Nexus calendar, verify that an event appears in WISDO and Google, amend it in Google and click Sync in WISDO. Create a report with counts only, then opt in to monetary export if desired. Disconnect stops access and removes the stored token, but retains the Google calendar/events. Re-connecting the same Google identity reuses its calendar if it still exists. Remove access from Google's account settings if revocation is desired.
6. Verify on a demo account or with mocked Reporter commands. Do not test close actions on a real trading account. Status should show queued until terminal completion; confirm that no account other than the selected account is targeted.

## Current boundaries
- Google synchronization is on-demand and on calendar-range navigation, not an always-on background webhook worker. No unrelated personal calendars or reminders are imported. Automatic daily result publication is intentionally not enabled.
- Recurring Google events are supported at creation; edits/deletions are single expanded occurrences. WISDO-only private events retain the existing note/calendar storage. Google reminders are real Google reminders; WISDO-only events do not promise notification delivery.
- Drawdown/equity history is not synthesized from closed trades. Current balance/equity/floating are independent account telemetry.
- Local test: node --test tests/calendar-nexus-v2.test.js. Production OAuth requires real credentials, a migrated PostgreSQL database and user consent; test with a permitted Google test account first.

## Rollback
Revert the calendar commit and deploy the prior version. The two isolated tables are additive; do not drop them or delete users' Google calendars to roll back UI. Existing execution endpoints and Reporter ingestion remain unchanged.
