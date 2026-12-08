# Paddle discounts Implementation Plan

**Goal:** offers and creator codes discount Paddle card checkouts; Lemon Squeezy removed from the App.
**Spec:** docs/superpowers/specs/2026-12-08-paddle-discounts-design.md
**Execution:** inline (Affan works hands-off).

## Global constraints
- Staging only for tests and SQL; live SQL only with Affan's OK (he clicks Run). Real data, no mocks.
- Retired files: `git mv` to `docs/archive/`. Design lock: only remove the Lemon parts Affan approved.

## Task 1: database `20261208d_paddle_discounts.sql` (+ rollback)
- Columns on offers; `offer_mark_paddle(o_id uuid, dsc text, err text)` (admin only); `checkout_paddle_discount(plan text) returns text` (authenticated; uses `checkout_discount`); `offers_admin()` with `paddle_*` fields and `prices` {plan: pri_ id}; `offer_delete()` returns the Paddle id.
- Test: `scripts/verify-paddle-discounts.mjs` DB part on staging: non-admin cannot mark; checkout_paddle_discount gives the creator offer's dsc for a referred team, null when the offer is off.
- Apply on staging, record in `supabase/applied-migrations.json`, regenerate probe file.

## Task 2: Paddle client and Owner → Offers route
- `paddle.ts`: `saveDiscount(env, key, id|null, d)` (POST or PATCH), `archiveDiscount(env, key, id)`; `createCheckout(..., discountId?)`.
- `/api/owner/offers`: actions save, sync, delete through Paddle (key from `billingConfig()`); creator offer synced like others; Lemon actions removed.
- Test: script makes, edits, archives a real sandbox discount through the route logic and reads it back from Paddle.

## Task 3: checkout applies the discount
- `/api/billing/checkout`: new card checkout calls `checkout_paddle_discount`, passes `discount_id`; one retry without on Paddle error.
- Test: real sandbox transaction for a staging team with a live offer shows `discount_id` and a lower total.

## Task 4: remove Lemon Squeezy from the App
- owner-offers (no key box, "Paddle" column, no "Make creator codes"), owner-keys (hide the Lemon row), owner-view and creators-view wording, pricing FAQ, subprocessors row (Paddle instead), plans.ts comment.
- `git mv` `src/lib/lemon.ts`, `scripts/setup-payments.mjs` to `docs/archive/`; webhook route only after the live check.
- Docs: PAYMENTS.md, HANDOFF.md, PROGRESS.md.
- Test: `npm run lint`, `npx tsc --noEmit`, `npm run build`; Owner → Offers in the browser on staging.
