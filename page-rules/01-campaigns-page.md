# Page Rules 01: Campaigns Page

The Campaigns page manages cold outreach email campaigns, statuses, lead sequences, and sending schedules.

---

## 1. Key Components
- Primary View: `src/app/app/campaigns-view.tsx`
- Detail & Sequence Editor: `src/app/app/campaign-detail.tsx`
- Sequence Generation Engine: `src/lib/sequence.ts`

---

## 2. Page Structure & Rules

| Section | Specifications & Rules |
|---|---|
| **Header** | Title "Campaigns", subtitle with active counts, and a primary rounded capsule button `+ Add campaign`. |
| **Status Filter Tabs** | Capsule toggle pill with options: `All`, `Sending`, `Not started`, `Paused`, `Stopped`, `Finished`. No bottom underlines. |
| **Search Bar** | Single outer rounded outline. No blue rectangular focus box. Clean search placeholder `Search campaigns…`. |
| **Status Colours** | Sending blue · Not started purple · Paused orange · Stopped red · Finished green (`STATUS_TONE` in `src/lib/campaign.ts`). Shown as a small dot + text, never as a pill row. |
| **List / Grid** | Toggle remembered in `localStorage` (`kestrel-camp-layout`). List = one flat panel with thin lines between rows (`.cp-table`, `.cp-rowbtn`): Campaign, Status, Progress, Sent, Replied, Bounced, Unsubscribed. Grid = flat cards (`.cp-card`) with sequence line, progress bar, status and sent · replied. Rows and cards are `div role="button"` (not `<button>`), so the site-wide round-button rule does not turn them into pills. |
| **Add Campaign Flow** | Inline name form (`.cp-new`): name → Continue creates the campaign and opens it on its Leads step. |
| **Campaign Detail** | Three columns (`.cp-detail`): flat campaign list (`.cp-rail`, selected row = soft grey), the campaign (`campaign-detail.tsx`), and an overview (`.cp-insp`: Status, Email accounts, Schedule, Campaign) with no boxes inside boxes. One main button (black in light, white in dark). Under 1200px the overview moves under the campaign; under 760px the list is hidden (use Back). |

---

## 3. Sequence & Safety Safeguards
- Follow-up delays default to 3–5 business days.
- Bounces exceeding 1% display a verification recommendation alert.
- Email merge variables (`{{FIRST_NAME}}`, `{{ICEBREAKER}}`, `{{ONE_LINE}}`, `{{QUESTION}}`) are sanitized and validated.
- Evidence fields (Service Matching Step 7): `{{OBSERVATION}}` and `{{EVIDENCE_QUOTE}}` come only from the lead's verified research observations (`evidenceTokens()` in `src/lib/sequence.ts`), never from hypotheses or the AI's answer. Text with a link, email, `@`, merge field or over 200 characters is not used. A lead without one keeps `[OBSERVATION]` visible and is held by `emailStepsProblem` and the start-campaign guard (054). The names have no digit on purpose, so the 054 guard pattern catches them.
