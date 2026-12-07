-- Provider-independent event preparation only: no queue, sender or SMS exists.
-- Apply 0006 and 0007 first. Do NOT backfill legacy requests or replay these
-- disabled events if a provider is later configured.
create table if not exists public.reservation_notification_events (
  reservation_reference text not null references public.reservations(reference) on delete cascade,
  event_type text not null check (event_type in ('request_acknowledgement', 'host_confirmation')),
  state text not null default 'not_configured' check (state = 'not_configured'),
  recorded_at timestamptz not null default now(),
  primary key (reservation_reference, event_type)
);

comment on table public.reservation_notification_events is
  'Disabled SMS event records only; no delivery is queued or sent. Deleted with the reservation.';
comment on column public.reservation_notification_events.state is
  'not_configured means no provider or sender exists; these records must never be replayed.';

alter table public.reservation_notification_events enable row level security;
revoke all on table public.reservation_notification_events from public, anon, authenticated, service_role;
grant select on table public.reservation_notification_events to service_role;

-- An event is recorded transactionally with the booking or staff status change.
-- The compound primary key makes repeated status updates idempotent. Confirmation
-- requires a real transition to confirmed and a recorded acknowledgement event.
-- Only dated rows with the current phone/SMS consent version generate events.
-- Older, unknown or missing consent is never upgraded or backfilled.
create or replace function public.record_reservation_notification_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  kind text;
begin
  if new.visit_date is null or new.contact_consent_at is null
     or new.contact_consent_version is distinct from 'reservation-phone-sms-v2' then
    return new;
  end if;

  if tg_op = 'INSERT' and new.status = 'requested' then
    kind := 'request_acknowledgement';
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'confirmed'
        and exists (
          select 1 from public.reservation_notification_events
          where reservation_reference = new.reference and event_type = 'request_acknowledgement'
        ) then
    kind := 'host_confirmation';
  end if;

  if kind is not null then
    insert into public.reservation_notification_events (reservation_reference, event_type)
      values (new.reference, kind)
      on conflict (reservation_reference, event_type) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.record_reservation_notification_event() from public, anon, authenticated, service_role;

drop trigger if exists reservation_notification_event on public.reservations;
create trigger reservation_notification_event
  after insert or update of status on public.reservations
  for each row execute function public.record_reservation_notification_event();
