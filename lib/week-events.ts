import { specialNights, week } from "@/content/site";
import { isCalendarDate, reservationDateLabel, venueDateISO } from "./reservation-date";

/** A single saved event. Repeating events do not create copies of themselves. */
export type WeekEvent = {
  id: string;
  title: string;
  description: string;
  start_date: string;
  start_time: string | null;
  end_time: string | null;
  repeat_rule: "once" | "weekly" | "monthly";
  repeat_until: string | null;
  is_visible: boolean;
  created_at: string;
};

export type WeekEventInput = Omit<WeekEvent, "id" | "created_at">;
export type LegacyCardSetting = { card_key: string; is_visible: boolean };

/** The original cards stay in their existing order and can each be switched off. */
export const legacyCards = [
  ...week.map((card) => ({
    key: `weekly:${card.key}`,
    section: "Regular nights" as const,
    title: card.title,
    when: card.day,
    body: card.body,
    needsConfirmation: card.key !== "fri-hh",
  })),
  ...specialNights.map((card) => ({
    key: `special:${card.key}`,
    section: "Special nights & gatherings" as const,
    title: card.title,
    when: card.when,
    body: card.body,
    // Even the Happy Hour card contains additional details beyond the verified hours.
    needsConfirmation: true,
  })),
];

export function defaultLegacyCardSettings(): LegacyCardSetting[] {
  // Only confirmed information should be published before staff review the old cards.
  return legacyCards.map(({ key, needsConfirmation }) => ({ card_key: key, is_visible: !needsConfirmation }));
}

export type EventFormValues = {
  title: string;
  description: string;
  start_date: string;
  start_time: string;
  end_time: string;
  repeat_rule: string;
  repeat_until: string;
  is_visible: string;
};

export type EventFormState = {
  error?: string;
  values?: EventFormValues;
};

export function formValuesFromEvent(event?: WeekEvent): EventFormValues {
  return {
    title: event?.title ?? "",
    description: event?.description ?? "",
    start_date: event?.start_date ?? "",
    start_time: event?.start_time ?? "",
    end_time: event?.end_time ?? "",
    repeat_rule: event?.repeat_rule ?? "once",
    repeat_until: event?.repeat_until ?? "",
    is_visible: event && !event.is_visible ? "false" : "true",
  };
}

/** Keep entered values for a useful error message instead of silently truncating them. */
export function eventFormValues(form: FormData): EventFormValues {
  const read = (name: keyof EventFormValues) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  return {
    title: read("title"),
    description: read("description"),
    start_date: read("start_date"),
    start_time: read("start_time"),
    end_time: read("end_time"),
    repeat_rule: read("repeat_rule"),
    repeat_until: read("repeat_until"),
    is_visible: read("is_visible"),
  };
}

const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const validDate = (value: string) => isCalendarDate(value) && value >= "0001-01-01";
const cleanText = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();

type Validation = { ok: true; value: WeekEventInput } | { ok: false; error: string };

/** The server validates all fields, even if the browser has already checked them. */
export function validateWeekEvent(
  values: EventFormValues,
  options: { rejectFinished?: boolean; now?: Date } = {},
): Validation {
  const title = cleanText(values.title);
  const description = cleanText(values.description);
  const start_date = values.start_date.trim();
  const start_time = values.start_time.trim();
  const end_time = values.end_time.trim();
  const repeat_rule = values.repeat_rule;
  const repeat_until = values.repeat_until.trim();

  if (!title || title.length > 120) return { ok: false, error: "Enter an event name of up to 120 characters." };
  if (description.length > 500) return { ok: false, error: "Keep the description to 500 characters or fewer." };
  if (!validDate(start_date)) return { ok: false, error: "Choose a valid date for the event." };
  if (start_time && !validTime(start_time)) return { ok: false, error: "Choose a valid start time." };
  if (end_time && !validTime(end_time)) return { ok: false, error: "Choose a valid end time." };
  if (end_time && !start_time) return { ok: false, error: "Choose a start time if you add an end time." };
  if (end_time && end_time === start_time) return { ok: false, error: "The end time must be different from the start time." };
  if (repeat_rule !== "once" && repeat_rule !== "weekly" && repeat_rule !== "monthly") {
    return { ok: false, error: "Choose whether the event repeats." };
  }
  // A repeat-until date has no meaning for a one-time event, including no-JavaScript forms.
  if (repeat_rule !== "once" && repeat_until && !validDate(repeat_until)) {
    return { ok: false, error: "Choose a valid last date for the repeating event." };
  }
  if (repeat_rule !== "once" && repeat_until && repeat_until < start_date) {
    return { ok: false, error: "The last date to repeat cannot be before the first event date." };
  }
  if (values.is_visible !== "true" && values.is_visible !== "false") {
    return { ok: false, error: "Choose whether to show the event on the website." };
  }

  const value: WeekEventInput = {
    title,
    description,
    start_date,
    start_time: start_time || null,
    end_time: end_time || null,
    repeat_rule,
    repeat_until: repeat_rule === "once" ? null : repeat_until || null,
    is_visible: values.is_visible === "true",
  };
  if (options.rejectFinished && !nextOccurrence(value, options.now)) {
    return { ok: false, error: "This schedule has already finished. Choose a later date or change how it repeats." };
  }
  return { ok: true, value };
}

/** Refuse to serve or overwrite malformed stored data instead of guessing. */
export function isStoredWeekEvent(value: unknown): value is WeekEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as WeekEvent;
  if (typeof event.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(event.id) ||
      typeof event.created_at !== "string" || !Number.isFinite(Date.parse(event.created_at)) ||
      typeof event.title !== "string" || typeof event.description !== "string" || typeof event.start_date !== "string" ||
      (event.repeat_rule !== "once" && event.repeat_rule !== "weekly" && event.repeat_rule !== "monthly") ||
      !(event.start_time === null || typeof event.start_time === "string") ||
      !(event.end_time === null || typeof event.end_time === "string") ||
      !(event.repeat_until === null || typeof event.repeat_until === "string") || typeof event.is_visible !== "boolean" ||
      (event.repeat_rule === "once" && event.repeat_until !== null)) {
    return false;
  }
  return validateWeekEvent(formValuesFromEvent(event)).ok;
}

function dateAsUTC(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function shiftDate(value: string, days: number): string | null {
  const date = dateAsUTC(value);
  date.setUTCDate(date.getUTCDate() + days);
  const result = date.toISOString().slice(0, 10);
  return validDate(result) ? result : null;
}

function monthlyCandidate(year: number, month: number, day: number): string | null {
  if (year < 1 || year > 9999) return null;
  const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return validDate(candidate) ? candidate : null;
}

/** First occurrence on or after a date, respecting the inclusive last repeat date. */
function occurrenceOnOrAfter(event: WeekEventInput, fromDate: string): string | null {
  const from = fromDate > event.start_date ? fromDate : event.start_date;
  let candidate: string | null = null;
  if (event.repeat_rule === "once") {
    candidate = event.start_date >= fromDate ? event.start_date : null;
  } else if (event.repeat_rule === "weekly") {
    const days = Math.round((dateAsUTC(from).getTime() - dateAsUTC(event.start_date).getTime()) / 86_400_000);
    candidate = shiftDate(from, (7 - (days % 7)) % 7);
  } else {
    const day = Number(event.start_date.slice(8, 10));
    let year = Number(from.slice(0, 4));
    let month = Number(from.slice(5, 7));
    // Even the 31st occurs within the next two months; the bound also avoids
    // unbounded work if stored data is damaged.
    for (let i = 0; i < 24 && year <= 9999; i++) {
      const possible = monthlyCandidate(year, month, day);
      if (possible && possible >= from) {
        candidate = possible;
        break;
      }
      if (++month === 13) { month = 1; year++; }
    }
  }
  return candidate && (!event.repeat_until || candidate <= event.repeat_until) ? candidate : null;
}

function venueMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Addis_Ababa",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === name)?.value);
  return part("hour") * 60 + part("minute");
}

function timeMinutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

export function endsNextDay(event: Pick<WeekEventInput, "start_time" | "end_time">): boolean {
  return Boolean(event.start_time && event.end_time && event.end_time < event.start_time);
}

/**
 * Dates and times always refer to Addis Ababa, not the visitor's device timezone.
 * An overnight occurrence remains visible until its stated end time the next day.
 */
export function nextOccurrence(event: WeekEventInput, now: Date = new Date()): { date: string; continuing: boolean } | null {
  const today = venueDateISO(now);
  if (endsNextDay(event) && event.end_time && venueMinutes(now) < timeMinutes(event.end_time)) {
    const yesterday = shiftDate(today, -1);
    if (yesterday && occurrenceOnOrAfter(event, yesterday) === yesterday) {
      return { date: yesterday, continuing: true };
    }
  }
  const date = occurrenceOnOrAfter(event, today);
  return date ? { date, continuing: false } : null;
}

export function eventDateLabel(date: string): string {
  return reservationDateLabel(date);
}

export function repeatLabel(event: WeekEventInput): string {
  if (event.repeat_rule === "once") return "One-time event";
  if (event.repeat_rule === "weekly") {
    const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(dateAsUTC(event.start_date));
    return `Every ${weekday}`;
  }
  return `Every month on day ${Number(event.start_date.slice(8, 10))}`;
}

function formatTime(value: string): string {
  const hour = Number(value.slice(0, 2));
  const minute = value.slice(3, 5);
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? "am" : "pm"}`;
}

export function eventTimeLabel(event: Pick<WeekEventInput, "start_time" | "end_time">): string {
  if (!event.start_time) return "";
  if (!event.end_time) return `From ${formatTime(event.start_time)}`;
  return `${formatTime(event.start_time)} – ${formatTime(event.end_time)}${endsNextDay(event) ? " (next day)" : ""}`;
}
