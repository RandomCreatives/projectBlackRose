import { CONTACT_CONSENT_VERSION } from "./reservation-consent";

/** Disabled records only. They contain no message, phone number or delivery claim. */
export type ReservationNotificationEvent = {
  event_type: "request_acknowledgement" | "host_confirmation";
  state: "not_configured";
  recorded_at: string;
};

export function hasSmsContactConsent(reservation: {
  contact_consent_at?: string | null;
  contact_consent_version?: string | null;
}): boolean {
  return Boolean(reservation.contact_consent_at) && reservation.contact_consent_version === CONTACT_CONSENT_VERSION;
}
