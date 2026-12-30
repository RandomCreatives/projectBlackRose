-- One-time guard for the approved combined booking / Week rollout.
-- Stop rather than overwrite unexpected objects or alter a scheduled cleanup.
do $preflight$
begin
  if to_regclass('public.reservations') is null
     or to_regprocedure('public.purge_old_reservations(integer)') is null
     or to_regclass('public.reservation_rate_limits') is not null
     or to_regclass('public.reservation_notification_events') is not null
     or to_regprocedure('public.consume_reservation_quota(text,text)') is not null
     or to_regprocedure('public.record_reservation_notification_event()') is not null
     or to_regclass('public.week_events') is not null
     or to_regclass('public.week_card_settings') is not null
     or to_regclass('cron.job') is not null then
    raise exception 'Admin rollout preconditions changed; review the database before proceeding';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'reservations'
      and column_name in ('visit_date', 'contact_consent_at', 'contact_consent_version')
  ) or exists (
    select 1 from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'reservations'
      and t.tgname = 'reservation_notification_event' and not t.tgisinternal
  ) then
    raise exception 'Admin rollout found existing booking components; review before proceeding';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'reservations' and c.relrowsecurity
  ) or has_table_privilege('anon', 'public.reservations', 'SELECT')
    or has_table_privilege('anon', 'public.reservations', 'INSERT')
    or has_table_privilege('anon', 'public.reservations', 'UPDATE')
    or has_table_privilege('anon', 'public.reservations', 'DELETE')
    or has_table_privilege('authenticated', 'public.reservations', 'SELECT')
    or has_table_privilege('authenticated', 'public.reservations', 'INSERT')
    or has_table_privilege('authenticated', 'public.reservations', 'UPDATE')
    or has_table_privilege('authenticated', 'public.reservations', 'DELETE')
    or has_function_privilege('anon', 'public.purge_old_reservations(integer)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.purge_old_reservations(integer)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.purge_old_reservations(integer)', 'EXECUTE')
    or not has_table_privilege('service_role', 'public.reservations', 'SELECT')
    or not has_table_privilege('service_role', 'public.reservations', 'INSERT')
    or not has_table_privilege('service_role', 'public.reservations', 'UPDATE')
    or not has_table_privilege('service_role', 'public.reservations', 'DELETE') then
    raise exception 'Admin rollout found unexpected booking privileges; review before proceeding';
  end if;
end
$preflight$;
