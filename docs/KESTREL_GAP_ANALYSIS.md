# Kestrel gap analysis (A to Q)

Target workflow: find businesses → understand them from evidence → match a service → outreach → close → deliver.

Updated 7 Dec 2026 from the code and git history. The 22 Nov version (roadmap, top-10 task list, terminology audit) is in `docs/archive/KESTREL_GAP_ANALYSIS.md`. Its task list is done or out of date. Do not work from it.

"Built" means the code is on `main`. It does not mean a real customer has used it.

| ID | Capability | State | Notes |
|---|---|---|---|
| A | Business discovery | **Not built** | No search inside the app. Leads come in by CSV or the Chrome extension. |
| B | Lead records | Built | Dedupe, enrichment, tags, search. Business vs contact split was never done. |
| C | Service catalog | Built | `20261123f_service_catalog.sql`: deliverables, problems solved, outcomes per service. |
| D | Scoring per service | Built | Service Matching steps 2 and 3 (PRs 63, 64): every active service is scored; a rule check runs before the AI. |
| E | Research with evidence | Built | Observations with source, used by the report card and merge fields. |
| F | Need and signal detection | Partial | Comes out of the AI research. No separate signal detector. |
| G | Service matching | Built | Steps 1 to 4 (PRs 62 to 65): ranked matches, email written for the matched service. |
| H | Opportunity report + review | Built | Step 5 report card (PR 66), step 6 approval queue (PR 68). |
| I | Sequences with evidence | Built | Step 7 (PR 69): `{{OBSERVATION}}`, `{{EVIDENCE_QUOTE}}`. Fix in PR 72. |
| J | Replies | Built, stops there | Threaded Replies view. Nothing moves a reply into the pipeline. |
| K | Pipeline | Built | Kanban stages. Not linked to replies or proposals. |
| L | Proposals | **Not built** | Only a deal value when a lead is moved to Won. |
| M | Client onboarding | **Not built** | |
| N | Project tracking | **Not built** | |
| O | Autopilot | **Parked** | Code stays, hidden from the app. |
| P | Analytics | Built | Send/open/reply funnel. No revenue tied to services. |
| Q | Integrations and keys | Built | Vault-stored keys, MCP tools. |

## The real gap

Kestrel covers find (by hand) → research → match → write → send → reply. Two ends are missing:

1. **Start:** no lead discovery in the app (A).
2. **End:** nothing after a reply (J → K → L, M, N).

Which one to build next is Affan's call.
