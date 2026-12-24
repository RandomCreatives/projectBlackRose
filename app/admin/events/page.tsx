import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { getWeekEvents } from "@/lib/week-events-store";
import {
  eventDateLabel,
  eventTimeLabel,
  legacyCards,
  nextOccurrence,
  repeatLabel,
  type WeekEvent,
} from "@/lib/week-events";
import EventForm from "./EventForm";
import { removeEvent, toggleEvent, toggleExistingCard } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Week / Events", robots: { index: false, follow: false } };

function EventRow({ event, now }: { event: WeekEvent; now: Date }) {
  const next = nextOccurrence(event, now);
  const time = eventTimeLabel(event);
  return (
    <article className="admin-event-row" id={`event-${event.id}`}>
      <div className="event-row-body">
        <div className="event-row-heading">
          <h3>{event.title}</h3>
          <span className={`event-status ${!next || !event.is_visible ? "is-off" : "is-on"}`}>
            {!next ? "Ended · hidden automatically" : event.is_visible ? "On · on website" : "Off · hidden"}
          </span>
        </div>
        <p className="event-row-schedule">
          {repeatLabel(event)} · {next ? (next.continuing ? "In progress: " : "Next: ") : "First date: "}
          {eventDateLabel(next?.date ?? event.start_date)}{time ? ` · ${time}` : ""}
        </p>
        {event.repeat_until ? <p className="event-row-schedule">Last date to repeat: {eventDateLabel(event.repeat_until)}</p> : null}
        {!next ? <p className="event-row-help">Switch is {event.is_visible ? "on" : "off"}; edit the date to schedule it again, or delete it.</p> : null}
        {event.description ? <p className="event-row-description">{event.description}</p> : null}
      </div>
      <div className="event-row-controls">
        <form action={toggleEvent}>
          <input type="hidden" name="id" value={event.id} />
          <input type="hidden" name="is_visible" value={event.is_visible ? "false" : "true"} />
          <button className="admin-btn" type="submit" aria-label={`${event.is_visible ? "Turn off" : "Turn on"} ${event.title}`}>
            Turn {event.is_visible ? "off" : "on"}
          </button>
        </form>
        <Link className="admin-btn" href={`/admin/events/${event.id}/edit`} aria-label={`Edit ${event.title}`}>Edit</Link>
        <details className="event-delete">
          <summary className="admin-btn danger" aria-label={`Delete ${event.title}`}>Delete</summary>
          <div className="event-delete-confirm">
            <p>Permanently delete “{event.title}”? This cannot be undone.</p>
            <form action={removeEvent}>
              <input type="hidden" name="id" value={event.id} />
              <button className="admin-btn danger" type="submit">Yes, delete event</button>
            </form>
          </div>
        </details>
      </div>
    </article>
  );
}

const notices: Record<string, string> = {
  added: "Event added. It appears on the website when its switch is on and its schedule has not ended.",
  saved: "Changes saved. An ended event stays hidden until its date is changed.",
  on: "Switch turned on. An ended event stays hidden until its date is changed.",
  off: "Switch turned off. The event or card is hidden from The Week page.",
  deleted: "Event permanently deleted.",
};

export default async function AdminEventsPage({ searchParams }: {
  searchParams: Promise<{ notice?: string; err?: string }>;
}) {
  await requireSession();
  const [data, params] = await Promise.all([getWeekEvents(true), searchParams]);
  const notice = typeof params.notice === "string" && Object.hasOwn(notices, params.notice) ? notices[params.notice] : null;
  const now = new Date();
  const active = data.events
    .map((event) => ({ event, next: nextOccurrence(event, now) }))
    .filter((entry) => entry.next !== null)
    .sort((a, b) => (a.next!.date + (a.event.start_time ?? "")).localeCompare(b.next!.date + (b.event.start_time ?? "")) || a.event.title.localeCompare(b.event.title));
  const finished = data.events
    .filter((event) => !nextOccurrence(event, now))
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
  const settingByKey = new Map(data.legacy.map((setting) => [setting.card_key, setting.is_visible]));

  return (
    <div className="admin-wrap admin-events">
      <div className="admin-row event-page-head">
        <div>
          <h1>Week / Events</h1>
          <p className="admin-muted">Add events for any date, including holidays. Choose whether each event repeats and whether guests can see it.</p>
        </div>
        <Link className="admin-btn" href="/week">View The Week page →</Link>
      </div>

      {notice ? <div className="admin-notice ok" role="status">{notice}</div> : null}
      {params.err ? <div className="admin-notice err" role="alert">The change could not be saved. Please try again or contact the site administrator.</div> : null}

      {!data.available ? (
        <div className="admin-notice err" role="alert">
          Events cannot be loaded or saved right now. Please contact the site administrator before making changes.
        </div>
      ) : (
        <>
          <section className="admin-card event-section" aria-labelledby="add-event-title">
            <h2 id="add-event-title">Add an event</h2>
            <p className="event-section-intro">Fields marked * are required. Dates and times are for Addis Ababa.</p>
            <EventForm />
          </section>

          <section className="admin-card event-section" id="your-events" aria-labelledby="your-events-title">
            <h2 id="your-events-title">Your events</h2>
            <p className="event-section-intro">Turn an event off to hide it without deleting it. Repeating events stay as one entry.</p>
            {active.length ? (
              <div className="event-list">{active.map(({ event }) => <EventRow key={event.id} event={event} now={now} />)}</div>
            ) : <p className="admin-empty event-empty">No upcoming or repeating events added yet.</p>}

            {finished.length ? (
              <details className="event-past">
                <summary>Past events ({finished.length}) — hidden from guests</summary>
                <p className="event-section-intro">Past events stay here until you delete them. Edit the date if you want to use one again.</p>
                <div className="event-list">{finished.map((event) => <EventRow key={event.id} event={event} now={now} />)}</div>
              </details>
            ) : null}
          </section>

          <section className="admin-card event-section" id="existing-cards" aria-labelledby="existing-cards-title">
            <h2 id="existing-cards-title">Existing website cards</h2>
            <p className="event-section-intro">These cards were already on The Week page. Some contain sample details that need checking. Turn off any that are not current. A topic can appear on more than one card, so check each switch. To change the wording, turn off the old card and add an event above.</p>
            {["Regular nights", "Special nights & gatherings"].map((section) => (
              <div className="event-legacy-group" key={section}>
                <h3>{section}</h3>
                <div className="event-list">
                  {legacyCards.filter((card) => card.section === section).map((card) => {
                    const visible = settingByKey.get(card.key) === true;
                    return (
                      <article className="admin-event-row" key={card.key}>
                        <div className="event-row-body">
                          <div className="event-row-heading">
                            <h4>{card.title}</h4>
                            <span className={`event-status ${visible ? "is-on" : "is-off"}`}>{visible ? "On · on website" : "Off · hidden"}</span>
                            {card.needsConfirmation ? <span className="event-status needs-check">Details need checking</span> : null}
                          </div>
                          <p className="event-row-schedule">{card.when}</p>
                          <p className="event-row-description">{card.body}</p>
                        </div>
                        <form action={toggleExistingCard} className="event-legacy-toggle">
                          <input type="hidden" name="key" value={card.key} />
                          <input type="hidden" name="is_visible" value={visible ? "false" : "true"} />
                          <button className="admin-btn" type="submit" aria-label={`${visible ? "Turn off" : "Turn on"} existing card ${card.title}`}>
                            Turn {visible ? "off" : "on"}
                          </button>
                        </form>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
