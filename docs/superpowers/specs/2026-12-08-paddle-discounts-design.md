# Payments: Paddle discounts, Lemon Squeezy out (design)

Approved by Affan on 8 Dec 2026 ("Yes, build it").

## Why
Kestrel takes card payments through Paddle only. Offers and creator codes were Lemon Squeezy discount codes, so a Paddle
checkout ignored them and customers paid full price. Goal: finish payments as soon as possible.

## Goals
- Saving an offer in Owner → Offers makes (or updates) the same discount in Paddle. Switching it off or deleting it archives it in Paddle.
- A card checkout gets the team's discount: creator code > team's code > offer for everyone (`checkout_discount`, database 046).
- Lemon Squeezy is gone from the App and public pages. Retired files move to `docs/archive/` (never deleted).

## Non-goals
- bKash discounts (bKash pays full price for now; a later small job).
- A discount on a plan change for a team that already pays by card (Paddle applies discounts to new checkouts).
- Dropping the old `ls_*` columns, `lemon_settings` and Lemon functions (irreversible; a later clean-up).

## Approaches
| Approach | Trade-off | Picked |
|---|---|---|
| A. Kestrel makes Paddle discounts through the API and passes `discount_id` on the checkout transaction | No manual work for Affan; Kestrel keeps its own rules | Yes |
| B. Affan makes discounts in the Paddle dashboard and pastes each `dsc_` id | Manual and easy to get wrong | No |
| C. One Paddle discount per creator (like Lemon) | Many Paddle objects; codes are not needed because Kestrel picks the discount | No |

## Decisions
- One Paddle discount per offer, including the creator offer (all creators share it; commission still comes from referrals).
- Paddle discounts have no code and `enabled_for_checkout: false`: customers cannot type them in Paddle; only Kestrel applies them, so Kestrel's rules (dates, max paying teams, plans) stay in charge.
- Mapping: percent → `percentage`, amount "20"; fixed → `flat`, cents, USD. once → `recur: false`; repeating N months → `recur: true, maximum_recurring_intervals: N` (the first payment counts, same as Lemon); forever → `recur: true`, no limit. Plans → `restrict_to` the plans' Paddle price ids. `ends_at` → `expires_at`.
- Edits use PATCH (Paddle has no delete). Off or deleted → `status: archived`.
- If a checkout with a discount fails at Paddle, the error is logged and the checkout is tried once without it (the customer sees the price before paying).
- Database: new `offers.paddle_discount_id / paddle_synced_at / paddle_error`, `offer_mark_paddle()`, `checkout_paddle_discount(plan)`; `offers_admin()` returns Paddle fields and plan price ids, no Lemon block.
- The Lemon receiver `/api/billing/webhook` is archived only if a read-only live check shows no team paying through Lemon.

## Change during the build (8 Dec 2026)
The staging Paddle key had no permission for saved discounts, and Affan could not sign in to Paddle to make a new key.
Paddle also accepts a one-off `discount` object on the checkout transaction, which works with the existing key (tested on
the sandbox: Pro $19.00 with −$1.90 for the first 2 payments). So the build uses that instead of saved discounts:
nothing is synced to Paddle, Owner → Offers only saves offers, and `checkout_offer(plan)` gives checkout the offer.
"Max teams" is checked by Kestrel when a checkout starts, counting paying teams and other teams with a card checkout
opened in the last 30 minutes (the offer row is locked, so checkouts are counted one at a time). The discount is limited
to the checkout's price, so a later plan change does not carry it to another plan. A person whose first owned team is not
their first owned-or-managed team gets no discount (billing charges the owned team).

## Left to the builder
Wording of notes in Owner → Offers; test script shape (real Paddle sandbox on staging, no mocks).
