import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const visibleId = "11111111-1111-4111-8111-111111111111";
const hiddenId = "22222222-2222-4222-8222-222222222222";
const category = (id: string, active: boolean, name: string) => ({
  id, name, kicker: "", note: "", price_label: "", secondary_price_label: "", image_url: "", sort_order: 1, is_active: active,
});
const item = (id: string, categoryId: string, visible: boolean, name: string) => ({
  id, category_id: categoryId, group_name: "", name, description: "", price_cents: 100,
  secondary_price_cents: null, happy_hour_price_cents: null, price_note: "", currency: "ETB", badge: "",
  is_signature: false, is_available: visible, sort_order: 1,
});

async function supabaseCase(mode: "visible" | "empty" | "failed") {
  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-service-key";
  let itemQueries = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (mode === "failed") return new Response("private backend detail", { status: 503 });
    if (url.pathname.endsWith("/menu_categories")) {
      assert.equal(url.searchParams.get("is_active"), "eq.true");
      return Response.json(mode === "empty" ? [] : [
        category(visibleId, true, "Public chapter"),
        { ...category(hiddenId, false, "Malformed chapter"), is_active: "false" },
      ]);
    }
    if (url.pathname.endsWith("/menu_items")) {
      itemQueries++;
      assert.equal(url.searchParams.get("is_available"), "eq.true");
      assert.equal(url.searchParams.get("category_id"), `in.(${visibleId})`,
        "the server must never fetch items from hidden chapters for a public page");
      return Response.json([
        item("visible", visibleId, true, "Public item"),
        { ...item("malformed", visibleId, false, "Malformed item"), is_available: "false" },
      ]);
    }
    if (["gallery_photos", "social_links", "social_posts"].some((table) => url.pathname.endsWith(`/${table}`))) {
      assert.equal(url.searchParams.get("is_visible"), "eq.true");
      return Response.json(mode === "visible" ? [{ is_visible: "false", label: "Malformed gallery record" }] : []);
    }
    throw new Error(`Unexpected test request: ${url.pathname}`);
  }) as typeof fetch;
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.join(" ")); };
  try {
    const { getMenu } = await import("./menu");
    const { getGallery } = await import("./gallery");
    const result = await getMenu();
    assert.equal(result.source, mode === "failed" ? "unavailable" : "supabase");
    assert.equal(result.categories.length, mode === "visible" ? 1 : 0);
    assert.equal(itemQueries, mode === "visible" ? 1 : 0);
    if (mode === "visible") {
      assert.deepEqual(result.categories[0].items.map((entry) => entry.name), ["Public item"]);
    }
    const gallery = await getGallery();
    assert.equal(gallery.source, mode === "failed" ? "unavailable" : "database");
    assert.deepEqual(gallery.photos, []);
    assert.deepEqual(gallery.socials, []);
    assert.deepEqual(gallery.posts, []);
    assert.doesNotMatch(errors.join(" "), /private backend detail|synthetic-service-key/);
  } finally {
    console.error = originalError;
  }
}

async function run() {
  if (process.argv[2] === "--supabase") return supabaseCase("visible");
  if (process.argv[2] === "--empty") return supabaseCase("empty");
  if (process.argv[2] === "--failed") return supabaseCase("failed");
  const dir = await mkdtemp(path.join(os.tmpdir(), "blackrose-visibility-test-"));
  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.LOCAL_DATA_DIR = dir;
    const local = await import("./local-store");
    const seed = local.defaultMenuSeed();
    seed.items[0].name = "SYNTHETIC-HIDDEN-ITEM";
    seed.items[0].is_available = false;
    const hiddenCategory = seed.categories[1];
    hiddenCategory.is_active = false;
    hiddenCategory.name = "SYNTHETIC-HIDDEN-CHAPTER";
    seed.items.find((entry) => entry.category_id === hiddenCategory.id)!.name = "SYNTHETIC-HIDDEN-CHAPTER-ITEM";
    await local.localReplaceMenu(seed);
    const gallery = await local.localReadGallery();
    await local.localUpdateGalleryPhoto(gallery.photos[0].id, { title: "SYNTHETIC-HIDDEN-PHOTO", is_visible: false });
    await local.localUpdateSocialLink(gallery.socials[0].id, { label: "SYNTHETIC-HIDDEN-SOCIAL", is_visible: false });
    await local.localUpdateSocialPost(gallery.posts[0].id, { caption: "SYNTHETIC-HIDDEN-POST", is_visible: false });
    const { getMenu, getMenuAdmin } = await import("./menu");
    const { getGallery, getGalleryForAdmin } = await import("./gallery");
    const publicJson = JSON.stringify({ menu: await getMenu(), gallery: await getGallery() });
    assert.doesNotMatch(publicJson, /SYNTHETIC-HIDDEN-/);
    const adminJson = JSON.stringify({ menu: await getMenuAdmin(), gallery: await getGalleryForAdmin() });
    for (const marker of ["SYNTHETIC-HIDDEN-ITEM", "SYNTHETIC-HIDDEN-CHAPTER", "SYNTHETIC-HIDDEN-CHAPTER-ITEM",
      "SYNTHETIC-HIDDEN-PHOTO", "SYNTHETIC-HIDDEN-SOCIAL", "SYNTHETIC-HIDDEN-POST"]) assert.ok(adminJson.includes(marker));
    await local.localReplaceMenu({ ...seed, categories: seed.categories.map((entry) => ({ ...entry, is_active: false })) });
    const hiddenMenu = await getMenu();
    assert.equal(hiddenMenu.source, "local");
    assert.deepEqual(hiddenMenu.categories, [], "all-hidden is not replaced by the old public seed");

    // Non-boolean or missing flags in a partially damaged file must not
    // silently promote an entry to public visibility.
    const invalidMenu = {
      categories: [
        { ...seed.categories[0], is_active: true },
        { ...seed.categories[1], name: "SYNTHETIC-INVALID-CHAPTER", is_active: "false" },
      ],
      items: [
        { ...seed.items[0], category_id: seed.categories[0].id, is_available: "false" },
        { ...seed.items[1], category_id: seed.categories[0].id, is_available: null },
      ],
    };
    await writeFile(path.join(dir, "menu.json"), JSON.stringify(invalidMenu));
    await writeFile(path.join(dir, "gallery.json"), JSON.stringify({
      photos: [{ ...gallery.photos[0], is_visible: "false" }],
      socials: [{ ...gallery.socials[0], is_visible: null }],
      posts: [{ ...gallery.posts[0], is_visible: undefined }],
    }));
    const strictMenu = await getMenu();
    assert.equal(strictMenu.categories.length, 1);
    assert.deepEqual(strictMenu.categories[0].items, []);
    const strictGallery = await getGallery();
    assert.deepEqual([strictGallery.photos, strictGallery.socials, strictGallery.posts], [[], [], []]);

    // Damaged local files must neither republish old content nor be overwritten.
    const damaged = '{"incomplete":true}';
    await writeFile(path.join(dir, "menu.json"), damaged);
    await writeFile(path.join(dir, "gallery.json"), damaged);
    const originalError = console.error;
    console.error = () => {};
    try {
      assert.equal((await getMenu()).source, "unavailable");
      assert.equal((await getGallery()).source, "unavailable");
      await assert.rejects(() => getMenuAdmin(), /invalid menu/i);
      await assert.rejects(() => getGalleryForAdmin(), /invalid gallery/i);
    } finally {
      console.error = originalError;
    }
    assert.equal(await readFile(path.join(dir, "menu.json"), "utf8"), damaged);
    assert.equal(await readFile(path.join(dir, "gallery.json"), "utf8"), damaged);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  for (const mode of ["--supabase", "--empty", "--failed"]) {
    const child = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", process.argv[1], mode], {
      env: process.env, encoding: "utf8", timeout: 30_000,
    });
    assert.equal(child.status, 0, `${mode}: ${child.stderr || child.stdout}`);
  }
  console.log("public menu and gallery visibility, hidden categories and server-side query minimization: OK");
}

run().catch((error) => { console.error(error); process.exit(1); });
