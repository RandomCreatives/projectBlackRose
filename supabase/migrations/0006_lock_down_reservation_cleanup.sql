-- Urgent, independently deployable permission fix. It does not delete data.
-- The application uses only the server-side service role for reservations.
alter table public.reservations enable row level security;
revoke all on table public.reservations from public, anon, authenticated;
grant select, insert, update, delete on table public.reservations to service_role;

-- This SECURITY DEFINER function previously inherited PUBLIC execute access.
-- Without this revoke, an anonymous caller could trigger destructive cleanup.
revoke all on function public.purge_old_reservations(integer) from public, anon, authenticated;
grant execute on function public.purge_old_reservations(integer) to service_role;
alter function public.purge_old_reservations(integer) set search_path = pg_catalog;
