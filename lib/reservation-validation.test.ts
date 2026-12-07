import assert from "node:assert/strict";
import { guestOptions, timeOptions } from "../content/site";
import { CONTACT_CONSENT_TEXT, CONTACT_CONSENT_VERSION } from "./reservation-consent";
import { isCalendarDate, isFutureOrToday, reservationDateLabel, venueDateISO } from "./reservation-date";
import { readLimitedJson } from "./read-limited-json";
import { normalizeReservationPhone, validateReservation, type ReservationField } from "./reservation-validation";

async function run() {
  // Addis Ababa's date changes at 21:00 UTC, not at the guest's local midnight.
  const beforeMidnight = new Date("2026-04-03T20:59:59Z");
  const afterMidnight = new Date("2026-04-03T21:00:00Z");
  assert.equal(venueDateISO(beforeMidnight), "2026-04-03");
  assert.equal(venueDateISO(afterMidnight), "2026-04-04");
  assert.equal(isFutureOrToday("2026-04-03", beforeMidnight), true);
  assert.equal(isFutureOrToday("2026-04-03", afterMidnight), false);
  assert.equal(isFutureOrToday("2026-04-04", afterMidnight), true);
  for (const value of ["2025-02-29", "2026-04-31", "2026-13-01", "2026-1-01", "2026-04-01T00:00:00Z", ""]) {
    assert.equal(isCalendarDate(value), false, `invalid calendar date ${value}`);
  }
  assert.equal(isCalendarDate("2024-02-29"), true);
  assert.equal(reservationDateLabel("2026-04-04"), "Saturday, 4 April 2026");
  assert.throws(() => reservationDateLabel("2026-02-30"));

  // Validity is not proof that a number can receive SMS or belongs to the guest.
  assert.equal(normalizeReservationPhone("0911 234 567"), "+251911234567");
  assert.equal(normalizeReservationPhone("0712-345-678"), "+251712345678");
  assert.equal(normalizeReservationPhone("0111234567"), "+251111234567"); // fixed lines are accepted for calls
  assert.equal(normalizeReservationPhone("+1 (415) 555-2671"), "+14155552671");
  for (const value of ["1234567", "+251000000000", "call 0911234567", "+251911234567 ext 4", "9".repeat(33), null]) {
    assert.equal(normalizeReservationPhone(value), null, `invalid phone ${value}`);
  }

  const base = {
    name: "  Selam Tesfaye  ", phone: "0911234567", guests: guestOptions[1],
    date: "2026-04-04", time: timeOptions[1], notes: " Corner ", consent: true,
    consentVersion: CONTACT_CONSENT_VERSION,
  };
  const valid = validateReservation(base, afterMidnight);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.deepEqual(valid.value, {
      name: "Selam Tesfaye", phone: "+251911234567", guests: "2 guests", visit_date: "2026-04-04",
      night: "Saturday, 4 April 2026", time: "Around 7:30pm", notes: "Corner",
    });
  }
  function expectField(field: ReservationField, patch: Record<string, unknown>) {
    const result = validateReservation({ ...base, ...patch }, afterMidnight);
    assert.equal(result.ok, false, field);
    if (!result.ok) assert.ok(result.fieldErrors[field], `missing ${field} error`);
  }
  expectField("name", { name: "A" });
  expectField("name", { name: "x".repeat(81) });
  expectField("phone", { phone: "not a number" });
  expectField("guests", { guests: "100 guests" });
  expectField("date", { date: "2026-04-03" });
  expectField("date", { date: "2026-04-31" });
  expectField("time", { time: "whenever" });
  expectField("notes", { notes: "x".repeat(201) });
  expectField("consent", { consent: false });
  expectField("consent", { consent: "true" });
  expectField("consent", { consentVersion: undefined });
  expectField("consent", { consentVersion: "reservation-phone-sms-v1" });
  expectField("consent", { consentVersion: "unrecognised" });
  const staleConsent = validateReservation({ ...base, consentVersion: "reservation-phone-sms-v1" }, afterMidnight);
  assert.equal(staleConsent.ok, false);
  if (!staleConsent.ok) assert.match(staleConsent.fieldErrors.consent ?? "", /refresh.*contact permission/i);
  assert.equal(validateReservation(null, afterMidnight).ok, false);
  assert.equal(validateReservation([], afterMidnight).ok, false);
  const oldForm = validateReservation({ name: "Guest", night: "Friday" }, afterMidnight);
  assert.equal(oldForm.ok, false);
  if (!oldForm.ok) assert.match(oldForm.errors[0], /refresh.*exact date/i);
  assert.match(CONTACT_CONSENT_TEXT, /phone or SMS/);
  assert.match(CONTACT_CONSENT_TEXT, /automated SMS/);
  assert.match(CONTACT_CONSENT_TEXT, /No marketing/);
  assert.equal(CONTACT_CONSENT_VERSION, "reservation-phone-sms-v2");

  const request = (body: BodyInit | null, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
    new Request("https://example.test/api/reservations", { method: "POST", headers, body });
  assert.deepEqual(await readLimitedJson(request('{"name":"ok"}')), { ok: true, value: { name: "ok" } });
  assert.equal((await readLimitedJson(request('"ok"', { "Content-Type": "application/json; charset=utf-8" }))).ok, true);
  const unsupported = await readLimitedJson(request("{}", { "Content-Type": "application/jsonp" }));
  assert.equal(!unsupported.ok && unsupported.status, 415);
  const empty = await readLimitedJson(request(null));
  assert.equal(!empty.ok && empty.status, 400);
  const malformed = await readLimitedJson(request("{"));
  assert.equal(!malformed.ok && malformed.status, 400);
  const badUtf8 = await readLimitedJson(request(new Uint8Array([0x22, 0xff, 0x22])));
  assert.equal(!badUtf8.ok && badUtf8.status, 400);
  assert.equal((await readLimitedJson(request(JSON.stringify("x".repeat(4094))))).ok, true); // exactly 4096 bytes
  const tooLarge = await readLimitedJson(request(JSON.stringify("x".repeat(4095))));
  assert.equal(!tooLarge.ok && tooLarge.status, 413);
  const lyingLength = await readLimitedJson(request("{}", { "Content-Type": "application/json", "Content-Length": "5000" }));
  assert.equal(!lyingLength.ok && lyingLength.status, 413);
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(3000)); controller.enqueue(new Uint8Array(3000)); },
    cancel() { cancelled = true; },
  });
  const streamingRequest = new Request("https://example.test/api/reservations", {
    method: "POST", headers: { "Content-Type": "application/json", "Content-Length": "2" }, body: stream, duplex: "half",
  } as RequestInit & { duplex: "half" });
  const streamingResult = await readLimitedJson(streamingRequest);
  assert.equal(!streamingResult.ok && streamingResult.status, 413);
  assert.equal(cancelled, true, "oversized streaming request should be cancelled");
  console.log("reservation dates, phone numbers, consent, validation and JSON limits: OK");
}

run().catch((error) => { console.error(error); process.exit(1); });
