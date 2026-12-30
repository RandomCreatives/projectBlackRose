-- Local preparation only: obtain approval and verify all clients before applying.
-- The site reads and writes menu data through its server-side service role.
-- Public RLS previously exposed available items even in hidden categories.
-- Remove the unnecessary direct API grants and the public-read policies.
-- This does not delete or modify menu rows.

alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;

revoke all on table public.menu_categories from public, anon, authenticated;
revoke all on table public.menu_items from public, anon, authenticated;
drop policy if exists "public reads live menu categories" on public.menu_categories;
drop policy if exists "public reads live menu items" on public.menu_items;

grant select, insert, update, delete on table public.menu_categories to service_role;
grant select, insert, update, delete on table public.menu_items to service_role;
