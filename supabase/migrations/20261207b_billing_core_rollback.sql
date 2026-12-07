-- Rollback for 20261207b_billing_core.sql: removes the new payment tables and functions.
-- Lemon Squeezy (008, 039, 040, 046) is untouched by 20261207b, so nothing needs restoring.
-- Teams keep whatever plan / paid_until the new system last wrote.
drop function if exists public.set_plan_price(text, text, integer, integer, integer, text, boolean);
drop function if exists public.set_billing_key(text, text);
drop function if exists public.billing_admin();
drop function if exists public.paddle_webhook(text, text, text);
drop function if exists public.paddle_public();
drop function if exists public.billing_config(text);
drop function if exists public.billing_attach(text, uuid, text);
drop function if exists public.billing_begin(text, text, integer);
drop function if exists public.my_billing_portal_ids();
drop function if exists public.my_billing();
drop function if exists public.billing_prices();
drop function if exists public.billing_reverse_commission(public.payments);
drop function if exists public.billing_commission(public.payments);
drop function if exists public.sync_team_billing(uuid);
delete from vault.secrets where id in (
  select unnest(array[paddle_api_secret_id, paddle_hook_secret_id, bkash_secret_id]) from public.billing_settings);
drop table if exists public.billing_events;
drop table if exists public.payments;
drop table if exists public.subscriptions;
drop table if exists public.plan_prices;
drop table if exists public.billing_settings;
notify pgrst, 'reload schema';
