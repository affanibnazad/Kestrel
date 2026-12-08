-- No free trial for new teams (Affan, 8 Dec 2026: "close the free trial", new sign-ups only).
-- A new team now starts with no trial time, so team_active() is false until the team pays or redeems an access
-- code; the App opens on "Choose a plan" and Kestrel MCP is off until then (mcpAllowed follows team_active).
-- Teams that exist already keep their trial_ends_at: changing a column default never touches existing rows.
-- Every place that makes a team (handle_new_user in 036, the owner tools in 010) uses this default.
-- Safe to run again. Undo: 20261209a_no_trial_new_teams_rollback.sql
alter table public.teams alter column trial_ends_at set default now();
