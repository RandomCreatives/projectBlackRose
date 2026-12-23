import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { hasSmsContactConsent } from "./reservation-events";
import { normalizeReservationPhone } from "./reservation-validation";

/** Open the host's own messaging app; the site neither writes nor sends the text. */
export function manualSmsHref(reservation: {
  phone: unknown;
  contact_consent_at?: string | null;
  contact_consent_version?: string | null;
}): string | null {
  if (!hasSmsContactConsent(reservation)) return null;
  const phone = normalizeReservationPhone(reservation.phone);
  if (!phone || parsePhoneNumberFromString(phone)?.getType() === "FIXED_LINE") return null;
  return `sms:${phone}`;
}
