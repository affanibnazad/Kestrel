# Website back, no free trial, periwinkle blue: design

Date: 8 Dec 2026. Asked by Affan: "close the free trial, bring back the full website and logo, new feature list, our iconic blue theme, and login to app system".

## Why

Kestrel has 15 teams on live, all on trial, none paying. Affan wants people to pay to use Kestrel, and wants
kestrelleads.com to look like a real product website again, with the brand blue, before people sign in.

## Decisions (Affan, 8 Dec 2026, in chat)

| # | Part | Decision |
|---|---|---|
| 1 | Free trial | Closed for **new sign-ups only**. The 15 teams on trial now keep their trial to its end date. |
| 2 | Instead of a trial | **Account, then pay.** A new person signs up, then sees "Choose a plan". The app stays locked until they pay (Paddle card or bKash) or redeem an access code. Creator codes keep working. |
| 3 | Website | `kestrelleads.com/` shows the **old full home page** (from `~/Documents/Database/quarry-cloud`, `src/app/page.tsx`, 11 to 19 Nov), updated. `/` no longer redirects to `/app`. |
| 4 | Login to app | The website has **Sign in** (to `/login`, then the app). A signed-in visitor sees **Open app** instead (Claude's proposal, not objected to). `/app` still needs a login. |
| 5 | Logo | The old K-with-wing on a **periwinkle tile `#7EA5DE`**, white K. Same shape as today. |
| 6 | Blue | **Periwinkle on the website and in the app.** Replaces `#3B82F6` as the accent. |
| 7 | App pictures | **Real screenshots** of the app from the staging test team, with business names and emails blurred. No made-up leads or numbers. |
| 8 | Feature list | The list in "Feature list" below, approved as is. |
| 9 | App blue | **Version B**: periwinkle on charts, progress bars, links, logo **and the main buttons** (today black). Written OK on the mockup, 9 Dec 2026: "OK, app B". |
| 10 | Build plan | Plan A: bring back the old home page into today's code and update it. (Plan B, a new page from today's site parts, was rejected: it would not look like the website Affan chose.) |

## Goals

- A visitor to kestrelleads.com sees the full website, can read what Kestrel does, and can sign in or get started.
- New sign-ups cannot use the app without paying or an access code.
- One brand blue everywhere: logo, website, login, app.

## Non-goals

- No change to prices, plans or payment providers.
- No change to the 15 current trial teams.
- No change to the app's layout, spacing or fonts. Only the blue changes in the app.
- No Chrome Web Store work.

## Anti-goals (a failure even if it works)

- Any made-up data on the website (sample leads, fake counts, fake customers or quotes).
- A feature on the website that is not built and working today.
- Breaking the Design Lock rules: SF Pro only, pill buttons, flat (no shadows, no hover lifts), capsule tabs, one outer outline on inputs.
- Ending a current team's trial early.
- Blue text that fails contrast (WCAG AA) in light or dark theme.

## Feature list (approved)

Every line is checked in the app before it ships. A line that cannot be confirmed is left off.

| Group | Features |
|---|---|
| Find leads | Chrome extension collects public business details from Google Maps, Google Search, YouTube, OpenStreetMap, job boards, Companies House, podcasts and any web page. CSV import. |
| Know each lead | AI research on each business's website. Lead Brain. Your services catalog, with each lead matched to the right service and a reason. Opportunity report card. |
| Write and send | A personal email for each lead, written for its matched service. An AI quality check before sending. An approval queue. Campaigns with follow-ups, daily limits and sending hours. Gmail or your own mailbox. |
| Replies and deals | Replies inbox with AI reply labels. Pipeline. Proposals: AI draft, your price, a client accept link. An email when a client accepts. |
| Bring your own AI | Your own AI key (Groq, Claude, ChatGPT, Gemini, OpenRouter). Kestrel MCP: connect Claude, ChatGPT, Codex or Claude Code to your Kestrel workspace with one sign-in. |
| Safe and for teams | Do-not-contact list, unsubscribe link and spam check. Team roles. Activity log. Encrypted mailbox passwords and keys. |

Left off on purpose (not confirmed today): "245 countries", "automatic backups".

## Colour (Claude's call, shown in the mockup)

| Use | Colour |
|---|---|
| Logo tile, large blue areas (hero, active pills, selected states) | `#7EA5DE` periwinkle |
| Button fill, links, small blue text on light surfaces | `#376DBE` deep periwinkle (old site's text blue; `#7EA5DE` on white fails AA) |
| Dark theme | Periwinkle tuned for `#161616` so text passes AA (value set in the mockup) |
| Research, fit, warning, success, failure, neutral | Unchanged |

`AGENTS.md`, `docs/DESIGN.md` and `page-rules/00-design-system-and-theme-rules.md` are updated to the new accent in the same PR.

## How it is built (plan A)

1. **Home page.** Bring the old `page.tsx` into `src/app/page.tsx`. Its parts still exist unused here
   (`app-preview.tsx`, `phone.tsx`, `scroll-tilt.tsx`, `words.tsx`, `json-ld.tsx`); the coded app picture and phone
   screens with sample rows are replaced by real blurred screenshots in `public/`. Old CSS for the home page is brought
   over only as needed, and cleaned to the Design Lock rules (SF Pro, flat, pills).
2. **Routing.** `/` renders the home page for everyone. `src/proxy.ts` keeps `/app` and `/admin` protected.
   The site header shows Sign in or Open app depending on the session.
3. **No trial for new teams.** A new additive migration makes a new team start with no trial time (`trial_ends_at`
   = creation time), so `team_active` is false until payment or an access code. Existing rows are not touched.
   Every "Start free trial" / "7-day free trial" text on the site, sign-up, pricing and app becomes the new wording
   ("Get started", "Choose a plan"). New teams land on the plan page after sign-up. `mcpAllowed` follows: a new
   team without payment or access code has no MCP.
4. **Blue.** Main buttons that are near-black today (`--u-accent`, `.hm-btn.primary` and the other primary classes) become `#376DBE`; hard-coded `#007AFF` / `#0A84FF` in charts and progress bars become periwinkle. Change the accent tokens in `src/app/globals.css` and the logo tile (`--mark-tile`, `Mark`,
   `src/app/icon.svg`, `public/brand/`). Check every app page in light, dark and phone width.
5. **Screenshots.** Taken from the staging test team; names, emails and domains blurred before they are committed.

## Order and OKs

| # | Step | Affan's OK |
|---|---|---|
| 1 | Mockup of home page, logo and app blue | Done: written OK 9 Dec (home page + app B) |
| 2 | Build on branch `claude/website-back` | — |
| 3 | Migration on staging, then tests | — |
| 4 | Test on staging: light, dark, phone; sign up → plan page → locked; Sign in → app; access code unlocks | — |
| 5 | Open PR | — |
| 6 | Migration on live | Yes |
| 7 | Merge and deploy | Yes |

## Left to the builder

- Exact migration body (check every place that creates a team: `001`, `003`, `010`, `036`) and whether `team_active`
  already counts `access_until`.
- Which old CSS classes to bring over, and the dark-theme periwinkle value.
- Which app screens to screenshot (suggested: Leads, Campaigns, Replies, Lead panel) and the blur method.
