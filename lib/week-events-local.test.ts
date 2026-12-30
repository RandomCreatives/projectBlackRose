import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { WeekEventInput } from "./week-events";

async function run() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "blackrose-week-test-"));
  process.env.LOCAL_DATA_DIR = dir;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const store = await import("./week-events-store");
  const local = await import("./local-store");
  const input: WeekEventInput = {
    title: "Synthetic holiday", description: "Test only", start_date: "2099-01-07",
    start_time: "21:00", end_time: "02:00", repeat_rule: "once", repeat_until: null, is_visible: true,
  };
  try {
    const seeded = await store.getWeekEvents(true);
    assert.ok(seeded.available);
    assert.equal(seeded.events.length, 0);
    assert.equal(seeded.legacy.length, 7);
    assert.deepEqual(seeded.legacy.filter((setting) => setting.is_visible).map((setting) => setting.card_key), ["weekly:fri-hh"],
      "only verified Friday Happy Hour is visible in a fresh local store");
    assert.equal(await store.setLegacyCardVisibility("weekly:tue", true), true);
    assert.ok((await store.getWeekEvents(true)).legacy.find((setting) => setting.card_key === "weekly:tue")?.is_visible,
      "staff can turn an initially hidden card on");

    const created = await Promise.all(Array.from({ length: 25 }, (_, i) => local.localCreateWeekEvent({ ...input, title: `Synthetic ${i}` })));
    assert.equal(new Set(created.map((item) => item.id)).size, 25);
    assert.equal((await local.localReadWeekEvents()).events.length, 25, "concurrent writes do not lose events");
    const id = created[0].id;
    assert.equal(await store.updateWeekEvent(id, { title: "Changed", is_visible: false }), true);
    assert.equal(await store.updateWeekEvent("not-found", { title: "No" }), false);
    const admin = await store.getWeekEvents(true);
    const publicData = await store.getWeekEvents();
    assert.ok(admin.available && publicData.available);
    assert.equal(admin.events.find((item) => item.id === id)?.title, "Changed");
    assert.equal(publicData.events.some((item) => item.id === id), false);

    for (const setting of admin.legacy) assert.equal(await store.setLegacyCardVisibility(setting.card_key, false), true);
    const allOff = await store.getWeekEvents();
    assert.ok(allOff.available && allOff.legacy.every((setting) => !setting.is_visible), "all-off does not trigger a default fallback");
    assert.equal(await store.setLegacyCardVisibility("missing", false), false);
    assert.equal(await store.deleteWeekEvent(id), true);
    assert.equal(await store.deleteWeekEvent(id), false);
    assert.equal((await local.localReadWeekEvents()).events.length, 24);

    // A broken local file must not be replaced with the seed or republish switches.
    const file = path.join(dir, "week-events.json");
    await writeFile(file, "{ broken json");
    const originalError = console.error;
    console.error = () => {};
    try {
      assert.equal((await store.getWeekEvents()).available, false);
    } finally {
      console.error = originalError;
    }
    assert.equal(await readFile(file, "utf8"), "{ broken json");
    const damaged = JSON.stringify({ events: [{ id: "not-a-valid-event" }], legacy: allOff.legacy });
    await writeFile(file, damaged);
    await assert.rejects(() => local.localSetLegacyCardVisibility("weekly:tue", true), /Invalid events file/);
    assert.equal(await readFile(file, "utf8"), damaged, "mutations cannot overwrite a damaged event file");
    console.log("Week event local persistence, concurrent edits, switches and fail-closed reads: OK");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
run().catch((error) => { console.error(error); process.exit(1); });
