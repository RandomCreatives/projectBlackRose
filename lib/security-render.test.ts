import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { defaultLegacyCardSettings } from "./week-events";

async function unusedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "0.0.0.0", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Unable to allocate a test port");
  const port = address.port;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

function waitForReady(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    let output = "";
    let done = false;
    const timer = setTimeout(() => finish(new Error(`Test site did not start: ${output.slice(-4000)}`)), 90_000);
    function finish(error?: Error) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    }
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (/Ready in/i.test(output)) finish();
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("error", (error) => finish(error));
    child.once("exit", (code) => finish(new Error(`Test site exited ${code}: ${output.slice(-4000)}`)));
  });
}

async function stop(child: ChildProcess | undefined) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 5000);
    child.once("exit", () => { clearTimeout(timer); resolve(); });
    child.kill("SIGTERM");
  });
}

async function run() {
  const root = process.cwd();
  const temp = await mkdtemp(path.join(os.tmpdir(), "blackrose-security-render-"));
  const site = path.join(temp, "site");
  const data = path.join(temp, "data");
  let child: ChildProcess | undefined;
  let backend: http.Server | undefined;
  try {
    await mkdir(site);
    await mkdir(data);
    for (const directory of ["app", "components", "content", "lib", "public"]) {
      await cp(path.join(root, directory), path.join(site, directory), { recursive: true });
    }
    for (const file of ["package.json", "tsconfig.json", "next.config.ts"]) {
      await cp(path.join(root, file), path.join(site, file));
    }
    await symlink(path.join(root, "node_modules"), path.join(site, "node_modules"), "dir");

    process.env.LOCAL_DATA_DIR = data;
    const local = await import("./local-store");
    const seed = local.defaultMenuSeed();
    seed.items[0].name = "TEST-HIDDEN-MENU-ITEM";
    seed.items[0].is_available = false;
    const hiddenChapter = seed.categories[1];
    hiddenChapter.name = "TEST-HIDDEN-MENU-CHAPTER";
    hiddenChapter.is_active = false;
    seed.items.find((item) => item.category_id === hiddenChapter.id)!.name = "TEST-HIDDEN-CHAPTER-ITEM";
    await local.localReplaceMenu(seed);
    const gallery = await local.localReadGallery();
    const hiddenSocialUrl = gallery.socials[0].url;
    const visibleSocialUrl = "https://visible.example.test/</script><script>synthetic()</script>";
    await local.localUpdateGalleryPhoto(gallery.photos[0].id, { title: "TEST-HIDDEN-GALLERY-PHOTO", is_visible: false });
    await local.localUpdateSocialLink(gallery.socials[0].id, { label: "TEST-HIDDEN-SOCIAL-LINK", is_visible: false });
    await local.localUpdateSocialLink(gallery.socials[1].id, { url: visibleSocialUrl, is_visible: true });
    await local.localUpdateSocialPost(gallery.posts[0].id, { caption: "TEST-HIDDEN-SOCIAL-POST", is_visible: false });
    // Posts are independently managed and can intentionally link to a profile.
    for (const post of gallery.posts.filter((post) => post.post_url === hiddenSocialUrl)) {
      await local.localUpdateSocialPost(post.id, { post_url: "https://post.example.test/visible" });
    }
    await writeFile(path.join(data, "week-events.json"), JSON.stringify({
      events: [{
        id: "12345678-1234-4234-8234-123456789abc", title: "TEST-HIDDEN-WEEK-EVENT", description: "",
        start_date: "2099-01-01", start_time: null, end_time: null, repeat_rule: "once", repeat_until: null,
        is_visible: false, created_at: "2026-01-01T00:00:00.000Z",
      }],
      legacy: defaultLegacyCardSettings(),
    }));

    const port = await unusedPort();
    const base = `http://127.0.0.1:${port}`;
    const preferredSite = "https://blackroselounge.et";
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "development", LOCAL_DATA_DIR: data,
      ADMIN_PASSWORD: "sample-password-only", ADMIN_SESSION_SECRET: "sample-session-secret-only-123456",
      NEXT_TELEMETRY_DISABLED: "1" };
    // The first server tests the actual default, independent of the developer's host environment.
    for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "VERCEL", "ALLOW_FILE_STORE", "ADMIN_TRUST_PROXY",
      "NEXT_PUBLIC_SITE_URL", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"]) delete env[key];
    child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "0.0.0.0", "--port", String(port)], {
      cwd: site, env, stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForReady(child);

    for (const page of ["/", "/menu", "/gallery", "/week", "/visit"]) {
      const response = await fetch(`${base}${page}`);
      assert.equal(response.status, 200, page);
      const html = await response.text();
      const canonicalTags = [...html.matchAll(/<link\b(?=[^>]*\brel="canonical")[^>]*>/gi)];
      assert.equal(canonicalTags.length, 1, `${page} should have exactly one canonical URL`);
      assert.equal(canonicalTags[0][0].match(/\bhref="([^"]+)"/i)?.[1], page === "/" ? preferredSite : `${preferredSite}${page}`,
        `${page} should identify its own preferred .et URL`);
      assert.match(html, /<meta\b(?=[^>]*\bname="robots")(?=[^>]*\bcontent="index,\s*follow")[^>]*>/i,
        `${page} should allow indexing`);
      assert.match(html, /<meta\b(?=[^>]*\bproperty="og:image")(?=[^>]*\bcontent="https:\/\/blackroselounge\.et\/img\/og-preview\.jpg")[^>]*>/i,
        `${page} should use the preferred origin for its share image`);
      assert.doesNotMatch(html, /Djibouti/i, `${page} should use the updated landmark, including in metadata`);
      assert.match(html, /Near Saro Maria Hotel/i, `${page} should include the updated landmark`);
      if (page === "/") {
        const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
          .replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
        assert.equal(heading, "Black Rose is a welcoming space where old connections are rekindled and new memories made.");
        const room = html.match(/<section\b[^>]*\bid="room"[^>]*>([\s\S]*?)<\/section>/i)?.[1] ?? "";
        assert.match(room, /bohemian style/i);
        assert.doesNotMatch(html, /bohemian spirit/i);
        assert.match(room, /<figure\b[^>]*class="[^"]*\broom-logo\b[^"]*"[\s\S]*?<img\b[^>]*src="\/img\/watermark\.jpg"/i,
          "The Room should show the complete logo artwork");
        const menuCard = html.match(/<a\b(?=[^>]*class="card card-link rv")(?=[^>]*href="\/menu")[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? "";
        assert.match(menuCard, /Ethiopian and imported wines/);
        assert.match(menuCard, /single malts and snacks/);
        assert.doesNotMatch(menuCard, /sparkling|kitchen plates/i);
      }
      if (page === "/gallery") {
        assert.match(html, /aria-label="View photograph: VIP"/);
        assert.doesNotMatch(html, /aria-label="View photograph: The corner banquette"/);
      }
      assert.doesNotMatch(html, /TEST-HIDDEN-(MENU-ITEM|MENU-CHAPTER|CHAPTER-ITEM|GALLERY-PHOTO|SOCIAL-LINK|SOCIAL-POST|WEEK-EVENT)/,
        `${page} must not include hidden sample data, even in development RSC diagnostics`);
      assert.ok(!html.includes(hiddenSocialUrl), `${page} must not republish a hidden profile in JSON-LD or elsewhere`);
      const structuredData = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
        .map((match) => JSON.parse(match[1]));
      const socialNode = structuredData.find((value) => Array.isArray(value.sameAs));
      assert.deepEqual(socialNode?.sameAs, [visibleSocialUrl], "JSON-LD includes only current visible profiles and escapes script delimiters");
      assert.equal(socialNode?.["@id"], `${preferredSite}/#venue`);
      const venueNode = structuredData.find((value) => value["@type"] === "BarOrPub" && typeof value.url === "string");
      assert.equal(venueNode?.url, preferredSite, "venue structured data points to the preferred site");
      assert.equal(venueNode?.["@id"], `${preferredSite}/#venue`);
      assert.ok(venueNode?.image.every((url: string) => url.startsWith(`${preferredSite}/`)), "venue images use the preferred site");
      assert.doesNotMatch(html, /<script>synthetic\(\)<\/script>/, "stored URLs must not terminate JSON-LD scripts");
      assert.match(response.headers.get("content-security-policy") ?? "", /object-src 'none'/);
      if (page === "/visit") {
        const form = html.match(/<form\b[^>]*\bid="form"[^>]*>/i)?.[0] ?? "";
        const button = html.match(/<button\b[^>]*\bid="submit"[^>]*>/i)?.[0] ?? "";
        assert.match(form, /\bmethod="post"/i, "a native fallback must never put guest details in a URL");
        assert.match(form, /\baction="\/api\/reservations"/i);
        assert.match(button, /\bdisabled(?:=|\s|>)/i, "submission stays disabled until the JS handler is ready");
        assert.match(html, /Online requests need JavaScript/);
      }
    }
    const robotsResponse = await fetch(`${base}/robots.txt`);
    assert.equal(robotsResponse.status, 200);
    const robots = await robotsResponse.text();
    assert.match(robots, /User-Agent:\s*\*/i);
    assert.match(robots, /Allow:\s*\//i);
    assert.match(robots, /Disallow:\s*\/api\//i);
    assert.match(robots, /Disallow:\s*\/admin(?:\s|\/)/i);
    assert.ok(robots.includes(`Sitemap: ${preferredSite}/sitemap.xml`));
    const sitemapResponse = await fetch(`${base}/sitemap.xml`);
    assert.equal(sitemapResponse.status, 200);
    const sitemap = await sitemapResponse.text();
    assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]), [
      preferredSite, `${preferredSite}/menu`, `${preferredSite}/week`, `${preferredSite}/gallery`, `${preferredSite}/visit`,
    ], "the sitemap contains only the public .et pages");
    for (const page of ["/offline", "/manifest.webmanifest"]) {
      const response = await fetch(`${base}${page}`);
      assert.equal(response.status, 200, page);
      const body = await response.text();
      assert.match(body, /Near Saro Maria Hotel/i);
      assert.doesNotMatch(body, /Djibouti/i);
    }
    await local.localUpdateSocialLink(gallery.socials[1].id, { is_visible: false });
    const allHiddenHtml = await (await fetch(`${base}/`)).text();
    assert.doesNotMatch(allHiddenHtml, /"sameAs"\s*:/, "all-hidden profiles must not fall back to static JSON-LD");
    assert.ok(!allHiddenHtml.includes(hiddenSocialUrl));
    const nativePost = await fetch(`${base}/api/reservations`, { method: "POST", body: new URLSearchParams({
      name: "Synthetic Guest", phone: "0911234567", notes: "Synthetic note",
    }) });
    assert.equal(nativePost.status, 415, "a forced no-JS POST is rejected, not saved or redirected with guest data");
    assert.match(nativePost.headers.get("cache-control") ?? "", /no-store/, "reservation responses must not be stored");
    assert.equal((await local.localListReservations()).length, 0);
    const loginPage = await fetch(`${base}/admin/login`);
    assert.equal(loginPage.status, 200);
    assert.match(loginPage.headers.get("cache-control") ?? "", /no-store/);
    assert.equal(loginPage.headers.get("referrer-policy"), "same-origin", "same-origin browser forms need a usable Origin");
    assert.match(loginPage.headers.get("x-robots-tag") ?? "", /noindex/);
    const protectedPage = await fetch(`${base}/admin/bookings`, { redirect: "manual" });
    assert.equal(protectedPage.status, 307);
    assert.match(protectedPage.headers.get("location") ?? "", /^\/admin\/login/);
    const crossOrigin = await fetch(`${base}/api/admin/login`, { method: "POST", redirect: "manual", headers: {
      "content-type": "application/json", origin: "https://other.invalid", "sec-fetch-site": "cross-site",
    }, body: JSON.stringify({ password: "sample-password-only" }) });
    assert.equal(crossOrigin.status, 403);
    const login = await fetch(`${base}/api/admin/login`, { method: "POST", headers: {
      "content-type": "application/json", origin: base, "sec-fetch-site": "same-origin",
    }, body: JSON.stringify({ password: "sample-password-only" }) });
    assert.equal(login.status, 200);
    assert.match(login.headers.get("cache-control") ?? "", /no-store/);
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
    assert.match(cookie, /^br_admin=/);
    const events = await fetch(`${base}/admin/events`, { headers: { cookie } });
    assert.equal(events.status, 200);
    assert.match(events.headers.get("cache-control") ?? "", /no-store/);
    assert.equal((await fetch(`${base}/api/admin/logout`, { redirect: "manual" })).status, 405);
    const logout = await fetch(`${base}/api/admin/logout`, { method: "POST", redirect: "manual", headers: {
      cookie, origin: base, "sec-fetch-site": "same-origin",
    } });
    assert.equal(logout.status, 303);
    assert.equal(logout.headers.get("location"), "/admin/login");
    assert.match(logout.headers.get("set-cookie") ?? "", /Max-Age=0/i);

    // Exercise the real Next fetch path with a failing synthetic Supabase
    // endpoint; neither its error body nor the synthetic service key belongs
    // in development RSC diagnostics, responses, or server error logs.
    await stop(child);
    child = undefined;
    const serviceKey = "SYNTHETIC_SERVICE_KEY_MUST_NOT_APPEAR";
    const backendDetail = "SYNTHETIC_BACKEND_DETAIL_MUST_NOT_APPEAR";
    let requests = 0;
    let badAuthorization = false;
    let backendFails = true;
    backend = http.createServer((req, res) => {
      requests++;
      if (req.headers.apikey !== serviceKey || req.headers.authorization !== `Bearer ${serviceKey}`) badAuthorization = true;
      res.writeHead(backendFails ? 503 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify(backendFails ? { message: backendDetail, details: serviceKey } : []));
    });
    await new Promise<void>((resolve, reject) => backend!.once("error", reject).listen(0, "127.0.0.1", resolve));
    const address = backend.address();
    if (!address || typeof address === "string") throw new Error("Unable to allocate synthetic backend port");
    const failedPort = await unusedPort();
    const failedBase = `http://127.0.0.1:${failedPort}`;
    env.SUPABASE_URL = `http://127.0.0.1:${address.port}`;
    env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
    env.NEXT_PUBLIC_SITE_URL = failedBase;
    child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "0.0.0.0", "--port", String(failedPort)], {
      cwd: site, env, stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr?.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    await waitForReady(child);
    for (const page of ["/", "/menu", "/gallery", "/week"]) {
      const res = await fetch(`${failedBase}${page}`);
      assert.equal(res.status, 200, page);
      const html = await res.text();
      const canonical = html.match(/<link\b(?=[^>]*\brel="canonical")[^>]*\bhref="([^"]+)"[^>]*>/i)?.[1];
      assert.equal(canonical, page === "/" ? failedBase : `${failedBase}${page}`,
        "an explicit build environment origin overrides the default");
      assert.ok(!html.includes(serviceKey) && !html.includes(backendDetail), `${page} leaked synthetic backend data`);
      assert.doesNotMatch(html, /"sameAs"\s*:/, "a failed gallery read must not republish static socials");
    }
    const failedLogin = await fetch(`${failedBase}/api/admin/login`, { method: "POST", headers: {
      "content-type": "application/json", origin: failedBase, "sec-fetch-site": "same-origin",
    }, body: JSON.stringify({ password: "sample-password-only" }) });
    assert.equal(failedLogin.status, 503, "sign-in fails closed when its shared quota is unavailable");
    const failedBody = await failedLogin.text();
    assert.ok(!failedBody.includes(serviceKey) && !failedBody.includes(backendDetail));
    backendFails = false;
    for (const page of ["/", "/menu", "/gallery", "/week"]) {
      const res = await fetch(`${failedBase}${page}`);
      assert.equal(res.status, 200);
      assert.ok(!(await res.text()).includes(serviceKey), `${page} leaked the synthetic service key on a successful backend read`);
    }
    assert.ok(requests > 0 && !badAuthorization, "the synthetic service backend was exercised");
    await stop(child);
    child = undefined;
    assert.ok(!output.includes(serviceKey) && !output.includes(backendDetail), "backend details must not reach server logs");
    console.log("isolated Next render: visibility, safe structured data, private headers and failure logging OK");
  } finally {
    await stop(child);
    if (backend) await new Promise<void>((resolve) => backend!.close(() => resolve()));
    await rm(temp, { recursive: true, force: true });
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
