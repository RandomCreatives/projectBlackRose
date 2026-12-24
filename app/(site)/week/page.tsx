import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { specialNights, venue, week } from "@/content/site";
import { venueStatus, tonightRoom } from "@/lib/hours";
import { getWeekEvents } from "@/lib/week-events-store";
import { eventDateLabel, eventTimeLabel, legacyCards, nextOccurrence, repeatLabel } from "@/lib/week-events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "The Week",
  description: "Explore upcoming events and gatherings at Black Rose Lounge in Addis Ababa.",
  alternates: { canonical: "/week" },
};

export default async function WeekPage() {
  const now = new Date();
  const status = venueStatus(now);
  const room = tonightRoom(now);
  const data = await getWeekEvents();
  const visibleKeys = new Set(data.legacy.filter((setting) => setting.is_visible).map((setting) => setting.card_key));
  const regular = week.filter((card) => visibleKeys.has(`weekly:${card.key}`));
  const specials = specialNights.filter((card) => visibleKeys.has(`special:${card.key}`));
  const needsConfirmation = new Set(legacyCards.filter((card) => card.needsConfirmation).map((card) => card.key));
  const events = data.events
    .map((event) => ({ event, occurrence: nextOccurrence(event, now) }))
    .filter((entry) => entry.occurrence !== null)
    .sort((a, b) => (a.occurrence!.date + (a.event.start_time ?? "")).localeCompare(b.occurrence!.date + (b.event.start_time ?? "")) || a.event.title.localeCompare(b.event.title));

  return (
    <>
      <Header />
      <main id="main">
        <section className="sec page-top">
          <div className="wrap">
            <p className="eyebrow rv">The week &amp; events</p>
            <h1 className="page-title rv">
              Every night has its own <em>tempo</em>.
            </h1>
            <p className="lede rv" style={{ marginBottom: 28 }}>
              Find upcoming events, regular nights and special gatherings at Black Rose.
              Dates and times are in Addis Ababa.
            </p>

            <div className="tonight-bar rv">
              <div>
                <div className="k">{status.headline}</div>
                <div className="v"><span className="dot" aria-hidden="true" /><span>{status.window}</span></div>
              </div>
              <div><div className="k">Tonight&apos;s room</div><div className="v">{room}</div></div>
              <div><Link className="btn solid" href="/visit">Reserve tonight <span className="arw">→</span></Link></div>
            </div>

            {!data.available ? (
              <p className="lede rv">Event information is temporarily unavailable. Please <a href={`tel:${venue.phones[0].tel}`}>call us</a> for the latest details.</p>
            ) : events.length === 0 && regular.length === 0 && specials.length === 0 ? (
              <p className="lede rv">There are no events listed right now. Please check back or <a href={`tel:${venue.phones[0].tel}`}>call us</a> for details.</p>
            ) : null}

            {events.length ? (
              <div className="week-event-section">
                <p className="eyebrow rv">Dates for your diary</p>
                <h2 className="rv">Upcoming <em>events</em>.</h2>
                <div className="grid-week week-event-grid">
                  {events.map(({ event, occurrence }, i) => (
                    <article className="card rv" key={event.id} style={{ transitionDelay: `${Math.min(i, 6) * 0.08}s` }}>
                      <div className="k">{occurrence!.continuing ? "In progress · " : ""}{eventDateLabel(occurrence!.date)}</div>
                      <h3>{event.title}</h3>
                      {event.description ? <p className="week-event-description">{event.description}</p> : null}
                      <div className="price"><span>{eventTimeLabel(event) || "Time not listed"}</span><em>{repeatLabel(event)}</em></div>
                      {event.repeat_until ? <p className="week-event-until">Repeats until {eventDateLabel(event.repeat_until)}</p> : null}
                    </article>
                  ))}
                </div>
              </div>
            ) : null}

            {regular.length ? (
              <div className="week-event-section">
                <p className="eyebrow rv">Regular nights</p>
                <h2 className="rv">The room&apos;s <em>rhythm</em>.</h2>
                <div className="grid-week week-event-grid">
                  {regular.map((card, i) => (
                    <article className="card rv" key={card.key} style={{ transitionDelay: `${i * 0.08}s` }}>
                      <div className="k">{card.day}</div><h3>{card.title}</h3><p>{card.body}</p>
                      <div className="price"><span>{card.meta}</span><em>{card.badge}</em></div>
                      {needsConfirmation.has(`weekly:${card.key}`) ? <p className="week-event-until">Details need confirmation — please call ahead.</p> : null}
                    </article>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {specials.length ? (
          <section className="sec" style={{ paddingTop: 0 }}>
            <div className="wrap">
              <p className="eyebrow rv">Special nights &amp; gatherings</p>
              <h2 className="rv" style={{ maxWidth: "24ch" }}>Gather around <em>the room</em>.</h2>
              <div className="grid3">
                {specials.map((card, i) => (
                  <article className="card rv" key={card.key} style={{ transitionDelay: `${i * 0.09}s` }}>
                    <div className="k">{card.when}</div><h3>{card.title}</h3><p>{card.body}</p>
                    <div className="price"><span>{card.meta}</span><Link href={card.ctaHref} className="inline-link">{card.ctaLabel} →</Link></div>
                    {needsConfirmation.has(`special:${card.key}`) ? <p className="week-event-until">Details need confirmation — please call ahead.</p> : null}
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}
      </main>
      <Footer />
      <Link className="pill" href="/visit" id="pill">Reserve a table</Link>
    </>
  );
}
