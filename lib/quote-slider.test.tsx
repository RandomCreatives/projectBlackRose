import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import QuoteSlider from "../components/QuoteSlider";

// Before client enhancement (including when JavaScript is unavailable),
// both quotations and their separate attributions must remain readable.
const html = renderToStaticMarkup(<QuoteSlider />);
assert.match(html, /The Black Rose Lounge is one example/);
assert.match(html, /Selamita/);
assert.match(html, /January–March 2007/);
assert.match(html, /An oasis in/);
assert.match(html, /hectic/);
assert.match(html, /Addis Ababa\./);
assert.match(html, /Google review · 2025/);
assert.doesNotMatch(html, /aria-hidden="true"/);
assert.doesNotMatch(html, /class="quote-controls"/);

console.log("Both attributed quotes render without JavaScript: OK");
