"use client";
import { useEffect, useRef, useState } from "react";
import { venue, guestOptions, timeOptions } from "@/content/site";
import { CONTACT_CONSENT_TEXT, CONTACT_CONSENT_VERSION } from "@/lib/reservation-consent";
import { validateReservation, type ReservationField, type ReservationFieldErrors } from "@/lib/reservation-validation";

type State = "idle" | "sending" | "sent" | "error";

type ResponseBody = { reference?: string; errors?: string[]; fieldErrors?: ReservationFieldErrors };

export default function ReserveForm({ minDate }: { minDate: string }) {
  const [state, setState] = useState<State>("idle");
  const [errors, setErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<ReservationFieldErrors>({});
  const [reference, setReference] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const sentRef = useRef<HTMLDivElement>(null);
  const errorsRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);

  // Do not allow a native form submission before the JavaScript handler exists.
  useEffect(() => setReady(true), []);

  function showErrors(messages: string[], fields: ReservationFieldErrors = {}) {
    setErrors(messages);
    setFieldErrors(fields);
    setState("error");
    requestAnimationFrame(() => errorsRef.current?.focus());
  }

  function describedBy(field: ReservationField, hint?: string) {
    return [hint, fieldErrors[field] ? `${field}-error` : undefined].filter(Boolean).join(" ") || undefined;
  }

  function fieldError(field: ReservationField) {
    return fieldErrors[field] ? <span id={`${field}-error`} className="sr-only">{fieldErrors[field]}</span> : null;
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sendingRef.current) return;
    setErrors([]);
    setFieldErrors({});
    const form = e.currentTarget;
    const data = new FormData(form);
    const payload = {
      name: String(data.get("name") ?? "").trim(),
      phone: String(data.get("phone") ?? "").trim(),
      guests: String(data.get("guests") ?? ""),
      date: String(data.get("date") ?? ""),
      time: String(data.get("time") ?? ""),
      notes: String(data.get("notes") ?? "").trim(),
      consent: data.get("consent") === "on",
      consentVersion: CONTACT_CONSENT_VERSION,
      website: String(data.get("website") ?? ""), // honeypot
    };

    // The initial minimum comes from the venue clock, not the visitor's device.
    // The server checks again against the current date if the page is left open.
    const validation = validateReservation(payload, new Date(`${minDate}T12:00:00.000Z`));
    if (!validation.ok) {
      showErrors(validation.errors, validation.fieldErrors);
      return;
    }

    sendingRef.current = true;
    setState("sending");
    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as ResponseBody;
      if (!res.ok) {
        showErrors(body.errors ?? ["Something went wrong on our side. Please call us instead."], body.fieldErrors);
        return;
      }
      if (!body.reference || !/^BR-[A-Z0-9]{5}$/.test(body.reference)) {
        showErrors(["We could not verify whether your request was saved. Please call us before trying again."]);
        return;
      }
      setReference(body.reference);
      setName(payload.name);
      setState("sent");
      form.reset();
      requestAnimationFrame(() => sentRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    } catch {
      showErrors(["We could not verify whether your request was saved. Please call us before trying again."]);
    } finally {
      sendingRef.current = false;
    }
  }

  return (
    <form id="form" action="/api/reservations" method="post" onSubmit={onSubmit} noValidate onChange={() => {
      if (state === "sent") setState("idle");
    }}>
      {errors.length > 0 && (
        <div className="errors" role="alert" tabIndex={-1} ref={errorsRef}>
          <b>Please check your request:</b>
          <ul>
            {errors.map((error) => {
              const field = (Object.entries(fieldErrors) as [ReservationField, string][])
                .find(([, message]) => message === error)?.[0];
              return <li key={error}>{field ? <a href={`#${field}`}>{error}</a> : error}</li>;
            })}
          </ul>
        </div>
      )}

      <div className="field">
        <input id="name" name="name" type="text" placeholder=" " autoComplete="name" required maxLength={80}
          aria-invalid={fieldErrors.name ? true : undefined} aria-describedby={describedBy("name")} />
        <label htmlFor="name">Name</label>
        {fieldError("name")}
      </div>

      <div className="field">
        <input id="phone" name="phone" type="tel" placeholder=" " autoComplete="tel" inputMode="tel" required maxLength={32}
          aria-invalid={fieldErrors.phone ? true : undefined} aria-describedby={describedBy("phone", "phone-hint")} />
        <label htmlFor="phone">Phone</label>
        {fieldError("phone")}
      </div>
      <p id="phone-hint" className="reservation-hint">Ethiopian numbers can start with 09 or 07; include the country code for international numbers.</p>

      <div className="row2">
        <div className="field">
          <select id="guests" name="guests" className="filled" defaultValue={guestOptions[1]} required
            aria-invalid={fieldErrors.guests ? true : undefined} aria-describedby={describedBy("guests")}>
            {guestOptions.map((guests) => <option key={guests}>{guests}</option>)}
          </select>
          <label htmlFor="guests">Guests</label>
          {fieldError("guests")}
        </div>
        <div className="field">
          <input id="date" name="date" type="date" min={minDate} required
            aria-invalid={fieldErrors.date ? true : undefined} aria-describedby={describedBy("date", "date-hint")} />
          <label htmlFor="date">Date</label>
          {fieldError("date")}
        </div>
      </div>
      <p id="date-hint" className="reservation-hint">Date and time are in Addis Ababa.</p>

      <div className="field">
        <select id="time" name="time" className="filled" defaultValue={timeOptions[1]} required
          aria-invalid={fieldErrors.time ? true : undefined} aria-describedby={describedBy("time")}>
          {timeOptions.map((time) => <option key={time}>{time}</option>)}
        </select>
        <label htmlFor="time">Time</label>
        {fieldError("time")}
      </div>

      <div className="field">
        <input id="notes" name="notes" type="text" placeholder=" " maxLength={200}
          aria-invalid={fieldErrors.notes ? true : undefined} aria-describedby={describedBy("notes", "notes-hint")} />
        <label htmlFor="notes">Notes (optional)</label>
        {fieldError("notes")}
      </div>
      <p id="notes-hint" className="reservation-hint">Occasion or seating preference. Discuss allergies directly with the host; avoid sensitive personal details here.</p>

      {/* honeypot — bots fill it, people never see it */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}>
        <label htmlFor="website">Website</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <label className="consent" htmlFor="consent">
        <input id="consent" name="consent" type="checkbox" required
          aria-invalid={fieldErrors.consent ? true : undefined} aria-describedby={describedBy("consent")} />
        <span>{CONTACT_CONSENT_TEXT}</span>
      </label>
      {fieldError("consent")}
      <p className="reservation-privacy">
        The host may reply by phone or text; this website does not send automatic SMS. Your request is eligible for
        deletion 30 calendar days after your visit; the host runs cleanup. Please call or email us with privacy questions.
      </p>

      {!ready ? <p className="reservation-hint">Online requests need JavaScript. Please call us instead.</p> : null}
      <button className="btn solid" type="submit" id="submit" style={{ width: "100%" }} disabled={!ready || state === "sending"}>
        {!ready ? "Loading form…" : state === "sending" ? "Sending…" : "Request the table"} <span className="arw">→</span>
      </button>

      <div className="fine">
        Or call <a href={`tel:${venue.phones[0].tel}`}>{venue.phones[0].label}</a> · or write to{" "}
        <a href={`mailto:${venue.email}`}>{venue.email}</a>
      </div>

      <div className={`sent${state === "sent" ? " on" : ""}`} ref={sentRef} role="status" aria-live="polite">
        <span className="tick" aria-hidden="true">✓</span>
        <span>
          <b>{name ? `${name}’s request` : "Your request"} is received—not yet confirmed.</b>
          {reference ? <span className="sub">Reference {reference} — keep this and call if you need an update.</span> : null}
        </span>
      </div>
    </form>
  );
}
