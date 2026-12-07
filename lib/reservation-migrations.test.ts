import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { CONTACT_CONSENT_VERSION } from "./reservation-consent";

async function run() {
  const db = new PGlite({ extensions: { pgcrypto } });
  const migration = (name: string) => readFile(`supabase/migrations/${name}.sql`, "utf8");
  try {
    // Supabase normally supplies these roles and gives its service role BYPASSRLS.
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    // Simulate permissive Supabase default grants, not just vanilla PostgreSQL defaults.
    await db.exec(`alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
    await db.exec(await migration("0001_reservations"));
    await db.exec("grant select, insert, update, delete on public.reservations to anon, authenticated, service_role;");
    await db.exec(`insert into public.reservations (reference, name, phone, guests, night, "time")
      values ('BR-LEG01', 'Legacy Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm')`);

    const privileges = async (functionName: string) => (await db.query<{ anon: boolean; auth: boolean; service: boolean }>(
      `select has_function_privilege('anon', $1, 'execute') as anon,
              has_function_privilege('authenticated', $1, 'execute') as auth,
              has_function_privilege('service_role', $1, 'execute') as service`, [functionName],
    )).rows[0];
    assert.equal((await privileges("public.purge_old_reservations(integer)")).anon, true,
      "simulate the original public EXECUTE exposure");

    const lockdown = await migration("0006_lock_down_reservation_cleanup");
    await db.exec(lockdown);
    await db.exec(lockdown); // independently deployable and safe to repeat
    assert.deepEqual(await privileges("public.purge_old_reservations(integer)"), { anon: false, auth: false, service: true });
    const tablePrivileges = (await db.query<{ anon: boolean; auth: boolean; service: boolean }>(
      `select has_table_privilege('anon', 'public.reservations', 'select') anon,
              has_table_privilege('authenticated', 'public.reservations', 'insert') auth,
              has_table_privilege('service_role', 'public.reservations', 'select') service`,
    )).rows[0];
    assert.deepEqual(tablePrivileges, { anon: false, auth: false, service: true });
    await db.exec("set role anon");
    await assert.rejects(() => db.query("select public.purge_old_reservations(0)"), /permission denied/i);
    await assert.rejects(() => db.query("select * from public.reservations"), /permission denied/i);
    await db.exec("reset role");
    await db.exec("set role service_role");
    assert.equal((await db.query<{ removed: number }>("select public.purge_old_reservations(45) removed")).rows[0].removed, 0,
      "the independently applied lockdown must leave the old service-role cleanup usable");
    await db.exec("reset role");

    const foundation = await migration("0007_reservation_foundation");
    const events = await migration("0008_reservation_notification_events");
    assert.ok(events.includes(CONTACT_CONSENT_VERSION), "event trigger must match the consent version shown by the form");
    await db.exec(foundation);
    await db.exec(events);
    await db.exec(foundation);
    await db.exec(events); // repeated migrations must not duplicate triggers or events
    assert.deepEqual(await privileges("public.purge_old_reservations(integer)"), { anon: false, auth: false, service: true });
    assert.deepEqual(await privileges("public.consume_reservation_quota(text,text)"), { anon: false, auth: false, service: true });
    assert.deepEqual(await privileges("public.record_reservation_notification_event()"), { anon: false, auth: false, service: false });
    const eventPrivileges = (await db.query<{ anon: boolean; auth: boolean; service_read: boolean; service_write: boolean }>(
      `select has_table_privilege('anon', 'public.reservation_notification_events', 'select') anon,
              has_table_privilege('authenticated', 'public.reservation_notification_events', 'select') auth,
              has_table_privilege('service_role', 'public.reservation_notification_events', 'select') service_read,
              has_table_privilege('service_role', 'public.reservation_notification_events', 'insert') service_write`,
    )).rows[0];
    assert.deepEqual(eventPrivileges, { anon: false, auth: false, service_read: true, service_write: false });
    await db.exec("set role anon");
    await assert.rejects(() => db.query("select * from public.reservation_notification_events"), /permission denied/i);
    await assert.rejects(() => db.query("select public.consume_reservation_quota(repeat('a', 64), null)"), /permission denied/i);
    await db.exec("reset role");
    const security = (await db.query<{ prosecdef: boolean; proconfig: string[] }>(
      `select prosecdef, proconfig from pg_proc where oid = 'public.purge_old_reservations(integer)'::regprocedure`,
    )).rows[0];
    assert.equal(security.prosecdef, true);
    assert.ok(security.proconfig.includes("search_path=pg_catalog"));
    const legacy = (await db.query<{ visit_date: string | null; contact_consent_at: string | null; contact_consent_version: string | null }>(
      "select visit_date::text, contact_consent_at::text, contact_consent_version from public.reservations where reference = 'BR-LEG01'",
    )).rows[0];
    assert.deepEqual(legacy, { visit_date: null, contact_consent_at: null, contact_consent_version: null });
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.reservation_notification_events")).rows[0].n, 0);

    await db.exec("set role service_role");
    // The old deployed app can still insert a weekday-only request during rollout.
    await db.exec(`insert into public.reservations (reference, name, phone, guests, night, "time")
      values ('BR-OLDAP', 'Old App Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm')`);
    await db.exec("update public.reservations set status = 'confirmed' where reference = 'BR-LEG01'");
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.reservation_notification_events")).rows[0].n, 0,
      "legacy confirmations must never be interpreted as SMS consent");

    await db.query(`insert into public.reservations (reference, name, phone, guests, night, "time", visit_date, contact_consent_at, contact_consent_version)
      values ('BR-NEW01', 'New Guest', '+251911234567', '2 guests', 'Saturday', 'Around 7:30pm',
        (now() at time zone 'Africa/Addis_Ababa')::date + 3, now(), $1)`, [CONTACT_CONSENT_VERSION]);
    const eventRows = async (ref: string) => (await db.query<{ event_type: string; state: string }>(
      "select event_type, state from public.reservation_notification_events where reservation_reference = $1 order by event_type", [ref],
    )).rows;
    assert.deepEqual(await eventRows("BR-NEW01"), [{ event_type: "request_acknowledgement", state: "not_configured" }]);
    await db.exec("update public.reservations set notes = 'Reviewing' where reference = 'BR-NEW01'");
    assert.equal((await eventRows("BR-NEW01")).length, 1);
    await db.exec("update public.reservations set status = 'confirmed' where reference = 'BR-NEW01'");
    await db.exec("update public.reservations set status = 'confirmed' where reference = 'BR-NEW01'");
    await db.exec("update public.reservations set status = 'cancelled' where reference = 'BR-NEW01'");
    await db.exec("update public.reservations set status = 'confirmed' where reference = 'BR-NEW01'");
    assert.deepEqual(await eventRows("BR-NEW01"), [
      { event_type: "host_confirmation", state: "not_configured" },
      { event_type: "request_acknowledgement", state: "not_configured" },
    ], "each type is recorded once, including repeated host approval");
    await assert.rejects(() => db.exec(`insert into public.reservation_notification_events (reservation_reference, event_type)
      values ('BR-NEW01', 'host_confirmation')`), /permission denied/i);
    await assert.rejects(() => db.exec("update public.reservation_notification_events set state = 'not_configured'"), /permission denied/i);

    // Unknown future consent versions or missing dates never prepare an event.
    await db.exec(`insert into public.reservations (reference, name, phone, guests, night, "time", visit_date, contact_consent_at, contact_consent_version)
      values ('BR-UNKNW', 'Other Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', current_date + 2, now(), 'unknown')`);
    await db.exec("update public.reservations set status = 'confirmed' where reference = 'BR-UNKNW'");
    assert.deepEqual(await eventRows("BR-UNKNW"), []);
    await db.exec(`insert into public.reservations (reference, name, phone, guests, night, "time", visit_date, contact_consent_at, contact_consent_version)
      values ('BR-OLDCO', 'Earlier Consent', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', current_date + 2, now(), 'reservation-phone-sms-v1')`);
    await db.exec("update public.reservations set status = 'confirmed' where reference = 'BR-OLDCO'");
    assert.deepEqual(await eventRows("BR-OLDCO"), [], "an older wording must not be promoted to the current consent version");
    await db.exec("delete from public.reservations where reference = 'BR-NEW01'");
    assert.deepEqual(await eventRows("BR-NEW01"), [], "events cascade when a reservation is deleted");

    // Shared limits are atomic DB upserts, separated by phone and IP and private to the server.
    const phone = "a".repeat(64), ip = "b".repeat(64);
    for (let i = 1; i <= 7; i++) {
      const result = await db.query<{ allowed: boolean }>("select public.consume_reservation_quota($1, $2) allowed", [phone, ip]);
      assert.equal(result.rows[0].allowed, i <= 6, `phone and IP attempt ${i}`);
    }
    const newIp = "c".repeat(64);
    assert.equal((await db.query<{ allowed: boolean }>("select public.consume_reservation_quota($1, $2) allowed", [phone, newIp])).rows[0].allowed, false,
      "a different IP cannot reset a phone limit");
    const sharedIp = "d".repeat(64);
    for (let i = 0; i < 7; i++) {
      const differentPhone = i.toString(16).padStart(64, "0");
      const result = await db.query<{ allowed: boolean }>("select public.consume_reservation_quota($1, $2) allowed", [differentPhone, sharedIp]);
      assert.equal(result.rows[0].allowed, i < 6, `shared IP attempt ${i + 1}`);
    }
    await assert.rejects(() => db.query("select public.consume_reservation_quota($1, null)", ["not-a-hash"]), /invalid rate-limit key/i);
    await assert.rejects(() => db.query("select * from public.reservation_rate_limits"), /permission denied/i);
    await db.exec("reset role");
    await db.query(`insert into public.reservation_rate_limits (scope, key_hash, bucket_start)
      values ('phone', $1, now() - interval '25 hours')`, ["e".repeat(64)]);
    await db.query("select public.consume_reservation_quota($1, null)", ["f".repeat(64)]);
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.reservation_rate_limits where key_hash = $1", ["e".repeat(64)])).rows[0].n, 0);

    // Retention uses venue calendar dates, never infers a legacy visit date, and cascades events.
    await db.query(`insert into public.reservations (reference, created_at, name, phone, guests, night, "time", visit_date, contact_consent_at, contact_consent_version) values
      ('BR-OLDVS', now(), 'Past Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', (now() at time zone 'Africa/Addis_Ababa')::date - 30, now(), $1),
      ('BR-NEWVS', now(), 'Near Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', (now() at time zone 'Africa/Addis_Ababa')::date - 29, now(), $1),
      ('BR-FUTUR', now() - interval '90 days', 'Future Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', (now() at time zone 'Africa/Addis_Ababa')::date + 5, now(), $1),
      ('BR-OLDLG', now() - interval '31 days', 'Old Legacy', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', null, null, null),
      ('BR-NEWLG', now() - interval '29 days', 'New Legacy', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', null, null, null)`, [CONTACT_CONSENT_VERSION]);
    await assert.rejects(() => db.query("select public.purge_old_reservations(29)"), /at least 30/i);
    await assert.rejects(() => db.query("select public.purge_old_reservations(null)"), /at least 30/i);
    const purge = (await db.query<{ removed: number }>("select public.purge_old_reservations(30) removed")).rows[0].removed;
    assert.equal(purge, 2);
    const refs = (await db.query<{ reference: string }>("select reference from public.reservations order by reference")).rows.map((r) => r.reference);
    assert.ok(!refs.includes("BR-OLDVS") && !refs.includes("BR-OLDLG"));
    assert.ok(refs.includes("BR-NEWVS") && refs.includes("BR-FUTUR") && refs.includes("BR-NEWLG"));
    assert.deepEqual(await eventRows("BR-OLDVS"), []);

    // A failure recording the event rolls back its reservation, so event history cannot be silently lost.
    await db.exec(`create function public.test_fail_event() returns trigger language plpgsql as $$ begin raise exception 'test event failure'; end $$;
      create trigger test_fail_event before insert on public.reservation_notification_events for each row execute function public.test_fail_event();`);
    await assert.rejects(() => db.query(`insert into public.reservations (reference, name, phone, guests, night, "time", visit_date, contact_consent_at, contact_consent_version)
      values ('BR-ROLLB', 'Test Guest', '0911234567', '2 guests', 'Friday', 'Around 7:30pm', current_date + 1, now(), $1)`, [CONTACT_CONSENT_VERSION]), /test event failure/i);
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from public.reservations where reference = 'BR-ROLLB'")).rows[0].n, 0);
    console.log("reservation migrations, privileges, disabled events, quota and retention: OK");
  } finally {
    await db.close();
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
