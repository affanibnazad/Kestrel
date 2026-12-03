-- 083_platform_keys_rollback.sql
do $$
declare
  v_sec uuid;
begin
  if to_regclass('public.platform_settings') is not null then
    select resend_secret_id into v_sec from public.platform_settings where id;
    if v_sec is not null then
      delete from vault.secrets where id = v_sec;
    end if;
  end if;
end $$;

drop function if exists public.owner_keys_overview();
drop function if exists public.owner_keys_audit(integer);
drop function if exists public.platform_mail_config(text);
drop function if exists public.record_key_audit(text, text, boolean, text);
drop function if exists public.record_resend_check(boolean, text);
drop function if exists public.set_contact_inbox(text);
drop function if exists public.remove_resend_key();
drop function if exists public.set_resend_key(text);

drop table if exists public.owner_key_audit;
drop table if exists public.platform_settings;

notify pgrst, 'reload schema';
