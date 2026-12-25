import assert from "node:assert/strict";
import { isChristmasSeason } from "./seasonal";

// All boundaries are at midnight in Addis Ababa (UTC+3), not the server's timezone.
assert.equal(isChristmasSeason(new Date("2026-11-24T20:59:59Z")), false);
assert.equal(isChristmasSeason(new Date("2026-11-24T21:00:00Z")), true);
assert.equal(isChristmasSeason(new Date("2026-12-25T12:00:00Z")), true);
assert.equal(isChristmasSeason(new Date("2027-01-07T12:00:00Z")), true);
assert.equal(isChristmasSeason(new Date("2027-01-08T20:59:59Z")), true);
assert.equal(isChristmasSeason(new Date("2027-01-08T21:00:00Z")), false);
assert.equal(isChristmasSeason(new Date("2027-07-01T12:00:00Z")), false);
assert.equal(isChristmasSeason(new Date("2027-11-24T21:00:00Z")), true);

console.log("Christmas season boundaries passed");
