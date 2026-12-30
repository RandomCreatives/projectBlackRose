-- Week / Events admin. Prepared for an approved rollout; checking in this file
-- does not apply it. This migration does not change reservations or menu data.

create table if not exists public.week_events (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(btrim(title)) between 1 and 120),
  description   text not null default '' check (char_length(description) <= 500),
  start_date    date not null,
  -- Local wall-clock times in Addis Ababa. NULL means no time was supplied.
  start_time    text check (start_time is null or start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time      text check (end_time is null or end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  repeat_rule   text not null default 'once' check (repeat_rule in ('once', 'weekly', 'monthly')),
  repeat_until  date,
  is_visible    boolean not null default true,
  created_at    timestamptz not null default now(),
  check (end_time is null or (start_time is not null and end_time <> start_time)),
  check ((repeat_rule = 'once' and repeat_until is null) or
         (repeat_rule <> 'once' and (repeat_until is null or repeat_until >= start_date)))
);

-- These are visibility settings for the seven cards that were already on the
-- website; the card text remains in the app. Only verified Friday Happy Hour
-- starts visible. Staff can review and enable the other cards when appropriate.
-- Repeating this seed never overwrites a switch that staff have changed.
create table if not exists public.week_card_settings (
  card_key   text primary key,
  is_visible boolean not null default false
);

insert into public.week_card_settings (card_key, is_visible) values
  ('weekly:tue', false),
  ('weekly:thu', false),
  ('weekly:fri-hh', true),
  ('weekly:fri-sat', false),
  ('special:friday-hh-card', false),
  ('special:salon-private', false),
  ('special:guest-sets', false)
on conflict (card_key) do nothing;

alter table public.week_events enable row level security;
alter table public.week_card_settings enable row level security;
revoke all on public.week_events, public.week_card_settings from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.week_events to service_role;
grant select, update on public.week_card_settings to service_role;

comment on table public.week_events is 'Staff-managed single and recurring Week page events. Dates and times are in Addis Ababa.';
comment on table public.week_card_settings is 'Visibility switches for the original Week page cards.';
