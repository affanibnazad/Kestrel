-- Rollback of 20261208g_proposal_accept_alert.sql: no email when a proposal is accepted.
-- The alert_sent_at column is kept (history only).
drop function if exists public.proposal_accept_alert(text, text);
notify pgrst, 'reload schema';
