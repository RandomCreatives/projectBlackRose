import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { guestOptions, timeOptions } from "@/content/site";
import { isFutureOrToday, reservationDateLabel } from "./reservation-date";
import { CONTACT_CONSENT_VERSION } from "./reservation-consent";

export type ValidatedReservation = {
  name: string;
  phone: string;
  guests: string;
  visit_date: string;
  night: string;
  time: string;
  notes: string;
};

export type ReservationField = "name" | "phone" | "guests" | "date" | "time" | "notes" | "consent";
export type ReservationFieldErrors = Partial<Record<ReservationField, string>>;
export type ReservationValidation =
  | { ok: true; value: ValidatedReservation }
  | { ok: false; errors: string[]; fieldErrors: ReservationFieldErrors };

function cleanText(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/[<>\u0000-\u001f\u007f]/g, "").trim()
    : "";
}

/** Default local numbers to Ethiopia while preserving valid international numbers. */
export function normalizeReservationPhone(value: unknown): string | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.length > 32 || !/^[+()\d\s.-]+$/.test(raw)) return null;
  try {
    const phone = parsePhoneNumberFromString(raw, { defaultCountry: "ET", extract: false });
    return phone?.isValid() ? phone.number : null;
  } catch {
    return null;
  }
}

/** Shared by the form and API; the server is always authoritative. */
export function validateReservation(body: unknown, now: Date = new Date()): ReservationValidation {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: ["Please complete the reservation form."], fieldErrors: {} };
  }
  const fields = body as Record<string, unknown>;
  if (!("date" in fields) && typeof fields.night === "string") {
    return { ok: false, errors: ["This form is out of date. Please refresh the page and choose an exact date."], fieldErrors: {} };
  }
  const name = cleanText(fields.name);
  const phone = normalizeReservationPhone(fields.phone);
  const guests = cleanText(fields.guests);
  const visitDate = cleanText(fields.date);
  const time = cleanText(fields.time);
  const notes = cleanText(fields.notes);
  const fieldErrors: ReservationFieldErrors = {};

  if (name.length < 2 || name.length > 80) fieldErrors.name = "Please enter a name between 2 and 80 characters.";
  if (!phone) fieldErrors.phone = "Please enter a valid phone number, including the country code for international numbers.";
  if (!guestOptions.includes(guests as (typeof guestOptions)[number])) fieldErrors.guests = "Please choose the number of guests.";
  if (!isFutureOrToday(visitDate, now)) fieldErrors.date = "Please choose a valid date that has not passed in Addis Ababa.";
  if (!timeOptions.includes(time as (typeof timeOptions)[number])) fieldErrors.time = "Please choose a time from the list.";
  if (notes.length > 200) fieldErrors.notes = "Please keep your note under 200 characters.";
  if (fields.consent !== true) {
    fieldErrors.consent = "Please agree to being contacted about this request.";
  } else if (fields.consentVersion !== CONTACT_CONSENT_VERSION) {
    fieldErrors.consent = "This form has changed. Please refresh the page and review the contact permission.";
  }

  const errors = Object.values(fieldErrors);
  if (errors.length || !phone) return { ok: false, errors, fieldErrors };
  return {
    ok: true,
    value: { name, phone, guests, visit_date: visitDate, night: reservationDateLabel(visitDate), time, notes },
  };
}
