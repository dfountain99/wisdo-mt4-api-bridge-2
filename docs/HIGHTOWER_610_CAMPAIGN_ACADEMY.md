# Hightower 6.10 Campaign Academy — Release candidate 1

This is a separate observer and educational product, not a replacement EA.
No MQL4, Reporter, broker, trading command, or deployment configuration is changed.

## Access
After release, visit /platforms/campaign-mentor.html. The public HTML contains only sample data; live account reads and AI explanations require the existing signed member session. Sign in through /member/command-center, then use Load my WISDO accounts. Select an account without modifying its primary status. Automatic polling is opt-in (30 seconds), and pauses when hidden.

## Data boundaries
- Reporter snapshots are sampled, not tick streams or candles. First observed stop and target are not guaranteed original settings. Open positions disappearing are unconfirmed until a closed record arrives.
- Closed-today win rate is limited to reported closed trades with profit, swap and commission. Price R is measured from the first observed correctly sided stop; not money risk. No outcome prediction or setup probability.
- Evidence grade describes completeness only; no setup or trader skill ranks yet.
- Internal phase is shown only when freshness and exact reported ticket match. Otherwise unknown.
- Session-only ledger and journal; export JSON before leaving. Historical data from before observation cannot be reconstructed.
- PRISM explanations use an allowlisted bounded context; explicit consent is required to send it to the existing configured AI provider. Do not enter personal identifiers or credentials in free text. AI errors fall back to deterministic education. Two concurrent provider calls max and per-member cooldown. No tools or execution service are supplied.

## ATLAS Gold
The existing /api/atlas/v1 routes refer to the symbol catalog; this release does not change them. Gold brief import is intentionally manual and separate. In the existing Gold Brief chat, request one JSON object at the end of each report:

    {"headline":"brief title","summary":"fact-based summary and uncertainty, maximum 1500 characters","source":"primary source URL(s)","publishedAt":"UTC ISO-8601 publication timestamp","expiresAt":"UTC ISO-8601 expiry, no more than 24 hours after publication"}

Paste into ATLAS Gold, then Import brief. Expired or future-dated content is excluded from PRISM. A timestamp within the validity window does not verify the source. Do not invent actual values or timestamps. Automatic agent-to-server delivery, verified source ingestion, event correlation, persistent per-account ledger and shadow twin require further work.

## Release gate
Run node --test tests/campaignMentor.test.js, npm run check, and existing security tests. Verify authenticated /api/me/accounts returns Reporter positions for the selected account. Verify unauthenticated explanation requests are rejected. Verify consenting AI call with configured key, provider fallback, no sensitive identifiers and no execution side effects. Confirm live service /health and the new page after deployment. Do not merge if checks fail or full runtime cannot be validated; production Render auto-deploys main.

Rollback: revert only the mentor release commits (no migrations). The EA binary remains unchanged.
