-- Provider-independent reservation foundation. No SMS is sent or queued here.
-- Apply 0006 first. All additions are nullable so existing bookings and the old
-- deployed site continue to work during a staged rollout.
alter table public.reservations
  add column if not exists visit_date date,
  add column if not exists contact_consent_at timestamptz,
  add column if not exists contact_consent_version text;

create index if not exists reservations_visit_date_idx
  on public.reservations (visit_date) where visit_date is not null;

comment on column public.reservations.visit_date is
  'Guest-selected calendar date in Africa/Addis_Ababa; null for old weekday-only requests.';
comment on column public.reservations.contact_consent_at is
  'When the guest agreed to contact about this request; null for legacy requests.';
comment on column public.reservations.contact_consent_version is
  'Identifies the contact wording shown to the guest; null for legacy requests.';

-- A small shared, short-lived rate-limit ledger. It contains keyed hashes only,
-- never IP addresses or phone numbers. No public database role may access it.
create table if not exists public.reservation_rate_limits (
  scope text not null check (scope in ('ip', 'phone')),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  bucket_start timestamptz not null,
  attempts integer not null default 1 check (attempts > 0),
  primary key (scope, key_hash, bucket_start)
);
create index if not exists reservation_rate_limits_bucket_idx
  on public.reservation_rate_limits (bucket_start);
alter table public.reservation_rate_limits enable row level security;
revoke all on table public.reservation_rate_limits from public, anon, authenticated, service_role;

create or replace function public.consume_reservation_quota(
  p_phone_hash text,
  p_ip_hash text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  current_bucket timestamptz := to_timestamp(floor(extract(epoch from statement_timestamp()) / 600) * 600);
  phone_attempts integer;
  ip_attempts integer := 0;
begin
  if p_phone_hash is null or p_phone_hash !~ '^[0-9a-f]{64}$'
     or (p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'Invalid rate-limit key';
  end if;

  -- Bound the ledger without needing to retain identifiers indefinitely.
  delete from public.reservation_rate_limits where bucket_start < current_bucket - interval '24 hours';

  insert into public.reservation_rate_limits as limits (scope, key_hash, bucket_start, attempts)
    values ('phone', p_phone_hash, current_bucket, 1)
    on conflict (scope, key_hash, bucket_start)
    do update set attempts = limits.attempts + 1
    returning attempts into phone_attempts;

  if p_ip_hash is not null then
    insert into public.reservation_rate_limits as limits (scope, key_hash, bucket_start, attempts)
      values ('ip', p_ip_hash, current_bucket, 1)
      on conflict (scope, key_hash, bucket_start)
      do update set attempts = limits.attempts + 1
      returning attempts into ip_attempts;
  end if;

  return phone_attempts <= 6 and ip_attempts <= 6;
end;
$$;
revoke all on function public.consume_reservation_quota(text, text) from public, anon, authenticated;
grant execute on function public.consume_reservation_quota(text, text) to service_role;

-- A dated request becomes eligible 30 days after its visit date, in Addis Ababa.
-- Legacy records have no visit date, so their request timestamp is the fallback.
-- This function is NOT scheduled by this migration and does not run on its own.
create or replace function public.purge_old_reservations(keep_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  removed integer;
  venue_today date := (now() at time zone 'Africa/Addis_Ababa')::date;
begin
  if keep_days is null or keep_days < 30 then
    raise exception 'Retention must be at least 30 days';
  end if;
  delete from public.reservations
    where (visit_date is not null and visit_date <= venue_today - keep_days)
       or (visit_date is null and created_at < now() - make_interval(days => keep_days));
  get diagnostics removed = row_count;
  delete from public.reservation_rate_limits where bucket_start < now() - interval '24 hours';
  return removed;
end;
$$;
revoke all on function public.purge_old_reservations(integer) from public, anon, authenticated;
grant execute on function public.purge_old_reservations(integer) to service_role;
