# Unified Trading Engine — operational audit and release notes

## Scope

The main branch already included the PostgreSQL crash-loop change (#234); the older draft #224 is not merged again. This release adds one authenticated workspace and a read-only projection of trading infrastructure instead of reimplementing live trade execution.

- `/app/trading-engine` is the unified landing page; existing /app/copier-engine, /app/analyzer, /app/lane-audit, and /app/lane-intelligence are retained as linked workspaces.
- `GET /api/v2/trading-engine?lane=<lane-id>` (or `lane=portfolio`) uses the authenticated member, checks ownership and lane access, reads state once, and optionally checks persisted relay registration within a bounded wait. It does not repair or register routes, save state, generate coaching reports, or send commands.
- Financial totals are withheld for stale/incomplete or mixed-currency telemetry and cover only explicitly owned accounts. Registration is not an execution ACK. The current ledger counts are not full historical performance; the existing Insight workspace remains authoritative for full archive queries.
- Missing telemetry, unverified/missing/mismatched relays and missing saved intelligence remain visible. Legacy configuration, symbol routing, command confirmations, harvest, coaching and trade history controls remain in their original workspaces.
- No changes to EA algorithms, risk settings, command creation, database schemas, environment variables, or subscriptions.

## Deployment gate

1. Run npm test and check build, including the new snapshot unit tests.
2. Confirm intended Render workspace/service/branch and review current deploy status + error logs.
3. Merge only the verified revision. Check deploy ID, health, authenticated and unauthenticated route behavior, and runtime logs. Do not execute live order tests.
4. If checks fail, leave the prior service intact and investigate before retrying.

## Remaining audit work

The existing copier diagnostics GET route can repair routes, and existing lane list GET can migrate legacy lanes. The new unified overview makes neither mutation. Replacing those legacy contracts requires separate integration regression coverage. The legacy copier tab lists all configured lanes and Insight retains its account/period scope; lane audit and intelligence preserve lane selection via URL.
