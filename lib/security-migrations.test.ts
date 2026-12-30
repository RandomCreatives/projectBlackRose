import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

async function run() {
  const db = new PGlite();
  const menuMigration = await readFile("supabase/migrations/0010_restrict_menu_access.sql", "utf8");
  const loginMigration = await readFile("supabase/migrations/0011_admin_login_throttle.sql", "utf8");
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.menu_categories (id integer primary key, name text, is_active boolean not null);
      create table public.menu_items (id integer primary key, category_id integer, name text, is_available boolean not null);
      alter table public.menu_categories enable row level security;
      alter table public.menu_items enable row level security;
      grant all on public.menu_categories, public.menu_items to anon, authenticated, service_role;
      create policy "public reads live menu categories" on public.menu_categories for select using (is_active = true);
      create policy "public reads live menu items" on public.menu_items for select using (is_available = true);
      insert into public.menu_categories values (1, 'Visible chapter', true), (2, 'Hidden chapter', false);
      insert into public.menu_items values
        (1, 1, 'Visible item', true), (2, 2, 'Item in hidden chapter', true), (3, 1, 'Hidden item', false);
    `);
    await db.exec("set role anon");
    assert.deepEqual((await db.query<{ name: string }>("select name from public.menu_items order by id")).rows.map((row) => row.name),
      ["Visible item", "Item in hidden chapter"], "the old policy did not account for a hidden chapter");
    await db.exec("reset role");

    await db.exec(menuMigration);
    await db.exec(menuMigration); // repeatable and does not touch data
    for (const table of ["menu_categories", "menu_items"]) {
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
        const result = (await db.query<{ anon: boolean; authenticated: boolean }>(
          `select has_table_privilege('anon', $1, $2) anon, has_table_privilege('authenticated', $1, $2) authenticated`,
          [`public.${table}`, privilege],
        )).rows[0];
        assert.deepEqual(result, { anon: false, authenticated: false }, `${table} ${privilege}`);
      }
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
        assert.equal((await db.query<{ allowed: boolean }>(
          "select has_table_privilege('service_role', $1, $2) allowed", [`public.${table}`, privilege],
        )).rows[0].allowed, true);
      }
    }
    await db.exec("set role anon");
    await assert.rejects(() => db.query("select * from public.menu_items"), /permission denied/i);
    await db.exec("reset role; set role service_role");
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.menu_items")).rows[0].n, 3);
    await db.exec("reset role");

    await db.exec(loginMigration);
    await assert.rejects(() => db.exec(loginMigration), /already exist/i, "the guarded migration cannot be accidentally repeated");
    const functionPrivileges = (await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(`
      select has_function_privilege('anon', 'public.consume_admin_login_quota(text)', 'execute') anon,
             has_function_privilege('authenticated', 'public.consume_admin_login_quota(text)', 'execute') authenticated,
             has_function_privilege('service_role', 'public.consume_admin_login_quota(text)', 'execute') service
    `)).rows[0];
    assert.deepEqual(functionPrivileges, { anon: false, authenticated: false, service: true });
    const tablePrivileges = (await db.query<{ anon: boolean; authenticated: boolean; service: boolean; rls: boolean }>(`
      select has_table_privilege('anon', 'public.admin_login_rate_limits', 'select') anon,
             has_table_privilege('authenticated', 'public.admin_login_rate_limits', 'select') authenticated,
             has_table_privilege('service_role', 'public.admin_login_rate_limits', 'select') service,
             (select relrowsecurity from pg_class where oid = 'public.admin_login_rate_limits'::regclass) rls
    `)).rows[0];
    assert.deepEqual(tablePrivileges, { anon: false, authenticated: false, service: false, rls: true });
    const config = (await db.query<{ proconfig: string[] }>(
      "select proconfig from pg_proc where oid = 'public.consume_admin_login_quota(text)'::regprocedure",
    )).rows[0].proconfig;
    assert.ok(config.includes("search_path=pg_catalog"));

    const consume = async (ip: string | null) => (await db.query<{ allowed: boolean }>(
      "select public.consume_admin_login_quota($1) allowed", [ip],
    )).rows[0].allowed;
    const firstIp = "a".repeat(64);
    await db.exec("set role service_role");
    await assert.rejects(() => db.query("select * from public.admin_login_rate_limits"), /permission denied/i);
    for (let i = 0; i < 8; i++) assert.equal(await consume(firstIp), true);
    for (let i = 0; i < 20; i++) assert.equal(await consume(firstIp), false);
    assert.equal(await consume("b".repeat(64)), true, "a blocked IP does not exhaust the shared allowance");
    await db.exec("reset role");
    assert.equal((await db.query<{ n: number }>(
      "select cardinality(attempted_at)::int n from public.admin_login_rate_limits where scope = 'global'",
    )).rows[0].n, 9);
    await assert.rejects(() => consume("198.51.100.1"), /invalid admin login rate-limit key/i, "raw IPs cannot enter the ledger");

    await db.exec("truncate public.admin_login_rate_limits");
    const concurrent = await Promise.all(Array.from({ length: 20 }, () => consume(firstIp)));
    assert.equal(concurrent.filter(Boolean).length, 8, "quota remains bounded when requests arrive together");

    await db.exec("truncate public.admin_login_rate_limits");
    for (let i = 0; i < 40; i++) assert.equal(await consume(i.toString(16).padStart(64, "0")), true);
    assert.equal(await consume("f".repeat(64)), false, "the shared limit applies across addresses");
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.admin_login_rate_limits")).rows[0].n, 41,
      "a denied new IP does not expand the ledger");
    await db.exec(`update public.admin_login_rate_limits
      set attempted_at = array[now() - interval '16 minutes'], last_attempt = now() - interval '16 minutes'`);
    assert.equal(await consume("f".repeat(64)), true, "old attempts expire");
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.admin_login_rate_limits")).rows[0].n, 2,
      "old IP hashes are pruned on a later allowed attempt");

    await db.exec("truncate public.admin_login_rate_limits");
    for (let i = 0; i < 40; i++) assert.equal(await consume(null), true);
    assert.equal(await consume(null), false, "the shared limit still applies when client IP is unavailable");
    console.log("menu access and shared admin login migration: isolation, permissions, quotas and retention OK");
  } finally {
    await db.close();
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
