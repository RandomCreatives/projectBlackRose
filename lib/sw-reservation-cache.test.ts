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
  await older.put("/week", new Response("saved week"));
  await older.put("/visit?legacy=1", new Response("stale visit from older cache"));
  const preview = await caches.open("br-pages-v5");
  await preview.put("/visit?preview=1", new Response("previous consent form"));
  const current = await caches.open("br-pages-v6");
  await current.put("/gallery", new Response("newer gallery"));
  current.failFor.add(url("/week"));
  const staticCache = await caches.open("br-static-v4");
  await staticCache.put("/offline", new Response("offline contact and phone"));
  await staticCache.put("/img/room.jpg", new Response("saved image"));
  const oldStatic = await caches.open("br-static-v3");
  await oldStatic.put("/_next/static/old.js", new Response("old saved chunk"));
  staticCache.failFor.add(url("/_next/static/old.js"));

  type Listener = (event: { waitUntil?: (promise: Promise<unknown>) => void; request?: unknown; respondWith?: (promise: Promise<Response>) => void }) => void;
  const listeners: Record<string, Listener> = {};
  let claimed = false;
  const self = {
    location: { origin }, clients: { claim: async () => { claimed = true; } },
    addEventListener: (name: string, handler: Listener) => { listeners[name] = handler; },
    skipWaiting: async () => undefined,
  };
  const source = await readFile("public/sw.js", "utf8");
  runInNewContext(source, { self, caches, URL, Request, Response, fetch: async () => { throw new Error("offline"); } });
  let activation: Promise<unknown> | undefined;
  listeners.activate({ waitUntil: (promise) => { activation = promise; } });
  assert.ok(activation);
  await activation;
  assert.equal(claimed, true);
  assert.ok(!stores.has("br-pages-v4") && !stores.has("br-pages-v5"), "fully migrated caches should be removed");
  assert.ok(stores.has("br-pages-v3") && stores.has("br-static-v3"), "failed migrations must preserve their only saved copies");
  assert.equal(await (await current.match("/menu"))?.text(), "saved menu");
  assert.equal(await current.match("/week"), undefined);
  assert.equal(await (await current.match("/gallery"))?.text(), "newer gallery");
  assert.equal(await current.match("/visit"), undefined);
  assert.equal(await current.match("/visit?from=home"), undefined);
  assert.equal(await current.match("/visit?preview=1"), undefined);
  assert.equal(await (await staticCache.match("/img/room.jpg"))?.text(), "saved image");

  async function offlineFetch(path: string, mode = "navigate") {
    let response: Promise<Response> | undefined;
    listeners.fetch({
      request: { method: "GET", mode, url: `${origin}${path}` },
      respondWith: (promise) => { response = promise; },
    });
    assert.ok(response);
    return (await response).text();
  }
  assert.equal(await offlineFetch("/menu"), "saved menu");
  assert.equal(await offlineFetch("/week"), "saved week", "old cache is used if migration ran out of space");
  assert.equal(await offlineFetch("/_next/static/old.js", "cors"), "old saved chunk");
  assert.equal(await offlineFetch("/visit"), "offline contact and phone");
  assert.equal(await offlineFetch("/visit?legacy=1"), "offline contact and phone", "stale forms in retained caches are never served");
  assert.equal(await offlineFetch("/visit?preview=1"), "offline contact and phone", "a previous consent form is never served");
  console.log("service-worker upgrade preserves saved pages/assets, including on quota failure, without serving stale reservation forms: OK");
}

run().catch((error) => { console.error(error); process.exit(1); });
