import assert from "node:assert/strict";
import { inspect } from "node:util";

async function run() {
  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-service-secret";
  const database = await import("./supabase");
  const originalFetch = globalThis.fetch;
  let response: () => Response | Promise<Response> = () => Response.json([]);
  globalThis.fetch = (async () => response()) as typeof fetch;
  const secret = "SYNTHETIC_PRIVATE_GUEST_OR_SECRET";
  const assertSafe = (error: unknown, expected: RegExp) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, expected);
    assert.doesNotMatch(inspect(error, { depth: 5 }), new RegExp(secret));
    assert.doesNotMatch(inspect(error, { depth: 5 }), /synthetic-service-secret/);
    return true;
  };
  try {
    response = () => Response.json({
      code: "23505", message: `duplicate ${secret}`, details: `Key (${secret}) already exists`,
    }, { status: 409 });
    await assert.rejects(() => database.insert("menu_items", { name: secret }),
      (error) => assertSafe(error, /^supabase 409 23505$/));

    response = () => Response.json({ code: "23514", details: secret }, { status: 400 });
    await assert.rejects(() => database.select("week_events"),
      (error) => assertSafe(error, /^supabase 400$/));

    response = () => new Response(`${secret} ${"x".repeat(5000)}`, { status: 502 });
    await assert.rejects(() => database.rpc("test_rpc"),
      (error) => assertSafe(error, /^supabase 502$/));

    response = () => new Response(`invalid JSON ${secret}`, { status: 200 });
    await assert.rejects(() => database.select("reservations"),
      (error) => assertSafe(error, /^supabase 200: invalid response$/));

    response = () => { throw new Error(`network failure ${secret} synthetic-service-secret`); };
    await assert.rejects(() => database.select("reservations"),
      (error) => assertSafe(error, /^supabase request failed$/));
    await assert.rejects(() => database.uploadStorageObject("gallery-media", "sample.jpg", Buffer.from("sample"), "image/jpeg"),
      (error) => assertSafe(error, /^supabase storage request failed$/));

    response = () => new Response(`upload error ${secret}`, { status: 503 });
    await assert.rejects(() => database.uploadStorageObject("gallery-media", "sample.jpg", Buffer.from("sample"), "image/jpeg"),
      (error) => assertSafe(error, /^supabase storage 503$/));

    response = () => Response.json([{ id: "synthetic" }]);
    assert.deepEqual(await database.select("menu_items"), [{ id: "synthetic" }]);
    response = () => Response.json(true);
    assert.equal(await database.rpc("test_rpc"), true);
    console.log("Supabase failures retain only safe status/unique code; no upstream body, network details or secrets: OK");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
