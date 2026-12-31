import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import gallerySeed from "../content/gallery-seed.json";
import { localReadGallery, localReadPublicGallery, localUpdateGalleryPhoto } from "./local-store";

async function run() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "blackrose-gallery-copy-"));
  const originalDirectory = process.env.LOCAL_DATA_DIR;
  process.env.LOCAL_DATA_DIR = directory;
  try {
    // A previously saved local gallery is not reseeded or silently overwritten.
    const saved = structuredClone(gallerySeed);
    const photo = saved.photos.find((entry) => entry.image_url === "/img/gallery/banquette-corner.jpg");
    assert.ok(photo);
    photo.title = "The corner banquette";
    saved.photos[0].title = "Staff-curated caption";
    await writeFile(path.join(directory, "gallery.json"), JSON.stringify(saved));

    const before = await localReadGallery();
    assert.equal(before.photos.find((entry) => entry.id === photo.id)?.title, "The corner banquette");
    assert.equal(before.photos[0].title, "Staff-curated caption");

    // Staff can make the requested one-photo change without resetting other data.
    await localUpdateGalleryPhoto(photo.id, { title: "VIP" });
    const after = await localReadGallery();
    const beforePhoto = before.photos.find((entry) => entry.id === photo.id);
    assert.deepEqual(after.photos.find((entry) => entry.id === photo.id), { ...beforePhoto, title: "VIP" });
    assert.deepEqual(after.photos.filter((entry) => entry.id !== photo.id), before.photos.filter((entry) => entry.id !== photo.id));
    assert.deepEqual(after.socials, before.socials);
    assert.deepEqual(after.posts, before.posts);
    assert.equal((await localReadPublicGallery()).photos.find((entry) => entry.id === photo.id)?.title, "VIP");
    console.log("Existing local gallery: saved edits preserved and targeted VIP update works OK");
  } finally {
    if (originalDirectory === undefined) delete process.env.LOCAL_DATA_DIR;
    else process.env.LOCAL_DATA_DIR = originalDirectory;
    await rm(directory, { recursive: true, force: true });
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
