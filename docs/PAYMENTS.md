# Payments

Kestrel's own billing layer (database `20261207b_billing_core.sql`, 7 Dec 2026). Affan chose **Paddle + bKash**.
Lemon Squeezy stops taking payments on 31 March 2027 and is removed in a later pull request.

| Part | Where |
|---|---|
| Prices, subscriptions, payments, provider events | tables `plan_prices`, `subscriptions`, `payments`, `billing_events` |
| What a team may do | unchanged: `teams.plan` / `paid_until` → `team_active()`. `sync_team_billing()` writes them from `subscriptions` |
| Card payments (USD) | Paddle. `src/lib/billing/paddle.ts`, `/api/billing/checkout`, `/pay`, `/api/billing/paddle` (webhook), `/api/billing/portal` |
| bKash (BDT, prepaid 1, 3 or 12 months) | next pull request |
| Keys and prices | Owner → Payments. Keys go to Supabase Vault; the server reads them with `billing_config(MAIL_SERVER_SECRET)` |
| Creator commission | `billing_commission()` on each paid payment, in US cents before tax; reversed on refund |

## Set up Paddle (clicks only)

1. Make a Paddle **sandbox** account (sandbox-vendors.paddle.com). Live comes later, after Paddle approves the website.
2. Paddle → Catalog: one product "Kestrel", with three monthly prices: Starter $9, Pro $19, Agency $49.
3. Paddle → Checkout → Checkout settings: default payment link `https://<site>/pay`.
4. Paddle → Developer tools → Authentication: make an API key and a client-side token.
5. Paddle → Developer tools → Notifications: new destination `https://<site>/api/billing/paddle`, all `subscription.*`,
   `transaction.completed`, `adjustment.created`, `adjustment.updated` events. Copy its secret key.
6. Kestrel → Owner → Payments: paste the API key, webhook secret and client-side token, then each price's `pri_…` id.

A sandbox key puts Kestrel in test mode (payments marked "test"). A live key switches it to live.

## Not done yet

- Offers and creator discount codes are not applied to Paddle checkouts yet (they were Lemon Squeezy discount codes).
- bKash adapter and renewal reminders.
- Removing Lemon Squeezy (code, `ls_*` columns and functions, wording on legal pages).
