import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

async function run() {
  const db = new PGlite();
  const migration = await readFile("supabase/migrations/0012_gallery_vip_title.sql", "utf8");
  try {
    await db.exec(`
      create table public.gallery_photos (
        id integer primary key, image_url text not null, title text not null,
        tag text not null, is_visible boolean not null
      );
      insert into public.gallery_photos values
        (1, '/img/gallery/banquette-corner.jpg', 'The corner banquette', 'Reserve', true),
        (2, '/another-photo.jpg', 'The corner banquette', 'Other', true),
        (3, '/img/gallery/banquette-corner.jpg', 'Staff-customized title', 'Private', false);
    `);
    await db.exec(migration);
    const read = async () => (await db.query<{
      id: number; title: string; tag: string; is_visible: boolean;
    }>("select id, title, tag, is_visible from public.gallery_photos order by id")).rows;
    const expected = [
      { id: 1, title: "VIP", tag: "Reserve", is_visible: true },
      { id: 2, title: "The corner banquette", tag: "Other", is_visible: true },
      { id: 3, title: "Staff-customized title", tag: "Private", is_visible: false },
    ];
    assert.deepEqual(await read(), expected, "only the original matching photo title changes");
    await db.exec(migration);
    assert.deepEqual(await read(), expected, "re-running preserves VIP and staff edits");

    await db.exec(`
      update public.gallery_photos set title = 'The corner banquette' where id = 1;
      insert into public.gallery_photos values
        (4, '/img/gallery/banquette-corner.jpg', 'The corner banquette', 'Duplicate', true);
    `);
    await assert.rejects(() => db.exec(migration), /more than one default VIP photo matched/i);
    const duplicates = (await read()).filter((row) => row.id === 1 || row.id === 4);
    assert.ok(duplicates.every((row) => row.title === "The corner banquette"), "a duplicate match rolls back the update");
    console.log("VIP gallery title migration: scoped, repeatable and duplicate-safe OK");
  } finally {
    await db.close();
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
