import test from "node:test";
import assert from "node:assert/strict";
import { sameOrigin } from "../src/lib/billing/same-origin.ts";

// Checkout and plan changes run only from Kestrel's own page (7 Dec 2026): a link or form on another site must
// never charge a signed-in owner or move a paying team to another plan.
const req = (headers) => new Request("https://kestrelleads.com/api/billing/checkout", { method: "POST", headers });

test("Kestrel's own page is allowed", () => {
  assert.equal(sameOrigin(req({ "sec-fetch-site": "same-origin" })), true);
  assert.equal(sameOrigin(req({ origin: "https://kestrelleads.com" })), true);
});

test("another website, or no browser signal at all, is refused", () => {
  assert.equal(sameOrigin(req({ "sec-fetch-site": "cross-site" })), false);
  assert.equal(sameOrigin(req({ "sec-fetch-site": "same-site" })), false);
  assert.equal(sameOrigin(req({ "sec-fetch-site": "none" })), false);
  assert.equal(sameOrigin(req({ origin: "https://evil.example" })), false);
  assert.equal(sameOrigin(req({ origin: "https://kestrelleads.com.evil.example" })), false);
  assert.equal(sameOrigin(req({ origin: "null" })), false);
  assert.equal(sameOrigin(req({})), false);
});

test("Sec-Fetch-Site wins over a matching Origin", () => {
  assert.equal(sameOrigin(req({ "sec-fetch-site": "cross-site", origin: "https://kestrelleads.com" })), false);
});
