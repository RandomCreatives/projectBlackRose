import Link from "next/link";
import Header from "@/components/Header";
import Hero from "@/components/Hero";
import Footer from "@/components/Footer";
import { ChristmasSprig } from "@/components/ChristmasArt";
import QuoteSlider from "@/components/QuoteSlider";
import { homeStory, venue } from "@/content/site";
import { getGallery } from "@/lib/gallery";
import { venueStatus, tonightRoom } from "@/lib/hours";
import { isChristmasSeason } from "@/lib/seasonal";

export const dynamic = "force-dynamic"; // the gallery preview can change in admin

const TAGLINE_WORDS = [
  "A welcoming space",
  "A bohemian style",
  "Food & crafted cocktails",
  "Music from around the world",
  "Open seven days",
  "A place to belong",
];

export default async function Home() {
  const [{ photos }] = await Promise.all([getGallery()]);
  const now = new Date();
  const status = venueStatus(now);
  const room = tonightRoom(now);
  const christmas = isChristmasSeason(now);
  const previewPhotos = photos.slice(0, 3);

  return (
    <>
      <Header />
      <main id="main">
        <Hero initial={status} initialRoom={room} christmas={christmas} />

        <div className="marq" aria-hidden="true">
          <div className="track">
            {[0, 1].flatMap((k) => TAGLINE_WORDS.map((w) => <span key={`${w}-${k}`}>{w}</span>))}
          </div>
        </div>

        {/* ==================== THE ROOM ==================== */}
        <section className="sec" id="room">
          <div className="wrap two">
            <div>
              <p className="eyebrow rv">The room</p>
              <h2 className="rv">
                A room for <em>good company</em>.
              </h2>
              <p className="lede">
                {homeStory.history} Velvet textures, culturally inspired details and a bohemian style give the room
                its character.
              </p>
              <p className="rv">
                Find us in Suite 201. {venue.address.line2}. {venue.address.proximity}
              </p>
              <div className="mini rv">
                <div>
                  <div className="n">{venue.heritageStat}</div>
                  <div className="l">Years in Addis</div>
                </div>
                <div>
                  <div className="n">{venue.ratings.google.score}</div>
                  <div className="l">Google rating</div>
                </div>
                <div>
                  <div className="n">#1</div>
                  <div className="l">Bar in Addis, Wanderlog</div>
                </div>
              </div>
            </div>
            <figure className="frame room-logo rv" style={{ transitionDelay: ".12s" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/img/watermark.jpg"
                alt="Black Rose logo showing a woman holding a figure with a black rose"
                width={1600}
                height={1600}
                loading="lazy"
              />
              <figcaption className="cap">
                <span>Black Rose</span>
                <b>Our artwork</b>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* ==================== REAL ROOM PREVIEW ==================== */}
        {previewPhotos.length > 0 ? (
          <section className="sec" style={{ paddingTop: 0 }}>
            <div className="wrap">
              <div className="sec-head rv">
                <div>
                  <p className="eyebrow">Inside Suite 201</p>
                  <h2>
                    Velvet, colour &amp; <em>character</em>.
                  </h2>
                </div>
                <Link className="btn" href="/gallery">
                  Full gallery &amp; socials <span className="arw">→</span>
                </Link>
              </div>

              <div className="gal-preview">
                {previewPhotos.map((p, idx) => (
                  <Link
                    key={p.id}
                    href="/gallery"
                    className={`frame rv${idx === 0 ? " gal-lead" : ""}`}
                    style={{ transitionDelay: `${idx * 0.08}s` }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.image_url} alt={p.alt || p.title} loading="lazy" />
                    <span className="cap">
                      <span>{p.title}</span>
                      {p.tag ? <b>{p.tag}</b> : null}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* ==================== STORIES & REVIEWS ==================== */}
        <section className="band archive-band" aria-labelledby="stories-heading">
          <div className="wm" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/img/watermark.jpg" alt="" width={1600} height={1600} loading="lazy" />
          </div>
          <div className="wrap">
            <h2 id="stories-heading" className="sr-only">Stories and reviews</h2>
            {christmas ? <ChristmasSprig /> : null}
            <QuoteSlider />
          </div>
        </section>

        {/* ==================== EXPLORE BY TAB ==================== */}
        <section className="sec">
          <div className="wrap">
            <p className="eyebrow rv">Explore Black Rose</p>
            <h2 className="rv" style={{ maxWidth: "24ch" }}>
              Choose your evening from <em>the top</em>.
            </h2>
            <div className="grid3">
              <Link className="card card-link rv" href="/menu">
                <div className="k">Interactive flipbook</div>
                <h3>The Menu</h3>
                <p>
                  Explore cocktails, Ethiopian and imported wines, single malts and snacks, plus our Friday Happy Hour
                  chapter.
                </p>
                <div className="price">
                  <span>Open flipbook</span>
                  <em>→</em>
                </div>
              </Link>

              <Link className="card card-link rv" href="/week" style={{ transitionDelay: ".09s" }}>
                <div className="k">Nights &amp; events</div>
                <h3>The Week</h3>
                <p>
                  Explore upcoming events, regular nights and special gatherings at Black Rose.
                </p>
                <div className="price">
                  <span>See the schedule</span>
                  <em>→</em>
                </div>
              </Link>

              <Link className="card card-link rv" href="/visit" style={{ transitionDelay: ".18s" }}>
                <div className="k">Suite 201 · {venue.address.line2}</div>
                <h3>Find Us &amp; Reserve</h3>
                <p>
                  Hold a table for the evening, check tonight&apos;s hours, or reserve the terracotta corner banquette for
                  up to eight.
                </p>
                <div className="price">
                  <span>Hold a table</span>
                  <em>→</em>
                </div>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
      <Link className="pill" href="/visit" id="pill">
        Reserve a table
      </Link>
    </>
  );
}
