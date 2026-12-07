import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { venueDateISO } from "./reservation-date";
import { CONTACT_CONSENT_VERSION } from "./reservation-consent";

const payload = (phone = "0911234567") => ({
  name: "Sample Guest", phone, guests: "2 guests", date: venueDateISO(), time: "Around 7:30pm",
  notes: "Sample note", consent: true, consentVersion: CONTACT_CONSENT_VERSION, website: "",
});
const request = (body: unknown, ip = "203.0.113.1") => new Request("http://example.test/api/reservations", {
  method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body),
});

async function child(mode: string) {
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  delete process.env.ALLOW_FILE_STORE;
  delete process.env.VERCEL;
  delete process.env.RESERVATION_TRUST_PROXY;
  delete process.env.RESERVATION_RATE_LIMIT_SECRET;
  delete process.env.ADMIN_SESSION_SECRET;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (mode !== "--no-backend") {
    process.env.SUPABASE_URL = "https://database.example.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
    if (mode !== "--no-secret") process.env.ADMIN_SESSION_SECRET = "test-secret-for-rate-limiting-only";
  }
  let fetchCount = 0;
  let inserted: Record<string, unknown> | undefined;
  let listUrl = "";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    fetchCount++;
    const url = String(input);
    if (mode === "--db-failure") return new Response("internal test database detail", { status: 503 });
    if (url.includes("/rpc/consume_reservation_quota")) return Response.json(true);
    if (url.includes("/rest/v1/reservations") && init?.method === "POST") {
      inserted = JSON.parse(String(init.body)) as Record<string, unknown>;
      return Response.json([inserted], { status: 201 });
    }
    if (url.includes("/rest/v1/reservations") && (!init?.method || init.method === "GET")) {
      listUrl = url;
      return Response.json([{ ...inserted, handled_at: null, reservation_notification_events: [
        { event_type: "request_acknowledgement", state: "not_configured", recorded_at: new Date().toISOString() },
      ] }]);
    }
    throw new Error(`Unexpected external request: ${url}`);
  }) as typeof fetch;
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.join(" ")); };
  const originalLog = console.log;
  const logs: string[] = [];
  console.log = (...args: unknown[]) => { logs.push(args.join(" ")); };
  try {
    const { POST } = await import("../app/api/reservations/route");
    const response = await POST(request(payload()));
    const body = await response.json();
    if (mode === "--db-success") {
      assert.equal(response.status, 201);
      assert.match(body.reference, /^BR-[A-Z0-9]{5}$/);
      assert.equal(fetchCount, 2, "a request performs quota + persistence, never an SMS call");
      assert.equal(inserted?.status, "requested");
      assert.equal(inserted?.phone, "+251911234567");
      assert.equal(inserted?.visit_date, venueDateISO());
      assert.equal(inserted?.contact_consent_version, CONTACT_CONSENT_VERSION);
      assert.ok(inserted?.contact_consent_at);
      const { listReservations } = await import("./store");
      const rows = await listReservations();
      assert.equal(rows[0].reservation_notification_events?.[0].state, "not_configured");
      assert.match(new URL(listUrl).searchParams.get("select") ?? "", /reservation_notification_events/);
      assert.equal(fetchCount, 3);
      assert.doesNotMatch(logs.join(" "), /Sample Guest|251911234567|Sample note/);
    } else {
      assert.equal(response.status, 503);
      assert.match(body.errors[0], /call us/i);
      assert.doesNotMatch(JSON.stringify(body), /internal test database detail|test-service-key/);
      assert.equal(fetchCount, mode === "--db-failure" ? 1 : 0, "fail closed before any reservation insert");
      assert.equal(errors[0], "reservation.quota_unavailable");
    }
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
}

async function run() {
  const mode = process.argv[2];
  if (mode?.startsWith("--")) return child(mode);

  const dir = await mkdtemp(path.join(os.tmpdir(), "blackrose-api-test-"));
  const now = Date.now;
  const originalLog = console.log;
  const logs: string[] = [];
  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.VERCEL;
    process.env.RESERVATION_TRUST_PROXY = "1";
    process.env.LOCAL_DATA_DIR = dir;
    // Avoid a test straddling a fixed ten-minute bucket boundary.
    const instant = now();
    Date.now = () => Math.floor(instant / 600_000) * 600_000 + 300_000;
    console.log = (...args: unknown[]) => { logs.push(args.join(" ")); };
    const { POST } = await import("../app/api/reservations/route");
    const { localListReservations } = await import("./local-store");

    const unsupported = await POST(new Request("http://example.test/api/reservations", { method: "POST", body: "{}" }));
    assert.equal(unsupported.status, 415);
    const malformed = await POST(new Request("http://example.test/api/reservations", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }));
    assert.equal(malformed.status, 400);
    const oversized = await POST(request({ value: "x".repeat(5000) }));
    assert.equal(oversized.status, 413);
    const invalid = await POST(request({ ...payload(), consent: false, guests: "100 guests" }));
    assert.equal(invalid.status, 422);
    const invalidBody = await invalid.json();
    assert.ok(invalidBody.fieldErrors.consent && invalidBody.fieldErrors.guests);
    for (const version of [undefined, "reservation-phone-sms-v1", "unknown"]) {
      const staleConsent = await POST(request({ ...payload(), consentVersion: version }));
      assert.equal(staleConsent.status, 422);
      assert.match((await staleConsent.json()).fieldErrors.consent, /refresh.*contact permission/i);
    }
    const oldClient = await POST(request({ name: "Sample Guest", night: "Friday" }));
    assert.equal(oldClient.status, 422);
    assert.match((await oldClient.json()).errors[0], /refresh/i);
    assert.equal((await localListReservations()).length, 0);

    const bot = await POST(request({ website: "filled-by-a-bot" }));
    assert.equal(bot.status, 200);
    assert.equal((await bot.json()).reference, "BR-00000");
    assert.equal((await localListReservations()).length, 0);

    for (let i = 0; i < 6; i++) {
      const response = await POST(request(payload(i % 2 ? "+251 911 234 567" : "0911234567")));
      assert.equal(response.status, 201);
      assert.match((await response.json()).reference, /^BR-[A-Z0-9]{5}$/);
    }
    const tooMany = await POST(request(payload()));
    assert.equal(tooMany.status, 429);
    assert.equal((await POST(request(payload(), "203.0.113.2"))).status, 429,
      "changing IP does not reset the normalized phone quota");
    let rows = await localListReservations();
    assert.equal(rows.length, 6);
    assert.ok(rows.every((row) => row.status === "requested" && row.phone === "+251911234567"));
    assert.ok(rows.every((row) => row.visit_date === venueDateISO() && row.contact_consent_version === CONTACT_CONSENT_VERSION));
    assert.ok(rows.every((row) => row.reservation_notification_events?.[0].state === "not_configured"));

    // A trusted shared IP is limited even if the caller rotates phone numbers.
    const phone = (n: number) => `0911${String(300000 + n).padStart(6, "0")}`;
    for (let i = 0; i < 7; i++) {
      const res = await POST(request(payload(phone(i)), "203.0.113.3"));
      assert.equal(res.status, i < 6 ? 201 : 429, `IP attempt ${i + 1}`);
    }
    // Vercel-specific headers are not trusted by a different proxy.
    for (let i = 0; i < 7; i++) {
      const req = request(payload(phone(10 + i)), "203.0.113.5");
      req.headers.set("x-vercel-forwarded-for", `198.51.100.${i + 1}`);
      const res = await POST(req);
      assert.equal(res.status, i < 6 ? 201 : 429, `spoofed Vercel header attempt ${i + 1}`);
    }
    // Equivalent IPv6 spellings must share one bucket.
    for (let i = 0; i < 7; i++) {
      const ip = i % 2 ? "2001:db8::1" : "2001:0db8:0000:0000:0000:0000:0000:0001";
      const res = await POST(request(payload(phone(20 + i)), ip));
      assert.equal(res.status, i < 6 ? 201 : 429, `IPv6 attempt ${i + 1}`);
    }
    // Never trust client forwarding headers on a non-Vercel host without an explicit proxy opt-in.
    delete process.env.RESERVATION_TRUST_PROXY;
    for (let i = 0; i < 7; i++) {
      const res = await POST(request(payload(phone(40 + i)), "203.0.113.4"));
      assert.equal(res.status, 201, "untrusted forwarding header must not create a shared IP bucket");
    }
    rows = await localListReservations();
    assert.equal(rows.length, 31);
    assert.doesNotMatch(logs.join(" "), /Sample Guest|251911234567|Sample note/);
  } finally {
    Date.now = now;
    console.log = originalLog;
    await rm(dir, { recursive: true, force: true });
  }

  for (const mode of ["--no-backend", "--no-secret", "--db-failure", "--db-success"]) {
    const result = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", process.argv[1], mode], {
      env: process.env, encoding: "utf8", timeout: 30_000,
    });
    assert.equal(result.status, 0, `${mode}: ${result.stderr || result.stdout}`);
  }
  console.log("reservation API, quotas, privacy-safe logs, backend failures and staged database access: OK");
}

run().catch((error) => { console.error(error); process.exit(1); });
