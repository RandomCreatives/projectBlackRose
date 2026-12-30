import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { defaultLegacyCardSettings } from "./week-events";

async function run() {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    // Supabase installations can have permissive default grants; the migration must revoke them.
    await db.exec("alter default privileges in schema public grant all on tables to anon, authenticated, service_role;");
    await db.exec("create table public.reservations (reference text primary key); insert into public.reservations values ('SYNTHETIC');");
    const migration = await readFile("supabase/migrations/0009_week_events.sql", "utf8");
    await db.exec(migration);
    const seeded = (await db.query<{ card_key: string; is_visible: boolean }>("select card_key, is_visible from public.week_card_settings order by card_key")).rows;
    assert.deepEqual(seeded, defaultLegacyCardSettings().sort((a, b) => a.card_key.localeCompare(b.card_key)));
    assert.deepEqual(seeded.filter((row) => row.is_visible), [{ card_key: "weekly:fri-hh", is_visible: true }],
      "only the verified Friday Happy Hour card is on by default");
    await db.exec("insert into public.week_card_settings (card_key) values ('test:default-hidden');");
    assert.equal((await db.query<{ is_visible: boolean }>("select is_visible from public.week_card_settings where card_key = 'test:default-hidden'")).rows[0].is_visible, false,
      "a new setting is hidden unless explicitly enabled");
    await db.exec("delete from public.week_card_settings where card_key = 'test:default-hidden';");
    await db.exec("update public.week_card_settings set is_visible = true where card_key = 'weekly:tue';");
    await db.exec("update public.week_card_settings set is_visible = false where card_key = 'weekly:fri-hh';");
    await db.exec(migration);
    const switched = (await db.query<{ card_key: string; is_visible: boolean }>("select card_key, is_visible from public.week_card_settings where card_key in ('weekly:tue', 'weekly:fri-hh') order by card_key")).rows;
    assert.deepEqual(switched, [
      { card_key: "weekly:fri-hh", is_visible: false },
      { card_key: "weekly:tue", is_visible: true },
    ], "reapplying the migration preserves switches in both directions");
    assert.equal((await db.query<{ count: number }>("select count(*)::int as count from public.reservations")).rows[0].count, 1);

    for (const table of ["week_events", "week_card_settings"]) {
      const perms = (await db.query<{ anon_read: boolean; auth_write: boolean; service_read: boolean; service_insert: boolean; service_update: boolean; service_delete: boolean; rls: boolean }>(
        `select has_table_privilege('anon', $1, 'select') anon_read,
                has_table_privilege('authenticated', $1, 'update') auth_write,
                has_table_privilege('service_role', $1, 'select') service_read,
                has_table_privilege('service_role', $1, 'insert') service_insert,
                has_table_privilege('service_role', $1, 'update') service_update,
                has_table_privilege('service_role', $1, 'delete') service_delete,
                (select relrowsecurity from pg_class where oid = $1::regclass) rls`, [`public.${table}`],
      )).rows[0];
      assert.deepEqual(perms, {
        anon_read: false, auth_write: false, service_read: true,
        service_insert: table === "week_events", service_update: true, service_delete: table === "week_events", rls: true,
      });
      for (const role of ["anon", "authenticated"]) {
        for (const privilege of ["select", "insert", "update", "delete"]) {
          const check = await db.query<{ allowed: boolean }>(
            "select has_table_privilege($1, $2, $3) as allowed", [role, `public.${table}`, privilege],
          );
          assert.equal(check.rows[0].allowed, false, `${role} cannot ${privilege} ${table}`);
        }
      }
    }
    await db.exec("set role anon");
    await assert.rejects(() => db.exec("select * from public.week_events"), /permission denied/i);
    await assert.rejects(() => db.exec("update public.week_card_settings set is_visible = true"), /permission denied/i);
    await db.exec("reset role");
    await db.exec("set role service_role");
    await assert.rejects(() => db.exec("delete from public.week_card_settings where card_key = 'weekly:tue'"), /permission denied/i);
    await assert.rejects(() => db.exec("insert into public.week_card_settings (card_key) values ('extra')"), /permission denied/i);
    await db.exec(`insert into public.week_events (title, start_date, start_time, end_time, repeat_rule, repeat_until)
      values ('Synthetic overnight', '2028-01-31', '22:00', '02:00', 'monthly', '2028-05-31')`);
    await db.exec("update public.week_events set is_visible = false where title = 'Synthetic overnight'");
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.week_events where not is_visible")).rows[0].n, 1);
    await assert.rejects(() => db.exec("insert into public.week_events (title, start_date) values ('  ', '2028-01-01')"), /check constraint/i);
    await assert.rejects(() => db.exec("insert into public.week_events (title, start_date, start_time) values ('Bad time', '2028-01-01', '25:00')"), /check constraint/i);
    await assert.rejects(() => db.exec("insert into public.week_events (title, start_date, end_time) values ('No start', '2028-01-01', '02:00')"), /check constraint/i);
    await assert.rejects(() => db.exec("insert into public.week_events (title, start_date, start_time, end_time) values ('Same time', '2028-01-01', '02:00', '02:00')"), /check constraint/i);
    await assert.rejects(() => db.exec("insert into public.week_events (title, start_date, repeat_rule) values ('Bad repeat', '2028-01-01', 'daily')"), /check constraint/i);
    await assert.rejects(() => db.exec("insert into public.week_events (title, start_date, repeat_until) values ('Once with end', '2028-01-01', '2028-02-01')"), /check constraint/i);
    await assert.rejects(() => db.exec("insert into public.week_events (title, start_date, repeat_rule, repeat_until) values ('Backwards', '2028-02-01', 'weekly', '2028-01-01')"), /check constraint/i);
    await db.exec("delete from public.week_events where title = 'Synthetic overnight'");
    await db.exec("reset role");
    console.log("Week event migration, repeatable switches, checks and database privileges: OK");
  } finally {
    await db.close();
  }
}
run().catch((error) => { console.error(error); process.exit(1); });
