import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { safeAdminDestination } from "./admin-path";
import { readLimitedBody } from "./read-limited-body";
import { isSameOriginPost } from "./same-origin";
import { MAX_UPLOAD_BYTES } from "./local-store";
import { galleryUploadError, readGalleryUpload } from "./gallery-upload-input";

const url = "https://example.test/api/admin/login";
function loginRequest(password: string, ip = "198.51.100.1", extra: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://example.test", "x-forwarded-for": ip, ...extra },
    body: JSON.stringify({ password }),
  });
}

async function sharedBackend(mode: string) {
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  delete process.env.ALLOW_FILE_STORE;
  delete process.env.VERCEL;
  delete process.env.ADMIN_TRUST_PROXY;
  delete process.env.ADMIN_RATE_LIMIT_SECRET;
  process.env.ADMIN_PASSWORD = "sample-password-only";
  process.env.ADMIN_SESSION_SECRET = "sample-session-secret-only-123456";
  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-service-key";
  if (mode === "--shared-trusted") process.env.ADMIN_TRUST_PROXY = "1";
  if (mode === "--shared-vercel") process.env.VERCEL = "1";
  if (mode === "--shared-no-secret") delete process.env.ADMIN_SESSION_SECRET;

  let calls = 0;
  let quotaBody: Record<string, unknown> | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls++;
    assert.match(String(input), /\/rpc\/consume_admin_login_quota$/);
    quotaBody = JSON.parse(String(init?.body));
    if (mode === "--shared-error") return new Response("synthetic private backend detail", { status: 503 });
    if (mode === "--shared-invalid") return Response.json({ unexpected: true });
    return Response.json(mode !== "--shared-deny");
  }) as typeof fetch;
  const originalError = console.error;
  const errors: string[] = [];
  console.error = (...args: unknown[]) => { errors.push(args.join(" ")); };
  try {
    const { POST } = await import("../app/api/admin/login/route");
    const response = await POST(loginRequest("sample-password-only", "198.51.100.9", {
      "x-vercel-forwarded-for": "2001:0db8:0000:0000:0000:0000:0000:0001",
    }));
    if (mode === "--shared-error" || mode === "--shared-invalid" || mode === "--shared-no-secret") {
      assert.equal(response.status, 503);
      assert.doesNotMatch(await response.text(), /synthetic private backend detail|synthetic-service-key/);
      assert.equal(calls, mode === "--shared-no-secret" ? 0 : 1);
      assert.deepEqual(errors, ["admin.login_quota_unavailable"]);
    } else if (mode === "--shared-deny") {
      assert.equal(response.status, 429);
      assert.equal(response.headers.get("retry-after"), "900");
      assert.equal(calls, 1);
    } else {
      assert.equal(response.status, 200);
      assert.equal(calls, 1);
      const cookie = response.headers.get("set-cookie") ?? "";
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /Secure/i);
      assert.match(cookie, /SameSite=lax/i);
    }
    if (calls) {
      const sent = JSON.stringify(quotaBody);
      assert.doesNotMatch(sent, /198\.51\.100\.9|2001:|sample-password-only|synthetic-service-key/);
      if (mode === "--shared-trusted" || mode === "--shared-vercel") {
        assert.match(String(quotaBody?.p_ip_hash), /^[0-9a-f]{64}$/);
      } else {
        assert.equal(quotaBody?.p_ip_hash, null, "untrusted headers must not identify a client");
      }
    }
  } finally {
    console.error = originalError;
  }
}

async function run() {
  if (process.argv[2]?.startsWith("--shared-")) return sharedBackend(process.argv[2]);

  for (const input of [undefined, "https://bad.example/admin", "//bad.example/admin", "/admin\\bad", "/admin/../outside", "/administrator", "/admin%0d%0a"])
    assert.equal(safeAdminDestination(input), "/admin/bookings");
  assert.equal(safeAdminDestination("/admin/events?notice=saved#your-events"), "/admin/events?notice=saved#your-events");

  const req = (headers: Record<string, string>) => new Request(url, { method: "POST", headers });
  assert.equal(isSameOriginPost(req({ origin: "https://example.test" })), true);
  assert.equal(isSameOriginPost(req({ referer: "https://example.test/admin/login" })), true);
  assert.equal(isSameOriginPost(req({ "sec-fetch-site": "same-origin" })), true);
  assert.equal(isSameOriginPost(req({})), false);
  assert.equal(isSameOriginPost(req({ origin: "null" })), false);
  assert.equal(isSameOriginPost(req({ origin: "https://other.test" })), false);
  assert.equal(isSameOriginPost(req({ origin: "https://example.test", "sec-fetch-site": "cross-site" })), false);
  assert.equal(isSameOriginPost(req({ origin: "https://example.test", "sec-fetch-site": "same-site" })), false);
  assert.equal(isSameOriginPost(new Request("http://internal:3000/api/admin/login", { method: "POST", headers: {
    origin: "https://preview.example.test", "x-forwarded-host": "preview.example.test", "sec-fetch-site": "same-origin",
  } })), true);

  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(3000)); controller.enqueue(new Uint8Array(1200)); },
    cancel() { cancelled = true; },
  });
  const streamed = new Request(url, { method: "POST", body: stream, duplex: "half", headers: { "content-length": "1" } } as RequestInit);
  const limited = await readLimitedBody(streamed, 4096);
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.status, 413);
  assert.equal(cancelled, true, "oversize streamed requests stop being read");

  const oversizedFile = new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], "large.jpg");
  let readCalled = false;
  oversizedFile.arrayBuffer = async () => { readCalled = true; return new ArrayBuffer(0); };
  await assert.rejects(() => readGalleryUpload(oversizedFile), /larger than 8 MB/);
  assert.equal(readCalled, false);
  assert.equal(galleryUploadError(new Error("Image is larger than 8 MB")), "Image is larger than 8 MB");
  const originalError = console.error;
  const logs: string[] = [];
  console.error = (...args: unknown[]) => { logs.push(args.join(" ")); };
  assert.equal(galleryUploadError(new Error("secret backend detail")), "Upload failed. Please try again.");
  assert.doesNotMatch(logs.join(" "), /secret backend detail/);
  console.error = originalError;

  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.VERCEL;
  process.env.ADMIN_TRUST_PROXY = "1";
  process.env.ADMIN_PASSWORD = "sample-password-only";
  process.env.ADMIN_SESSION_SECRET = "sample-session-secret-only-123456";
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const { POST } = await import("../app/api/admin/login/route");
    const logout = await import("../app/api/admin/logout/route");
    assert.equal("GET" in logout, false, "logout must not mutate state on GET");
    const cross = await POST(loginRequest("sample-password-only", "198.51.100.1", {
      origin: "https://other.test", "sec-fetch-site": "cross-site",
    }));
    assert.equal(cross.status, 403);
    assert.equal((await POST(req({ "content-type": "application/json", origin: "https://example.test" }))).status, 400);
    assert.equal((await POST(new Request(url, { method: "POST", headers: { origin: "https://example.test", "content-type": "text/plain" }, body: "x" }))).status, 415);
    assert.equal((await POST(new Request(url, { method: "POST", headers: { origin: "https://example.test", "content-type": "application/json" }, body: "x".repeat(4097) }))).status, 413);

    const success = await POST(loginRequest("sample-password-only"));
    assert.equal(success.status, 200);
    assert.match(success.headers.get("set-cookie") ?? "", /br_admin=.*HttpOnly/i);
    for (let i = 0; i < 7; i++) assert.equal((await POST(loginRequest("wrong"))).status, 401);
    const throttled = await POST(loginRequest("sample-password-only"));
    assert.equal(throttled.status, 429);
    assert.equal(throttled.headers.get("retry-after"), "900");
    assert.equal((await POST(loginRequest("sample-password-only", "198.51.100.2"))).status, 200);

    const form = new Request(url, { method: "POST", headers: {
      origin: "https://example.test", "content-type": "application/x-www-form-urlencoded",
    }, body: new URLSearchParams({ password: "sample-password-only", next: "/admin/events?notice=saved" }) });
    const formResponse = await POST(form);
    assert.equal(formResponse.status, 303);
    assert.equal(formResponse.headers.get("location"), "/admin/events?notice=saved");
    const formBad = new Request(url, { method: "POST", headers: {
      origin: "https://example.test", "content-type": "application/x-www-form-urlencoded",
    }, body: new URLSearchParams({ password: "wrong", next: "//bad.test" }) });
    const badResponse = await POST(formBad);
    assert.equal(badResponse.status, 303);
    assert.match(badResponse.headers.get("location") ?? "", /^\/admin\/login\?/);
    assert.match(badResponse.headers.get("location") ?? "", /next=%2Fadmin%2Fbookings/);

    const multipart = new FormData();
    multipart.set("password", "sample-password-only");
    multipart.set("next", "/admin/menu");
    const multipartResponse = await POST(new Request(url, { method: "POST", headers: { origin: "https://example.test" }, body: multipart }));
    assert.equal(multipartResponse.status, 303);
    assert.equal(multipartResponse.headers.get("location"), "/admin/menu");

    const maliciousHost = await POST(new Request(url, { method: "POST", headers: {
      "content-type": "application/x-www-form-urlencoded", origin: "https://spoof.invalid", "x-forwarded-host": "spoof.invalid",
    }, body: new URLSearchParams({ password: "sample-password-only", next: "/admin/events" }) }));
    assert.equal(maliciousHost.headers.get("location"), "/admin/events", "redirect is relative even with forged host headers");
    const crossLogout = await logout.POST(new Request("https://example.test/api/admin/logout", { method: "POST", headers: {
      origin: "https://other.test", "sec-fetch-site": "cross-site",
    } }));
    assert.equal(crossLogout.status, 403);
    const goodLogout = await logout.POST(new Request("https://example.test/api/admin/logout", { method: "POST", headers: {
      origin: "https://example.test",
    } }));
    assert.equal(goodLogout.status, 303);
    assert.equal(goodLogout.headers.get("location"), "/admin/login");
    assert.match(goodLogout.headers.get("set-cookie") ?? "", /Max-Age=0/i);

    now += 15 * 60_000 + 1;
    for (let i = 1; i <= 40; i++) {
      assert.equal((await POST(loginRequest("wrong", `203.0.113.${i}`))).status, 401);
    }
    assert.equal((await POST(loginRequest("sample-password-only", "203.0.113.41"))).status, 429);
    now += 15 * 60_000 + 1;
    assert.equal((await POST(loginRequest("wrong", "203.0.113.41"))).status, 401, "the rolling window expires");

    now += 15 * 60_000 + 1;
    for (let i = 0; i < 8; i++) {
      const ip = i % 2 ? "2001:db8::1" : "2001:0db8:0000:0000:0000:0000:0000:0001";
      assert.equal((await POST(loginRequest("wrong", ip))).status, 401);
    }
    assert.equal((await POST(loginRequest("wrong", "2001:db8::1"))).status, 429, "equivalent IPv6 forms share a quota");
    now += 15 * 60_000 + 1;
    delete process.env.ADMIN_TRUST_PROXY;
    for (let i = 0; i < 9; i++) {
      assert.equal((await POST(loginRequest("wrong", `203.0.113.${i + 1}`))).status, 401,
        "untrusted forwarded IPs are ignored rather than receiving per-IP buckets");
    }
  } finally {
    Date.now = realNow;
  }

  for (const mode of ["--shared-success", "--shared-trusted", "--shared-vercel", "--shared-deny", "--shared-error", "--shared-invalid", "--shared-no-secret"]) {
    const child = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", process.argv[1], mode], {
      env: process.env, encoding: "utf8", timeout: 30_000,
    });
    assert.equal(child.status, 0, `${mode}: ${child.stderr || child.stdout}`);
  }
  console.log("admin security: request bounds, CSRF, safe redirects, cookies, rolling limits and fail-closed backend OK");
}

run().catch((error) => { console.error(error); process.exit(1); });
