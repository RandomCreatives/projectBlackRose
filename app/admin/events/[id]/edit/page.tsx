import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getWeekEvents } from "@/lib/week-events-store";
import EventForm from "../../EventForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit event", robots: { index: false, follow: false } };

export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  const data = await getWeekEvents(true);
  if (!data.available) {
    return (
      <div className="admin-wrap admin-events">
        <div className="admin-notice err" role="alert">Events cannot be loaded or saved right now. Please contact the site administrator.</div>
        <Link className="admin-btn" href="/admin/events">Back to Week / Events</Link>
      </div>
    );
  }
  const event = data.events.find((entry) => entry.id === id);
  if (!event) notFound();
  return (
    <div className="admin-wrap admin-events">
      <p className="event-back"><Link href="/admin/events#your-events">← Back to Week / Events</Link></p>
      <section className="admin-card event-section" aria-labelledby="edit-event-title">
        <h1 id="edit-event-title">Edit event</h1>
        <p className="event-section-intro">Changes apply to this event. Fields marked * are required.</p>
        <EventForm event={event} />
      </section>
    </div>
  );
}
