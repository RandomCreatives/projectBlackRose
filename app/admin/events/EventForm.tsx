"use client";

import { useActionState, useEffect, useId, useState } from "react";
import Link from "next/link";
import { formValuesFromEvent, type EventFormState, type EventFormValues, type WeekEvent } from "@/lib/week-events";
import { addEvent, saveEvent } from "./actions";

export default function EventForm({ event }: { event?: WeekEvent }) {
  const permalink = event ? `/admin/events/${event.id}/edit` : "/admin/events";
  const [result, formAction, pending] = useActionState<EventFormState, FormData>(
    event ? saveEvent : addEvent,
    {},
    permalink,
  );
  const [values, setValues] = useState<EventFormValues>(() => result.values ?? formValuesFromEvent(event));
  const [enhanced, setEnhanced] = useState(false);
  const id = useId();
  useEffect(() => setEnhanced(true), []);

  const set = (field: keyof EventFormValues, value: string) => setValues((current) => ({ ...current, [field]: value }));

  return (
    <form action={formAction} className="admin-form event-form">
      {event ? <input type="hidden" name="id" value={event.id} /> : null}
      {result.error ? <div className="admin-notice err" role="alert">{result.error}</div> : null}

      <label className="admin-field">
        <span>Event name *</span>
        <input name="title" value={values.title} onChange={(e) => set("title", e.target.value)} required maxLength={120} placeholder="For example, Holiday dinner" />
      </label>

      <div className="admin-grid2">
        <label className="admin-field">
          <span id={`${id}-date-label`}>Date / first date *</span>
          <input name="start_date" type="date" min="0001-01-01" max="9999-12-31" value={values.start_date} onChange={(e) => set("start_date", e.target.value)} required aria-labelledby={`${id}-date-label`} aria-describedby={`${id}-date-hint`} />
          <small id={`${id}-date-hint`} className="event-field-hint">Use the Gregorian calendar. For repeats, choose the first date.</small>
        </label>
        <label className="admin-field">
          <span>Does it repeat?</span>
          <select name="repeat_rule" value={values.repeat_rule} onChange={(e) => set("repeat_rule", e.target.value)}>
            <option value="once">No — one date only</option>
            <option value="weekly">Yes — every week on the same day</option>
            <option value="monthly">Yes — every month on the same date</option>
          </select>
        </label>
      </div>

      {values.repeat_rule !== "once" || !enhanced ? (
        <div className="admin-grid2 event-repeat-fields">
          <label className="admin-field">
            <span id={`${id}-repeat-label`}>Last date to repeat (optional)</span>
            <input name="repeat_until" type="date" min="0001-01-01" max="9999-12-31" value={values.repeat_until} onChange={(e) => set("repeat_until", e.target.value)} aria-labelledby={`${id}-repeat-label`} aria-describedby={`${id}-repeat-hint`} />
            <small id={`${id}-repeat-hint`} className="event-field-hint">For repeating events only. Leave blank to repeat until you turn it off.</small>
          </label>
          <p className="event-field-hint event-repeat-note">Monthly events on the 29th, 30th or 31st skip months that do not have that date.</p>
        </div>
      ) : null}

      <div className="admin-grid2">
        <label className="admin-field">
          <span id={`${id}-time-label`}>Start time (optional)</span>
          <input name="start_time" type="time" value={values.start_time} onChange={(e) => set("start_time", e.target.value)} aria-labelledby={`${id}-time-label`} aria-describedby={`${id}-time-hint`} />
          <small id={`${id}-time-hint`} className="event-field-hint">All times are in Addis Ababa.</small>
        </label>
        <label className="admin-field">
          <span id={`${id}-end-label`}>End time (optional)</span>
          <input name="end_time" type="time" value={values.end_time} onChange={(e) => set("end_time", e.target.value)} aria-labelledby={`${id}-end-label`} aria-describedby={`${id}-end-hint`} />
          <small id={`${id}-end-hint`} className="event-field-hint">If earlier than the start time, it means the next day.</small>
        </label>
      </div>

      <label className="admin-field">
        <span>Description (optional)</span>
        <textarea name="description" maxLength={500} value={values.description} onChange={(e) => set("description", e.target.value)} placeholder="Tell guests what to expect." />
      </label>

      <label className="admin-field">
        <span>Show on The Week page?</span>
        <select name="is_visible" value={values.is_visible} onChange={(e) => set("is_visible", e.target.value)}>
          <option value="true">On — guests can see it</option>
          <option value="false">Off — hidden from guests</option>
        </select>
      </label>
      <p className="event-field-hint">An ended event is hidden automatically, even if its switch is on. You can edit or delete it later.</p>
      <div className="event-form-actions">
        <button type="submit" className="admin-btn solid" disabled={pending}>
          {pending ? "Saving…" : event ? "Save changes" : "Add event"}
        </button>
        {event ? <Link className="admin-btn" href="/admin/events#your-events">Cancel</Link> : null}
      </div>
    </form>
  );
}
