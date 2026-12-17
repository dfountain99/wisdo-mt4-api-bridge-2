# Nexus Compound integration
The Compound Tracker now lives inside /app/calendar, with old /app/compound-tracker URLs redirecting to the new anchor and preserving valid scope/period. The Nexus account is the default scope; users may explicitly switch to a Culture Lane, portfolio or another account.

- Goal progress is recorded closed P/L divided by the stored positive target. An unset goal is not zero progress, and floating P/L does not count toward a realized goal. Today follows the existing server-day boundary; 7-day and 30-day windows are rolling. This update does not change goal rules or send orders.
- The detailed legacy report (stats, cumulative series, attribution, close receipts, recent trades and CSV) is available inline. Reports refresh manually or when the Nexus ledger's recorded closed trade signature changes. Unsaved goal inputs are not overwritten by that automatic refresh.
- Privacy mode clears and hides compound content and invalidates outstanding renders. All requests use the existing authenticated routes; an empty lane must never fall back to portfolio data.
- Amounts remain unconverted reported account units. Multi-account equity drawdown and pressure are intentionally hidden because the existing telemetry series is not aligned across accounts. The analytics continue to depend on incomplete Reporter history.
- Goals are informational. The existing Trade Controls keep all their permission, confirmation and MT4 execution semantics.

## Follow-up concepts (not included)
1. A cash-flow-adjusted equity and balance comparison with deposit/withdrawal receipts and a clearly distinct hypothetical milestone path.
2. Calendar goal markers, goal-achievement events and a linked daily review of confirmed close receipts.
3. A synchronized goal timezone option, coverage and reconciliation indicators, actual account-currency and FX-safe aggregation.
4. PRISM read-only context: explain goal status, realized vs floating P/L, and risks; no independent trading authority.
5. A harvest review with peak observed equity, secured profit, remaining exposure, and before/after trade weight; compare like-for-like observed values only.
6. A user-configurable scenario calculator (not a forecast), risk-budget notifications and an editable strategy journal with actual vs planned milestones.
