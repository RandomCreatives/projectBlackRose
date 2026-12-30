-- Shared admin login quota. Apply once, before deploying the corresponding app.
-- No guest data, passwords, sessions or raw IP addresses are stored here.
-- The application sends only a keyed hash of a trusted client IP (or null).

do $$
begin
  if to_regclass('public.admin_login_rate_limits') is not null
     or to_regprocedure('public.consume_admin_login_quota(text)') is not null then
    raise exception 'Admin login quota objects already exist; inspect before applying';
  end if;
end;
$$;

create table public.admin_login_rate_limits (
  scope text not null check (scope in ('global', 'ip')),
  key_hash text not null,
  attempted_at timestamptz[] not null default array[]::timestamptz[],
  last_attempt timestamptz not null,
  primary key (scope, key_hash),
  check ((scope = 'global' and key_hash = 'global' and cardinality(attempted_at) <= 40)
      or (scope = 'ip' and key_hash ~ '^[0-9a-f]{64}$' and cardinality(attempted_at) <= 8))
);
create index admin_login_rate_limits_expiry_idx on public.admin_login_rate_limits (last_attempt)
  where scope = 'ip';
alter table public.admin_login_rate_limits enable row level security;
revoke all on table public.admin_login_rate_limits from public, anon, authenticated, service_role;

create function public.consume_admin_login_quota(p_ip_hash text default null)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  current_time_ timestamptz;
  cutoff timestamptz;
  global_attempts timestamptz[];
  ip_attempts timestamptz[];
begin
  if p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid admin login rate-limit key';
  end if;

  -- This one row serializes concurrent calls across application instances.
  insert into public.admin_login_rate_limits (scope, key_hash, attempted_at, last_attempt)
    values ('global', 'global', array[]::timestamptz[], clock_timestamp())
    on conflict (scope, key_hash) do nothing;
  select attempted_at into global_attempts
    from public.admin_login_rate_limits
    where scope = 'global' and key_hash = 'global'
    for update;
  current_time_ := clock_timestamp();
  cutoff := current_time_ - interval '15 minutes';
  select array(select entry from unnest(global_attempts) as t(entry)
               where entry > cutoff order by entry) into global_attempts;
  if cardinality(global_attempts) >= 40 then return false; end if;

  if p_ip_hash is not null then
    select attempted_at into ip_attempts from public.admin_login_rate_limits
      where scope = 'ip' and key_hash = p_ip_hash;
    select array(select entry from unnest(coalesce(ip_attempts, array[]::timestamptz[])) as t(entry)
                 where entry > cutoff order by entry) into ip_attempts;
    -- A blocked IP does not use up the global allowance for everyone else.
    if cardinality(ip_attempts) >= 8 then return false; end if;
  end if;

  update public.admin_login_rate_limits
    set attempted_at = array_append(global_attempts, current_time_), last_attempt = current_time_
    where scope = 'global' and key_hash = 'global';
  if p_ip_hash is not null then
    insert into public.admin_login_rate_limits as limits (scope, key_hash, attempted_at, last_attempt)
      values ('ip', p_ip_hash, array_append(ip_attempts, current_time_), current_time_)
      on conflict (scope, key_hash) do update
        set attempted_at = excluded.attempted_at, last_attempt = excluded.last_attempt;
  end if;
  -- Opportunistic retention: stale hashes disappear on a later allowed attempt.
  delete from public.admin_login_rate_limits where scope = 'ip' and last_attempt <= cutoff;
  return true;
end;
$$;

revoke all on function public.consume_admin_login_quota(text) from public, anon, authenticated;
grant execute on function public.consume_admin_login_quota(text) to service_role;
