import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CONTACT_CONSENT_VERSION } from "./reservation-consent";
import {
  localDeleteReservation, localListReservations, localPurgeOldReservations,
  localSaveReservation, localUpdateReservation, type LocalReservation,
} from "./local-store";

async function run() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "blackrose-reservation-test-"));
  process.env.LOCAL_DATA_DIR = dir;
  try {
    const row = (reference: string, overrides: Partial<LocalReservation> = {}): LocalReservation => ({
      reference, created_at: "2026-04-01T20:00:00.000Z", name: "Guest", phone: "+251911234567",
      guests: "2 guests", night: "Saturday", time: "Around 7:30pm", notes: "", status: "requested",
      source: "web", handled_at: null, ...overrides,
    });
    const consent = { visit_date: "2026-04-04", contact_consent_at: "2026-04-01T20:00:00Z", contact_consent_version: CONTACT_CONSENT_VERSION };
    const prepared = await localSaveReservation(row("BR-EVENT", consent));
    assert.deepEqual(prepared.reservation_notification_events?.map((event) => [event.event_type, event.state]), [
      ["request_acknowledgement", "not_configured"],
    ]);
    assert.doesNotMatch(JSON.stringify(prepared.reservation_notification_events), /Guest|251911234567/);
    await assert.rejects(() => localSaveReservation(row("BR-EVENT", consent)), /Duplicate reservation reference/);

    let updated = await localUpdateReservation("BR-EVENT", { notes: "Host reviewing" });
    assert.equal(updated?.reservation_notification_events?.length, 1);
    updated = await localUpdateReservation("BR-EVENT", { status: "confirmed" });
    assert.deepEqual(updated?.reservation_notification_events?.map((event) => [event.event_type, event.state]), [
      ["request_acknowledgement", "not_configured"], ["host_confirmation", "not_configured"],
    ]);
    await localUpdateReservation("BR-EVENT", { status: "confirmed" });
    await localUpdateReservation("BR-EVENT", { status: "cancelled" });
    updated = await localUpdateReservation("BR-EVENT", { status: "confirmed" });
    assert.equal(updated?.reservation_notification_events?.length, 2, "repeated approval must not duplicate confirmation events");
    await localDeleteReservation("BR-EVENT");

    // No exact date or recorded permission means no guessed SMS event for old data.
    await localSaveReservation(row("BR-LEGAC"));
    updated = await localUpdateReservation("BR-LEGAC", { status: "confirmed" });
    assert.deepEqual(updated?.reservation_notification_events, []);
    await localDeleteReservation("BR-LEGAC");
    const otherConsent = await localSaveReservation(row("BR-OTHER", { ...consent, contact_consent_version: "unknown" }));
    assert.deepEqual(otherConsent.reservation_notification_events, []);
    await localDeleteReservation("BR-OTHER");

    // At 00:05 on Apr 2 in Addis, the 30-calendar-day cutoff is Mar 3.
    const now = new Date("2026-04-01T21:05:00Z");
    await localSaveReservation(row("BR-PASTD", { visit_date: "2026-03-03" }));
    await localSaveReservation(row("BR-NEARD", { visit_date: "2026-03-04" }));
    await localSaveReservation(row("BR-FUTUR", { created_at: "2025-01-01T00:00:00Z", visit_date: "2026-12-01" }));
    await localSaveReservation(row("BR-OLDLG", { created_at: "2026-03-02T21:04:59Z" }));
    await localSaveReservation(row("BR-BOUND", { created_at: "2026-03-02T21:05:00Z" }));
    await localSaveReservation(row("BR-BADDT", { visit_date: "2026-02-30" }));
    await localSaveReservation(row("BR-BADTS", { created_at: "not-a-timestamp" }));
    await assert.rejects(() => localPurgeOldReservations(29, now), /at least 30/);
    await assert.rejects(() => localPurgeOldReservations(30.5, now), /at least 30/);
    assert.equal(await localPurgeOldReservations(30, now), 2);
    const survivors = new Set((await localListReservations()).map((item) => item.reference));
    assert.deepEqual(survivors, new Set(["BR-NEARD", "BR-FUTUR", "BR-BOUND", "BR-BADDT", "BR-BADTS"]));
    console.log("local event preparation, legacy records and retention boundaries: OK");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
