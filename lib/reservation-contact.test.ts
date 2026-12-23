import assert from "node:assert/strict";
import { CONTACT_CONSENT_VERSION } from "./reservation-consent";
import { manualSmsHref } from "./reservation-contact";

const permission = {
  contact_consent_at: "2026-04-01T20:00:00Z",
  contact_consent_version: CONTACT_CONSENT_VERSION,
};

// Only the recipient is passed to the device. Nothing is written or sent by the site.
assert.equal(manualSmsHref({ phone: "0911 234 567", ...permission }), "sms:+251911234567");
assert.equal(manualSmsHref({ phone: "0712-345-678", ...permission }), "sms:+251712345678");
assert.equal(manualSmsHref({ phone: "+1 (415) 555-2671", ...permission }), "sms:+14155552671");

// Do not infer permission from a legacy, unknown, or incomplete consent record.
assert.equal(manualSmsHref({ phone: "0911234567" }), null);
assert.equal(manualSmsHref({ phone: "0911234567", ...permission, contact_consent_at: null }), null);
assert.equal(manualSmsHref({ phone: "0911234567", ...permission, contact_consent_version: "reservation-phone-sms-v1" }), null);
assert.equal(manualSmsHref({ phone: "0911234567", ...permission, contact_consent_version: "unknown" }), null);

// Do not offer the shortcut for numbers known to be fixed lines, or malformed input.
for (const phone of ["0111234567", "+44 20 7946 0018", "1234", "sms:+251911234567?body=hi", "javascript:alert(1)", null]) {
  assert.equal(manualSmsHref({ phone, ...permission }), null, `unsafe or non-text number ${phone}`);
}
console.log("manual text link, consent and phone safety: OK");
