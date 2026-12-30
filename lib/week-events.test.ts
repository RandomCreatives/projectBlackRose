import assert from "node:assert/strict";
import {
  defaultLegacyCardSettings,
  endsNextDay,
  eventDateLabel,
  eventTimeLabel,
  formValuesFromEvent,
  legacyCards,
  nextOccurrence,
  repeatLabel,
  validateWeekEvent,
  type WeekEventInput,
} from "./week-events";

const event = (patch: Partial<WeekEventInput> = {}): WeekEventInput => ({
  title: "Sample event",
  description: "Sample details",
  start_date: "2026-11-27",
  start_time: "21:00",
  end_time: null,
  repeat_rule: "once",
  repeat_until: null,
  is_visible: true,
  ...patch,
});
const at = (iso: string) => new Date(iso);

const defaultCards = defaultLegacyCardSettings();
assert.equal(defaultCards.length, 7);
assert.equal(new Set(legacyCards.map((card) => card.key)).size, 7);
assert.deepEqual(defaultCards.filter((row) => row.is_visible).map((row) => row.card_key), ["weekly:fri-hh"],
  "only the verified Friday Happy Hour card starts visible");
assert.ok(legacyCards.filter((card) => card.needsConfirmation)
  .every((card) => defaultCards.find((row) => row.card_key === card.key)?.is_visible === false),
  "every unverified existing card starts hidden");

// A one-time event stays on its date, then disappears at midnight in Addis,
// not midnight on the device or in UTC.
const single = event();
assert.deepEqual(nextOccurrence(single, at("2026-11-26T20:59:00Z")), { date: "2026-11-27", continuing: false });
assert.deepEqual(nextOccurrence(single, at("2026-11-27T20:59:59Z")), { date: "2026-11-27", continuing: false });
assert.equal(nextOccurrence(single, at("2026-11-27T21:00:00Z")), null);
assert.equal(repeatLabel(single), "One-time event");
assert.equal(eventTimeLabel(single), "From 9:00 pm");
assert.match(eventDateLabel("2026-11-27"), /Friday, 27 November 2026/);

// Late events can finish the next day and remain visible only until that time.
const overnight = event({ start_time: "22:00", end_time: "02:00" });
assert.equal(endsNextDay(overnight), true);
assert.equal(eventTimeLabel(overnight), "10:00 pm – 2:00 am (next day)");
assert.deepEqual(nextOccurrence(overnight, at("2026-11-27T22:59:00Z")), { date: "2026-11-27", continuing: true });
assert.equal(nextOccurrence(overnight, at("2026-11-27T23:00:00Z")), null);
assert.equal(endsNextDay(event({ end_time: "22:00" })), false);
assert.equal(eventTimeLabel(event({ start_time: null })), "");

// Repeats are computed as one upcoming occurrence, never stored copies.
const weekly = event({ repeat_rule: "weekly" });
assert.equal(repeatLabel(weekly), "Every Friday");
assert.deepEqual(nextOccurrence(weekly, at("2026-11-28T10:00:00Z")), { date: "2026-12-04", continuing: false });
assert.deepEqual(nextOccurrence(weekly, at("2026-10-01T10:00:00Z")), { date: "2026-11-27", continuing: false });
assert.deepEqual(nextOccurrence(event({ repeat_rule: "weekly", repeat_until: "2026-12-09" }), at("2026-12-03T12:00:00Z")), { date: "2026-12-04", continuing: false });
assert.equal(nextOccurrence(event({ repeat_rule: "weekly", repeat_until: "2026-12-09" }), at("2026-12-05T12:00:00Z")), null,
  "the last actual occurrence can pass before the repeat-until date");
const overnightWeekly = event({ repeat_rule: "weekly", repeat_until: "2026-11-27", start_time: "22:00", end_time: "02:00" });
assert.deepEqual(nextOccurrence(overnightWeekly, at("2026-11-27T22:59:00Z")), { date: "2026-11-27", continuing: true });
assert.equal(nextOccurrence(overnightWeekly, at("2026-11-27T23:00:00Z")), null);

const monthly31 = event({ start_date: "2027-01-31", repeat_rule: "monthly" });
assert.equal(repeatLabel(monthly31), "Every month on day 31");
assert.deepEqual(nextOccurrence(monthly31, at("2027-02-01T12:00:00Z")), { date: "2027-03-31", continuing: false });
assert.equal(nextOccurrence({ ...monthly31, repeat_until: "2027-02-28" }, at("2027-02-01T12:00:00Z")), null);
const monthly29 = event({ start_date: "2028-01-29", repeat_rule: "monthly" });
assert.deepEqual(nextOccurrence(monthly29, at("2028-02-01T12:00:00Z")), { date: "2028-02-29", continuing: false });
assert.deepEqual(nextOccurrence(event({ start_date: "2027-01-29", repeat_rule: "monthly" }), at("2027-02-01T12:00:00Z")), { date: "2027-03-29", continuing: false });

const values = { ...formValuesFromEvent(), title: " Sample event ", start_date: "2026-11-27", start_time: "21:00", is_visible: "false" };
const valid = validateWeekEvent(values, { rejectFinished: true, now: at("2026-11-27T12:00:00Z") });
assert.ok(valid.ok);
assert.equal(valid.value.title, "Sample event");
assert.equal(valid.value.is_visible, false);
assert.equal(valid.value.repeat_until, null);
assert.equal(validateWeekEvent({ ...values, title: "  " }).ok, false);
assert.equal(validateWeekEvent({ ...values, title: "x".repeat(121) }).ok, false);
assert.equal(validateWeekEvent({ ...values, description: "x".repeat(501) }).ok, false);
assert.equal(validateWeekEvent({ ...values, start_date: "2026-02-29" }).ok, false);
assert.equal(validateWeekEvent({ ...values, start_date: "0000-01-01" }).ok, false);
assert.equal(validateWeekEvent({ ...values, start_time: "24:00" }).ok, false);
assert.equal(validateWeekEvent({ ...values, start_time: "", end_time: "02:00" }).ok, false);
assert.equal(validateWeekEvent({ ...values, end_time: "21:00" }).ok, false);
assert.equal(validateWeekEvent({ ...values, repeat_rule: "daily" }).ok, false);
assert.equal(validateWeekEvent({ ...values, repeat_rule: "weekly", repeat_until: "2026-11-26" }).ok, false);
assert.equal(validateWeekEvent({ ...values, is_visible: "yes" }).ok, false);
assert.equal(validateWeekEvent(values, { rejectFinished: true, now: at("2026-11-28T12:00:00Z") }).ok, false);
assert.equal(validateWeekEvent(values, { now: at("2026-11-28T12:00:00Z") }).ok, true, "admins can still edit ended events");
const onceWithUnusedLastDate = validateWeekEvent({ ...values, repeat_until: "2028-01-01" });
assert.ok(onceWithUnusedLastDate.ok && onceWithUnusedLastDate.value.repeat_until === null,
  "a one-time event ignores the no-JavaScript repeat-until field");
console.log("Week event validation, Addis dates, weekly/monthly/overnight schedules: OK");
