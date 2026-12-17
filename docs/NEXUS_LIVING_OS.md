# WISDO Nexus V5 — Living Capital OS & Local PRISM

## Quick start
Nexus Calendar hosts Living Capital OS at /app/calendar#living-nexus. The existing balance/equity, calendar, compound, history review and authorized trade controls remain intact.

### Desktop model (Ollama)
1. Install Python 3.9+ and ensure Ollama is running. `ollama list` shows the installed models.
2. Download **PRISM Local Connector** from the Neural Center in Nexus.
3. Open a terminal in Downloads and run `python prism-local-connector.py`. For a different installed model use `python prism-local-connector.py --model qwen3:8b`. On Windows, `py` may be available instead of `python`.
4. The connector binds only 127.0.0.1:8765. Copy the random session pairing key into the site, select Desktop AI and Connect. Grant browser loopback permission if asked. A model must already be locally installed.
5. Stop the connector with Ctrl+C to invalidate its key. Do not share the key, bind Ollama to a public interface or tunnel the raw endpoint.

Connection is deliberately local to the browser's device. A phone cannot use the desktop connector remotely. Device-paired remote transport would need an independently authenticated, encrypted design.

### Browser model
Browser AI uses the browser-native on-device Prompt API (LanguageModel), when available. Select Browser AI, Connect / activate, and wait for model availability or a download. Chrome/Edge implementation and hardware support vary; unsupported or storage-constrained devices report a clear error. This is not WebLLM, and no third-party executable model library is loaded into the authenticated site. There is no cloud inference fallback. A self-hosted and audited WebLLM runtime can be added separately.

### Chat, memory, voice
- Messages are sent to the selected local inference engine; account context and reference notes are opt-in checkboxes. The prompt is bounded and contains only allowlisted account fields, grouped trades, retained day results and receipts: no broker passwords or session tokens. Prior chat context may retain previously shared observations until cleared.
- Explicitly saved reference notes, journal notes and manually funded missions live in browser storage scoped to the signed-in user and selected account. They do not synchronize across devices; they are not encrypted at rest and should never contain credentials. Notes can be deleted individually.
- TXT/Markdown import stages a bounded excerpt for review; no arbitrary document execution. Browser local speech recognition needs processLocally support and an installed language pack; speech output uses a browser voice marked local. Unavailable capabilities do not silently invoke a remote speech service.
- The model has no command-execution tools. Text is treated as untrusted, escaped UI content. Existing permission/confirmation pathways remain independent. Privacy mode destroys the AI session, aborts pending UI requests, clears chats, pairing secrets, rendered financial content and temporary simulations.
- Browser session may time out or overflow its context; reconnect to reset. Stopping a desktop request suppresses the result, but Ollama may finish processing locally.

## Observed and hypothetical panels
- Capital constellation: node size is recorded position count, not margin; color reflects recorded group P/L, and unknown values remain unknown.
- Decompression: exact selected open tickets are simulated locally using their current recorded P/L and lots. No execution, margin prediction or price guarantee.
- Velocity: observed equity delta over the available samples in a five-minute window; excludes no cash flows and is not a price forecast.
- Event stream: retained ledger entries, sync timestamps and close tracker receipts. No invented historical events or complete audit claim.
- Daily X-ray: retained ledger values grouped by symbol and the selected calendar day.
- Trading lab: UTC closing-time buckets and recorded magic-number grouping; hypothetical constant-change math is explicitly separate from observed results.
- Journal and missions: explicit local saving and editing of actual allocated amounts. No profits or withdrawals are fabricated.
- PRISM character enters thinking/speaking states based on actual local AI activity; the existing observer/guardian and roaming behavior stays in place.

## Verification
`node --test tests/nexus-living-os.test.js` and `python tests/prism-local-connector-test.py`.
The connector tests mock the fixed local Ollama endpoint and check actual HTTP pairing, origin, allowed model and request validation. Real device model performance, browser permission behavior and responsive appearance need device testing. Local browser and desktop inference have no paid model API requirement, but are hardware-dependent.

## Remaining work
This release intentionally does not represent all earlier concept sketches as completed. Persistent cross-device event aggregation, remote paired device access, WebLLM packaging, full voice-language setup, secure multi-device memory sync, full historical cash-flow reconciliation, synchronized compound milestones, advanced risk/market correlation estimates, historical peak-profit retention, autonomous multi-agent/swarm reasoning and free-form drag/resizing remain separate follow-ups. Google Calendar continues to use the existing authenticated OAuth integration and requires real Google OAuth configuration in Render; local AI does not supply those credentials. No financial strategies, execution rules or automatic trades were changed.
