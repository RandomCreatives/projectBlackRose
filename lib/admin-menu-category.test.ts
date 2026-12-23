import assert from "node:assert/strict";

/** Test category creation without touching a real Supabase project. */
async function run() {
  process.env.SUPABASE_URL = "https://example.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-key";
  const originalFetch = globalThis.fetch;
  let responseBody: unknown = [{ id: "new-category-id" }];
  let responseStatus = 201;
  const requests: Array<{ url: string; init?: RequestInit }> = [];

  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    return new Response(JSON.stringify(responseBody), {
      status: responseStatus,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const { createMenuCategory } = await import("./menu");
    const category = {
      name: "Test category",
      kicker: "",
      note: "",
      price_label: "",
      secondary_price_label: "",
      image_url: "",
      sort_order: 100,
      is_active: true,
    };

    assert.equal(await createMenuCategory(category), "new-category-id");
    assert.equal(requests[0].init?.method, "POST");
    assert.equal(new URL(requests[0].url).pathname, "/rest/v1/menu_categories");
    assert.equal(JSON.parse(String(requests[0].init?.body)).name, "Test category");

    // A missing representation must not cause a second create or a bogus redirect.
    responseBody = [];
    assert.equal(await createMenuCategory(category), null);
    assert.equal(requests.length, 2);

    responseBody = { message: "unavailable" };
    responseStatus = 503;
    await assert.rejects(createMenuCategory(category), /supabase 503/);
    assert.equal(requests.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log("Admin category creation response tests passed.");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
