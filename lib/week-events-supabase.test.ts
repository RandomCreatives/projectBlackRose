import assert from "node:assert/strict";
import { defaultLegacyCardSettings, type WeekEvent } from "./week-events";

async function run() {
  process.env.SUPABASE_URL = "https://unit-test.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-key";
  const events: WeekEvent[] = Array.from({ length: 251 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    title: `Synthetic event ${i}`, description: "", start_date: "2099-01-01", start_time: null, end_time: null,
    repeat_rule: "once", repeat_until: null, is_visible: true, created_at: "2026-01-01T00:00:00Z",
  }));
  const settings = defaultLegacyCardSettings();
  let failReads = false;
  let eventReads = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const target = new URL(String(input));
    const method = init?.method ?? "GET";
    assert.equal(target.origin, "https://unit-test.invalid");
    assert.equal((init?.headers as Record<string, string>).apikey, "synthetic-key");
    if (failReads && method === "GET") return new Response("not available", { status: 503 });
    if (target.pathname.endsWith("/week_events") && method === "GET") {
      eventReads++;
      const after = target.searchParams.get("id")?.replace(/^gt\./, "") ?? "";
      const limit = Number(target.searchParams.get("limit"));
      const visibleOnly = target.searchParams.get("is_visible") === "eq.true";
      // Simulate a PostgREST server configured below the requested page size.
      return Response.json(events.filter((event) => event.id > after && (!visibleOnly || event.is_visible)).slice(0, Math.min(limit, 100)));
    }
    if (target.pathname.endsWith("/week_card_settings") && method === "GET") return Response.json(settings);
    if (target.pathname.endsWith("/week_card_settings") && method === "PATCH") {
      const key = target.searchParams.get("card_key")?.replace(/^eq\./, "");
      const row = settings.find((setting) => setting.card_key === key);
      if (row) Object.assign(row, JSON.parse(String(init?.body)));
      return Response.json(row ? [row] : []);
    }
    if (target.pathname.endsWith("/week_events") && method === "PATCH") {
      const id = target.searchParams.get("id")?.replace(/^eq\./, "");
      const row = events.find((event) => event.id === id);
      if (row) Object.assign(row, JSON.parse(String(init?.body)));
      return Response.json(row ? [row] : []);
    }
    if (target.pathname.endsWith("/week_events") && method === "DELETE") {
      const id = target.searchParams.get("id")?.replace(/^eq\./, "");
      const index = events.findIndex((event) => event.id === id);
      return Response.json(index < 0 ? [] : events.splice(index, 1));
    }
    throw new Error(`Unexpected synthetic request: ${method} ${target.pathname}`);
  };
  try {
    const store = await import("./week-events-store");
    const data = await store.getWeekEvents();
    assert.ok(data.available);
    assert.equal(data.events.length, 251);
    assert.equal(eventReads, 4, "older records never crowd newer ones out, even with a lower server row limit");
    assert.equal(await store.updateWeekEvent(events[0].id, { is_visible: false }), true);
    const filtered = await store.getWeekEvents();
    assert.ok(filtered.available && filtered.events.length === 250);
    assert.equal(await store.setLegacyCardVisibility("weekly:tue", true), true);
    const shown = await store.getWeekEvents();
    assert.ok(shown.available && shown.legacy.find((setting) => setting.card_key === "weekly:tue")?.is_visible === true);
    assert.equal(await store.setLegacyCardVisibility("weekly:tue", false), true);
    const hidden = await store.getWeekEvents();
    assert.ok(hidden.available && hidden.legacy.find((setting) => setting.card_key === "weekly:tue")?.is_visible === false);
    for (const setting of settings) assert.equal(await store.setLegacyCardVisibility(setting.card_key, false), true);
    const allOff = await store.getWeekEvents();
    assert.ok(allOff.available && allOff.legacy.every((setting) => !setting.is_visible));
    assert.equal(await store.deleteWeekEvent(events[0].id), true);
    assert.equal(await store.deleteWeekEvent("00000000-0000-4000-8000-999999999999"), false);
    failReads = true;
    const originalError = console.error;
    console.error = () => {};
    try { assert.equal((await store.getWeekEvents()).available, false, "database failure must not republish default cards"); }
    finally { console.error = originalError; }
    console.log("Week event Supabase pagination, visibility, mutations and fail-closed reads: OK");
  } finally {
    globalThis.fetch = originalFetch;
  }
}
run().catch((error) => { console.error(error); process.exit(1); });
