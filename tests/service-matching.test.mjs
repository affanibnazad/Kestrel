import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Service Matching Step 1: the real fitSystem() and the real source files, no mocks.
import { fitSystem, EMPTY_OFFER } from "@/lib/ai";

const svc = (id, name, extra = {}) => ({ ...EMPTY_OFFER, id, name, offer: `${name} offer`, ...extra });

describe("fitSystem service catalog", () => {
  it("one active service uses the catalog prompt, so the lead is linked to it by id", () => {
    const one = svc("11111111-1111-1111-1111-111111111111", "Bookkeeping");
    const prompt = fitSystem(one, "", [one]);
    assert.match(prompt, /Active Services Catalog/);
    assert.match(prompt, /\[ID: 11111111-1111-1111-1111-111111111111\]/);
    assert.match(prompt, /matched_service_id: exact ID/);
  });

  it("several active services list every service", () => {
    const a = svc("a", "Bookkeeping");
    const b = svc("b", "Payroll");
    const prompt = fitSystem(a, "", [a, b]);
    assert.match(prompt, /Service 1: "Bookkeeping" \[ID: a\]/);
    assert.match(prompt, /Service 2: "Payroll" \[ID: b\]/);
  });

  it("no active services keeps the single-offer prompt", () => {
    const prompt = fitSystem(svc("x", "Bookkeeping"), "", []);
    assert.doesNotMatch(prompt, /Active Services Catalog/);
    assert.match(prompt, /Seller profile/);
  });

  it("a service's buying triggers come only from what the team wrote", () => {
    const s = svc("v", "Video editing", { buying_triggers: "Opened a second office" });
    const prompt = fitSystem(s, "", [s]);
    assert.match(prompt, /Buying triggers: Opened a second office/);
    assert.doesNotMatch(prompt, /webinar|podcast|hiring video editor/i);
  });
});

describe("no service guessed from its name", () => {
  it("the AI route never invents buying triggers from words like Web or Video", () => {
    const route = readFileSync(new URL("../src/app/api/ai/route.ts", import.meta.url), "utf8");
    assert.doesNotMatch(route, /includes\("(Web|Video)"\)/);
    assert.doesNotMatch(route, /hiring video editor|tech stack migration/i);
  });
});
