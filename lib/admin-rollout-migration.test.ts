import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { CONTACT_CONSENT_VERSION } from "./reservation-consent";

async function run() {
  const db = new PGlite({ extensions: { pgcrypto } });
  const file = (path: string) => readFile(path, "utf8");
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    await db.exec(await file("supabase/migrations/0001_reservations.sql"));
    await db.exec(await file("supabase/migrations/0006_lock_down_reservation_cleanup.sql"));
    await db.exec(`insert into public.reservations (reference, name, phone, guests, night, "time")
      values ('BR-OLD01', 'Synthetic Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm')`);

    const parts = await Promise.all([
      file("supabase/rollouts/booking_week_preflight.sql"),
      file("supabase/migrations/0007_reservation_foundation.sql"),
      file("supabase/migrations/0008_reservation_notification_events.sql"),
      file("supabase/migrations/0009_week_events.sql"),
    ]);
    const bundle = parts.join("\n\n");

    // Unexpected pre-existing event objects must stop the one-time rollout.
    await db.exec("create table public.week_events (id integer);");
    await assert.rejects(() => db.exec(parts[0]), /preconditions changed/i);
    await db.exec("drop table public.week_events;");

    // Test the exact concatenated rollout as a transaction, including failure rollback.
    await db.exec("begin;");
    await assert.rejects(() => db.exec(`${bundle}\nselect 1 / 0;`), /division by zero/i);
    await db.exec("rollback;");
    const afterRollback = (await db.query<{ events: string | null; quota: string | null; old_rows: number }>(
      `select to_regclass('public.week_events')::text events,
              to_regprocedure('public.consume_reservation_quota(text,text)')::text quota,
              (select count(*)::int from public.reservations) old_rows`,
    )).rows[0];
    assert.deepEqual(afterRollback, { events: null, quota: null, old_rows: 1 });

    await db.exec(`begin;\n${bundle}\ncommit;`);
    const legacy = (await db.query<{ visit_date: string | null; consent: string | null }>(
      "select visit_date::text, contact_consent_version consent from public.reservations where reference = 'BR-OLD01'",
    )).rows[0];
    assert.deepEqual(legacy, { visit_date: null, consent: null }, "existing requests are retained without invented consent");
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.reservation_notification_events")).rows[0].n, 0);

    const cards = (await db.query<{ card_key: string; is_visible: boolean }>(
      "select card_key, is_visible from public.week_card_settings order by card_key",
    )).rows;
    assert.equal(cards.length, 7);
    assert.deepEqual(cards.filter((card) => card.is_visible), [{ card_key: "weekly:fri-hh", is_visible: true }]);
    await assert.rejects(() => db.exec(parts[0]), /preconditions changed/i, "the one-time guard prevents accidental reapplication");

    // Exercise the new database relationship with synthetic data only. It prepares
    // disabled records; no SMS sender or cleanup is run by this migration.
    await db.query(`insert into public.reservations
      (reference, name, phone, guests, night, "time", visit_date, contact_consent_at, contact_consent_version)
      values ('BR-NEW01', 'Synthetic Guest', '+251911234567', '2 guests', 'Saturday', 'Around 7:30pm',
        current_date + 7, now(), $1)`, [CONTACT_CONSENT_VERSION]);
    await db.exec("update public.reservations set status = 'confirmed' where reference = 'BR-NEW01'");
    const notifications = (await db.query<{ event_type: string; state: string }>(
      "select event_type, state from public.reservation_notification_events where reservation_reference = 'BR-NEW01' order by event_type",
    )).rows;
    assert.deepEqual(notifications, [
      { event_type: "host_confirmation", state: "not_configured" },
      { event_type: "request_acknowledgement", state: "not_configured" },
    ]);
    assert.deepEqual((await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(
      `select has_function_privilege('anon', 'public.purge_old_reservations(integer)', 'execute') anon,
              has_function_privilege('authenticated', 'public.purge_old_reservations(integer)', 'execute') authenticated,
              has_function_privilege('service_role', 'public.purge_old_reservations(integer)', 'execute') service`,
    )).rows[0], { anon: false, authenticated: false, service: true });
    console.log("Combined admin rollout, preflight, rollback, preserved requests and safe card defaults: OK");
  } finally {
    await db.close();
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
