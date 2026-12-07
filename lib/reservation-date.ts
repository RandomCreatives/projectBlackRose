export const RESERVATION_TIME_ZONE = "Africa/Addis_Ababa";

/** The calendar date at the venue, independent of the guest's device timezone. */
export function venueDateISO(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: RESERVATION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === name)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Reject malformed / impossible dates instead of letting Date silently roll them over. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isFutureOrToday(value: string, now: Date = new Date()): boolean {
  return isCalendarDate(value) && value >= venueDateISO(now);
}

/** Format a date-only value without shifting it to a guest's timezone. */
export function reservationDateLabel(value: string): string {
  if (!isCalendarDate(value)) throw new Error("Invalid reservation date");
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${value}T12:00:00.000Z`));
}
