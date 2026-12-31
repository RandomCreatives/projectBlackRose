import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const origin = "https://blackrose.example";
const url = (value: string | { url: string }) => new URL(typeof value === "string" ? value : value.url, origin).href;

class FakeCache {
  entries = new Map<string, Response>();
  failFor = new Set<string>();
  async keys() { return [...this.entries.keys()].map((key) => new Request(key)); }
  async put(request: string | { url: string }, response: Response) {
    if (this.failFor.has(url(request))) throw new Error("simulated cache quota failure");
    this.entries.set(url(request), response.clone());
  }
  async match(request: string | { url: string }) { return this.entries.get(url(request))?.clone(); }
  async delete(request: string | { url: string }) { return this.entries.delete(url(request)); }
}

async function run() {
  const stores = new Map<string, FakeCache>();
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new FakeCache());
      return stores.get(name)!;
    },
    async keys() { return [...stores.keys()]; },
    async delete(name: string) { return stores.delete(name); },
  };
  const old = await caches.open("br-pages-v4");
  await old.put("/menu", new Response("saved menu"));
  await old.put("/visit", new Response("old unsafe booking form"));
  await old.put("/visit?from=home", new Response("another old booking form"));
  await old.put("/gallery", new Response("saved gallery"));
  const older = await caches.open("br-pages-v3");
  await older.put("/menu", new Response("older menu"));
  await older.put("/week", new Response("stale week"));
  await older.put("/week?from=home", new Response("stale week query"));
  await older.put("/", new Response("old homepage with fixed schedule"));
  await older.put("/archive", new Response("saved archive"));
  await older.put("/visit?legacy=1", new Response("stale visit from older cache"));
  await older.put("/visit///?legacy=slashes", new Response("stale visit under a slash variant"));
  const preview = await caches.open("br-pages-v5");
  await preview.put("/visit?preview=1", new Response("previous consent form"));
  const previous = await caches.open("br-pages-v6");
  await previous.put("/visit?from=v6", new Response("older booking form"));
  const prior = await caches.open("br-pages-v7");
  await prior.put("/gallery", new Response("newer gallery"));
  await prior.put("/visit?from=v7", new Response("unsafe pre-JavaScript booking form"));
  const current = await caches.open("br-pages-v8");
  current.failFor.add(url("/archive"));
  const staticCache = await caches.open("br-static-v5");
  // Installation refreshes this shell; activation must not overwrite it with v4.
  await staticCache.put("/offline", new Response("offline contact near Saro Maria Hotel"));
  const priorStatic = await caches.open("br-static-v4");
  await priorStatic.put("/offline", new Response("old offline contact"));
  await priorStatic.put("/img/room.jpg", new Response("saved image"));
  const oldStatic = await caches.open("br-static-v3");
  await oldStatic.put("/_next/static/old.js", new Response("old saved chunk"));
  staticCache.failFor.add(url("/_next/static/old.js"));

  type Listener = (event: { waitUntil?: (promise: Promise<unknown>) => void; request?: unknown; respondWith?: (promise: Promise<Response>) => void }) => void;
  const listeners: Record<string, Listener> = {};
  let claimed = false;
  let online = false;
  const self = {
    location: { origin }, clients: { claim: async () => { claimed = true; } },
    addEventListener: (name: string, handler: Listener) => { listeners[name] = handler; },
    skipWaiting: async () => undefined,
  };
  const source = await readFile("public/sw.js", "utf8");
  runInNewContext(source, {
    self, caches, URL, Request, Response,
    fetch: async () => {
      if (!online) throw new Error("offline");
      const response = new Response("fresh network page");
      Object.defineProperty(response, "type", { value: "basic" });
      return response;
    },
  });
  let activation: Promise<unknown> | undefined;
  listeners.activate({ waitUntil: (promise) => { activation = promise; } });
  assert.ok(activation);
  await activation;
  assert.equal(claimed, true);
  assert.ok(!stores.has("br-pages-v4") && !stores.has("br-pages-v5") && !stores.has("br-pages-v6") && !stores.has("br-pages-v7"), "fully migrated caches should be removed");
  assert.ok(stores.has("br-pages-v3") && stores.has("br-static-v3"), "failed migrations must preserve their other saved copies");
  assert.ok(!stores.has("br-static-v4"), "the previous static cache is removed after a successful migration");
  assert.equal(await (await staticCache.match("/offline"))?.text(), "offline contact near Saro Maria Hotel", "the refreshed shell wins over the old copy");
  assert.equal(await (await current.match("/menu"))?.text(), "saved menu");
  assert.equal(await current.match("/week"), undefined);
  assert.equal(await current.match("/"), undefined);
  assert.equal(await (await current.match("/gallery"))?.text(), "newer gallery");
  assert.equal(await current.match("/visit"), undefined);
  assert.equal(await current.match("/visit?from=home"), undefined);
  assert.equal(await current.match("/visit?preview=1"), undefined);
  assert.equal(await current.match("/visit///?legacy=slashes"), undefined);
  assert.equal(await current.match("/visit?from=v6"), undefined);
  assert.equal(await current.match("/visit?from=v7"), undefined, "old forms with an unsafe native submission are not migrated");
  assert.equal(await (await staticCache.match("/img/room.jpg"))?.text(), "saved image");

  async function navigate(path: string, mode = "navigate") {
    let response: Promise<Response> | undefined;
    listeners.fetch({
      request: { method: "GET", mode, url: `${origin}${path}` },
      respondWith: (promise) => { response = promise; },
    });
    assert.ok(response);
    return (await response).text();
  }
  assert.equal(await navigate("/menu"), "saved menu");
  assert.equal(await navigate("/archive"), "saved archive", "unrelated saved pages survive a quota failure");
  assert.equal(await navigate("/week"), "offline contact near Saro Maria Hotel");
  assert.equal(await navigate("/week?from=home"), "offline contact near Saro Maria Hotel");
  assert.equal(await navigate("/"), "offline contact near Saro Maria Hotel", "old homepage programme is not served");
  assert.equal(await navigate("/_next/static/old.js", "cors"), "old saved chunk");
  assert.equal(await navigate("/visit"), "offline contact near Saro Maria Hotel");
  assert.equal(await navigate("/visit?legacy=1"), "offline contact near Saro Maria Hotel");
  assert.equal(await navigate("/visit///?legacy=slashes"), "offline contact near Saro Maria Hotel", "slash variants cannot revive old forms");
  assert.equal(await navigate("/visit?preview=1"), "offline contact near Saro Maria Hotel");
  assert.equal(await navigate("/visit?from=v7"), "offline contact near Saro Maria Hotel", "old unsafe forms are not served after upgrade");

  await current.put("/week", new Response("stale current event page"));
  assert.equal(await navigate("/week"), "offline contact near Saro Maria Hotel", "even a current cached event page is never served offline");
  await current.delete("/week");
  online = true;
  assert.equal(await navigate("/week"), "fresh network page");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await current.match("/week"), undefined, "a fresh event page is not saved for offline use");
  assert.equal(await navigate("/"), "fresh network page");
  await new Promise((resolve) => setImmediate(resolve));
  online = false;
  assert.equal(await navigate("/"), "fresh network page", "the new neutral homepage can be saved");
  console.log("service-worker upgrade refreshes the offline contact, preserves other pages and never serves stale events or old booking forms: OK");
}

run().catch((error) => { console.error(error); process.exit(1); });
