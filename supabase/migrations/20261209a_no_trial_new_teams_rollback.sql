-- Undo 20261209a: new teams get the 7-day free trial again. Existing rows are not changed.
alter table public.teams alter column trial_ends_at set default (now() + interval '7 days');
