# Payments

Kestrel's own billing layer (database `20261207d_billing_core.sql`, 7 Dec 2026). Affan chose **Paddle + bKash**.
Lemon Squeezy is removed from the App (8 Dec 2026); its old files are in `docs/archive/`.

| Part | Where |
|---|---|
| Prices, subscriptions, payments, provider events | tables `plan_prices`, `subscriptions`, `payments`, `billing_events` |
| What a team may do | unchanged: `teams.plan` / `paid_until` → `team_active()`. `sync_team_billing()` writes them from `subscriptions` |
| Card payments (USD) | Paddle. `src/lib/billing/paddle.ts`, `/api/billing/checkout`, `/pay`, `/api/billing/paddle` (webhook), `/api/billing/portal` |
| bKash (BDT, prepaid 1, 3 or 12 months) | database `20261207e_billing_bkash.sql`. `src/lib/billing/bkash.ts`, `/api/billing/checkout?provider=bkash`, `/api/billing/bkash` (callback: executes on bKash's server, database checks id and amount), `/api/billing/bkash/refund` (Owner → Payments) |
| Keys and prices | Owner → Payments. Keys go to Supabase Vault; the server reads them with `billing_config(MAIL_SERVER_SECRET)` |
| Offers and creator codes | database `20261208d_paddle_discounts.sql`. `/api/billing/checkout` asks `checkout_offer(plan)` (creator > team's code > offer for everyone) and adds it to the Paddle transaction as a one-off `discount` (`checkoutDiscount()` in `paddle.ts`). Nothing is made in Paddle, and no extra key permission is needed. Paddle keeps a recurring discount on the subscription (for N months = the first N payments). Check: `scripts/verify-paddle-discounts.mjs` |
| bKash discounts | database `20261208e_bkash_offers_reminders.sql`. `billing_begin()` takes the same offer for a bKash payment and lowers its taka amount (`bkash_offer_cut()`); the payment keeps `offer_id`, `discount_months`, `discount_minor`. Rules below. Check: `scripts/verify-bkash-offers.mjs` |
| bKash reminder emails | same migration. pg_cron `kestrel-billing-reminders` at 03:00 UTC (09:00 Bangladesh) calls `/api/billing/reminders`, which asks `billing_reminders_due()` and emails the team owner through Resend 7 days and 1 day before the plan ends, once per period (`billing_reminders`). Card plans get none. Off on staging (`cron_app_url()` is null) |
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

## bKash rules

- bKash cannot charge a wallet by itself, so a bKash plan is prepaid. Paying early adds months after the current end.
- Changing plan converts the days left into days of the new plan by monthly value.
- A team paying by card cannot start bKash (cancel the card plan first), and a team with bKash time left cannot start a card plan.
- The Plan page shows a reminder from 7 days before a bKash plan ends, and the owner gets an email 7 days and 1 day before.
- Offers on bKash (the Plan page shows the normal price; the bKash screen shows the lower amount):
  - Forever: off every month of the pack.
  - For N months: off at most N months in all, counted over the team's paid bKash payments with that offer. A 12-month pack with a 3-month offer gets 3 of 12 months off.
  - First payment only: off 1 month, only if the team never paid with bKash using that offer.
  - $ off: turned into taka at the plan's own rate (taka price / US price), never more than one month's share.
  - At least 1 taka is always paid. "Max teams" counts teams paying by bKash too.
- bKash keys: Owner → Payments (mode, app key, app secret, username, password). Live keys come with an approved bKash
  merchant account (trade licence, TIN, bank account).

## Not done yet

- The reminder email was not sent for real on staging (staging has no Resend key); live has one.
- The old Lemon Squeezy payment receiver `/api/billing/webhook` stays: on 8 Dec 2026 one live team still had an active Lemon subscription. Remove it when none is left (Lemon stops on 31 March 2027).
- Dropping the old Lemon Squeezy database parts (`ls_*` columns, `lemon_settings`, `ls_webhook`, `ls_commission`, `set_lemon_key`): not used by the App any more; dropping cannot be undone, so it is a later clean-up.
