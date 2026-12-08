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
| Offers and creator codes | database `20261208d_paddle_discounts.sql`. Owner → Offers makes one Paddle discount per offer (the creator offer too) with no code and `enabled_for_checkout: false`, so only Kestrel applies it. `/api/billing/checkout` asks `checkout_paddle_discount(plan)` (creator > team's code > offer for everyone) and passes `discount_id`. Off or deleted = archived in Paddle (Paddle has no delete). Card only; bKash pays full price |
| Creator commission | `billing_commission()` on each paid payment, in US cents before tax; reversed on refund |

## Set up Paddle (clicks only)

1. Make a Paddle **sandbox** account (sandbox-vendors.paddle.com). Live comes later, after Paddle approves the website.
2. Paddle → Catalog: one product "Kestrel", with three monthly prices: Starter $9, Pro $19, Agency $49.
3. Paddle → Checkout → Checkout settings: default payment link `https://<site>/pay`.
4. Paddle → Developer tools → Authentication: make an API key (permissions: transactions, subscriptions, customers, prices and products read, **discounts read + write**) and a client-side token.
5. Paddle → Developer tools → Notifications: new destination `https://<site>/api/billing/paddle`, all `subscription.*`,
   `transaction.completed`, `adjustment.created`, `adjustment.updated` events. Copy its secret key.
6. Kestrel → Owner → Payments: paste the API key, webhook secret and client-side token, then each price's `pri_…` id.

A sandbox key puts Kestrel in test mode (payments marked "test"). A live key switches it to live.

## bKash rules

- bKash cannot charge a wallet by itself, so a bKash plan is prepaid. Paying early adds months after the current end.
- Changing plan converts the days left into days of the new plan by monthly value.
- A team paying by card cannot start bKash (cancel the card plan first), and a team with bKash time left cannot start a card plan.
- The Plan page shows a reminder from 7 days before a bKash plan ends.
- bKash keys: Owner → Payments (mode, app key, app secret, username, password). Live keys come with an approved bKash
  merchant account (trade licence, TIN, bank account).

## Not done yet

- Discounts for bKash payments (bKash pays full price).
- Email reminders before a bKash plan ends (only the in-app reminder exists).
- Dropping the old Lemon Squeezy database parts (`ls_*` columns, `lemon_settings`, `ls_webhook`, `ls_commission`, `set_lemon_key`): not used by the App any more; dropping cannot be undone, so it is a later clean-up.
