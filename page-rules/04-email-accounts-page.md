# Page Rules 04: Email Accounts Page

The Email Accounts page lists the inboxes a team sends cold email from: their status, emails sent in the last 24 hours, health and domain checks.
(Updated 7 Dec 2026 to match the code. Warmup was removed on 14 Nov 2026 and is archived.)

---

## 1. Key Components
- Page: `src/app/app/mailboxes-view.tsx`
- Account side panel (Settings · Domain health), status labels (`STATUS`): `src/app/app/account-panel.tsx`
- Health score, daily safe limit (`SAFE_DAILY` = 25): `src/lib/mail.ts`
- Connection test: `src/app/api/mail/test/route.ts`. Google sign-in: `src/app/api/mail/oauth/google/`. Domain checks: `src/app/api/mail/domain-check/`, blacklist: `src/app/api/mail/blacklist/`.
- Daily limit and auto-pause run in the database (`mailbox_limit_today`, bounce auto-pause: migration `019_deliverability.sql`).

---

## 2. Layout & Status Rules

| Element | Specification |
|---|---|
| **Header buttons** | `Tracking domain` (opens a side panel), `Sign in with Google` (Gmail / Workspace, when Google is set up), `Add new` (any provider: Google, Microsoft, Zoho, Hostinger or SMTP/IMAP). Owners and managers only for the last two. |
| **Search + filter** | One search input (`Search accounts`) and a `.seg` capsule toggle: `All`, `Ready`, `Problem`, `Paused`. |
| **Account list** | Simple list (`.mb-list`, Affan 3 Dec): no table lines, one quiet divider between accounts. Each row is one button that opens the account panel. |
| **Row contents** | Avatar, email and sender name, status pill, sent bar `sent / limit today`, Health, chevron. |
| **Status pills** | `Not tested` (new), `Ready` (ok, green), `Problem` (error, red), `Paused` (paused). Extra amber pill `Can't read inbox` after 3 failed inbox reads. |
| **Health** | Kestrel's own 0–100 estimate: a broken login is 0; bounces (7 days, up to −40), each red DNS record (−10) and a blacklisted domain (−60) take points off. `—` when nothing to judge yet. Colours: green ≥ 90, amber 60–89, red < 60. |
| **Blacklist banner** | When a domain is on a public blacklist, a red banner says its accounts were paused, with `See what to do` (opens Domain health). |
| **Empty state** | `No email accounts yet` with `Add your first email account`. |

---

## 3. Account Safety Rules
- New inboxes start slowly when ramp-up is on: 5 emails on the first sending day, then 2 more each day, up to the account's daily limit.
- The class rule is 25 emails a day per inbox, follow-ups included (`SAFE_DAILY`); above that the App warns.
- A mailbox pauses itself above 3% bounces in 7 days (30+ sent). A campaign pauses itself above 5% bounces (20+ sent).
- A blacklisted domain pauses its accounts.
- Use look-alike domains, never the main domain.
