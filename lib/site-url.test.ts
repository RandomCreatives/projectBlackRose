import assert from "node:assert/strict";
import { getSiteUrl } from "./site-url";

const preferred = "https://blackroselounge.et";
const keys = ["NEXT_PUBLIC_SITE_URL", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"] as const;
type SiteEnvironment = Partial<Record<(typeof keys)[number], string>>;
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]])) as Record<(typeof keys)[number], string | undefined>;

function setSiteEnvironment(values: SiteEnvironment) {
  for (const key of keys) {
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
}

async function run() {
  try {
    // The production fallback should be the chosen site even without hosting variables.
    setSiteEnvironment({});
    assert.equal(getSiteUrl(), preferred);

    // Check the actual route data with the default, not just a duplicated URL constant.
    const { default: robots } = await import("../app/robots");
    const { default: sitemap } = await import("../app/sitemap");
    assert.deepEqual(robots(), {
      rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/admin/"] }],
      sitemap: `${preferred}/sitemap.xml`,
      host: preferred,
    });
    assert.deepEqual(sitemap().map((entry) => entry.url), [
      preferred, `${preferred}/menu`, `${preferred}/week`, `${preferred}/gallery`, `${preferred}/visit`,
    ]);

    setSiteEnvironment({
      NEXT_PUBLIC_SITE_URL: "  https://blackroselounge.et/some-path/  ",
      VERCEL_PROJECT_PRODUCTION_URL: "other.example.test",
      VERCEL_URL: "preview.example.test",
    });
    assert.equal(getSiteUrl(), preferred, "the explicit site URL wins, and paths are stripped");

    setSiteEnvironment({ NEXT_PUBLIC_SITE_URL: "http://localhost:3000", VERCEL_PROJECT_PRODUCTION_URL: "other.example.test" });
    assert.equal(getSiteUrl(), "http://localhost:3000", "local development can override the production origin");

    setSiteEnvironment({ NEXT_PUBLIC_SITE_URL: "https://", VERCEL_PROJECT_PRODUCTION_URL: "production.example.test/path" });
    assert.equal(getSiteUrl(), "https://production.example.test", "an invalid explicit URL falls through to the production host");

    setSiteEnvironment({ VERCEL_PROJECT_PRODUCTION_URL: "   ", VERCEL_URL: "preview.example.test" });
    assert.equal(getSiteUrl(), "https://preview.example.test", "Vercel previews remain supported");

    setSiteEnvironment({ NEXT_PUBLIC_SITE_URL: "https://", VERCEL_PROJECT_PRODUCTION_URL: "https://", VERCEL_URL: "https://" });
    assert.equal(getSiteUrl(), preferred, "invalid candidates fall back to the preferred site");
    console.log("Site origin, robots and sitemap defaults and overrides: OK");
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

run().catch((error) => { console.error(error); process.exit(1); });
