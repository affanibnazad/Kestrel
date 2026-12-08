# Page Rules 02: Leads Directory & Pipeline Page

The Leads directory stores prospective agency leads, contact discovery, and scoring status. The Pipeline provides a Kanban board tracking client deals.

---

## 1. Key Components
- Leads List View: `src/app/app/leads-view.tsx`
- Lead Detail Side Panel: `src/app/app/lead-panel.tsx`
- Pipeline Kanban Board: `src/app/app/pipeline-view.tsx`
- Scoring & Rules Engine: `src/lib/scoring.ts` & `src/lib/pipeline.ts`

---

## 2. Leads Directory Rules

| Element | Rule & Standard |
|---|---|
| **Filter Tabs** | Capsule toggle list: `All leads`, `New, to review`, `Good fit`, `To approve`, `Named contacts`, `Hiring now`, `Kept`, `Removed`. |
| **To approve queue** | Good-fit leads that are not removed and not approved yet (`needsApproval` in `src/lib/leads.ts`). The same rule gives the Lead Brain badge and its "You approve" step, so the counts match. "Review one by one" on this tab opens approve mode: `1` Approve for outreach, `2` Reject (marks the lead No). |
| **Lead Listing Style** | Separated modern capsule cards (`border-radius: 9999px`) with clean 1px borders. Single-line contact summary. |
| **Action Bar** | Capsule buttons for `Find emails`, `Score with AI`, `Write emails`, and `Export CSV`. |
| **Lead Side Panel** | Slides in from the right. Displays company website, verified emails, personalized email drafts, QC status badge, and history log. |
| **Proposal block** | After Email history (`proposal-editor.tsx`). No proposal: `Write proposal`. Otherwise the newest: title, price, state pill (Draft and Withdrawn gray `#8A8A8A`, Sent periwinkle `#376DBE`, Accepted green `#16A34A`) and `Edit` / `Copy link` / `Withdraw`; older ones one line each. Demo mode: toast "This needs a signed-in team.", no sample proposals. |

---

## 3. Pipeline Kanban Board Rules

| Column | Stage Definition |
|---|---|
| **Lead** | Discovered prospects ready for initial outreach. |
| **Contacted** | Leads currently active in an automated campaign. |
| **Meeting** | Leads who replied and scheduled a discovery call. |
| **Won** | Signed clients. Prompts for deal value in dollars. |
| **Lost** | Disqualified or uninterested leads. Prompts for loss reason. |

- Cards are draggable between columns.
- Dropping a lead into **Won** or **Lost** triggers immediate state persistence via `set_lead_result`.

---

## 4. Proposals (Step 1, 8 Dec 2026)

| Element | Rule & Standard |
|---|---|
| **Editor** | Opens beside the lead panel. Fields: Service, Title, The problem, What we'll do, What you get (one per line), Timeline, Price + Currency (USD, EUR, GBP, BDT, AUD, CAD, INR). Buttons: `Draft with Kestrel AI`, `Save`, `Get link`. Escape closes only the editor. |
| **Price** | Only a person types the price. Kestrel AI never writes one. `Get link` needs a price. |
| **Locked** | Accepted and withdrawn proposals open read-only. A sent proposal can still be edited; the same link shows the new text. |
| **Client page** | `/p/<token>`: no account, not indexed. Accept needs the client's name and only counts for the version they saw. Accepting moves the lead to **Won** with the proposal's price. |
