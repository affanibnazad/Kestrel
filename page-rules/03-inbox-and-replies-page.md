# Page Rules 03: Inbox & Replies Page

The Inbox (Unibox) aggregates responses across all connected email accounts, categorizes intent, and provides a rich reply composer.

---

## 1. Key Components
- Primary Inbox View: `src/app/app/inbox-view.tsx`
- Conversation Box & Editor: `src/app/app/reply-box.tsx`
- Scheduled Sending Engine: `src/lib/answer-mail.ts`

---

## 2. Layout & UI Specifications (U3, 3 Dec 2026, locked reference `docs/ui-reference/replies.html`)

| Part | Design Standard |
|---|---|
| **Page header** | "Replies" title, one line of help text, round Reply alerts (bell) button on the right. |
| **Three panes** | 1 list (340px) · 2 conversation (fills) · 3 lead details (300px). Rounded 20px panes, 1px border, no shadow. Under 1200px the details go below; under 760px one pane at a time with a Back button. |
| **List** | Pill search + round Filters (lead status / activity) + Refresh. Icon tabs: To answer · All · Snoozed (with counts). Right: round Campaign and Email account filters. |
| **List rows** | Avatar (dot = to answer), name, sent/opened tick, time; business line + label pill with a colored dot; one-line preview. Label = your lead status, else Kestrel AI's label. Colors: Interested/Won green, Meeting blue, Not now/Wrong person orange, Not interested/Lost red, No label gray (Apple palette). |
| **Conversation** | Header: avatar, name, email, round Mark done / Snooze / More. Kestrel AI strip: "Suggests <label>: reason" + "Use label". Chat bubbles: your emails blue on the right with "date · Step n" and Opened/Sent chip; their replies gray on the left. |
| **Composer** | "To …" + Cc / Bcc link (also shows Subject), editor, round tools (Formatting row on demand, Attach, Emoji, Booking link, Discard), Draft (Kestrel AI) and Spam check pills, Send later (clock) + main Send pill. |
| **Lead details** | Lead status pills (one main-color pill when on), Campaign, Account, Assigned, Fit, Label, Activity (first sent, opened, replied), Note for your team. |
| **Main color** | Light = black #111113 with white text, Dark = white with black text (active tab, status, pressed buttons, Send). |

## 3. Outreach Communication Rules
- First replies never mention pricing, packages, or trials.
- Conversational goal: securing a 15-minute introductory call.
