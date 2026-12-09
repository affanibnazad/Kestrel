import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Extension 2.10.0: Maps leads without a website get their business page read (extension/core/lib.js, real code).
const require = createRequire(import.meta.url);
const L = require("../extension/core/lib.js");

const lead = (over) => ({ name: "Acme Dental", website: "", phone: "", address: "", url: "https://www.google.com/maps/place/Acme+Dental/data=!4m7!3m6!1s0x48:0x1", ...over });

describe("needsPlacePage", () => {
  it("picks leads with no website and a Maps business link, in order, up to the limit", () => {
    const list = [lead({ name: "a" }), lead({ name: "b", website: "https://b.example" }), lead({ name: "c" }), lead({ name: "d" })];
    assert.deepEqual(L.needsPlacePage(list, 2).map((l) => l.name), ["a", "c"]);
  });
  it("0, empty or junk limit turns it off", () => {
    assert.deepEqual(L.needsPlacePage([lead()], 0), []);
    assert.deepEqual(L.needsPlacePage([lead()], undefined), []);
    assert.deepEqual(L.needsPlacePage([lead()], "x"), []);
  });
  it("never opens a link that is not a Google Maps business page", () => {
    for (const url of ["", "https://evil.example/maps/place/x", "http://www.google.com/maps/place/x", "https://www.google.com/search?q=x", "javascript:alert(1)"]) {
      assert.deepEqual(L.needsPlacePage([lead({ url })], 5), [], url);
    }
  });
});

describe("applyPlacePage", () => {
  it("adds the website (tracking removed) and fills phone and address only when missing", () => {
    const l = lead({ phone: "0113 1" });
    assert.equal(L.applyPlacePage(l, { website: "https://acme.example/?utm_source=gmb", phone: "0113 2", address: "1 Park Row" }), true);
    assert.equal(l.website, "https://acme.example/");
    assert.equal(l.phone, "0113 1");
    assert.equal(l.address, "1 Park Row");
  });
  it("unwraps a Google redirect link", () => {
    const l = lead();
    L.applyPlacePage(l, { website: "https://www.google.com/url?q=https://acme.example/contact" });
    assert.equal(l.website, "https://acme.example/contact");
  });
  it("no website on the page: false, nothing invented", () => {
    const l = lead();
    assert.equal(L.applyPlacePage(l, { website: "", phone: "", address: "" }), false);
    assert.equal(l.website, "");
    assert.equal(L.applyPlacePage(l, undefined), false);
  });
});

describe("Refine: need website / phone with business pages", () => {
  const refine = { ...L.DEFAULTS.refine, needWebsite: true, needPhone: true };
  it("before the business page, a Maps lead is not rejected for a missing website or phone", () => {
    assert.equal(L.preFilter(lead(), refine, true), "");
    assert.equal(L.preFilter(lead(), refine), "no website");
  });
  it("after it, a lead still without them is rejected", () => {
    assert.equal(L.postFilter(lead(), refine), "no website");
    assert.equal(L.postFilter(lead({ website: "https://a.example" }), refine), "no phone");
    assert.equal(L.postFilter(lead({ website: "https://a.example", phone: "1" }), refine), "");
  });
});

describe("defaults and safety presets", () => {
  it("business pages are off by default (2.10.3), and keep their own daily limit", () => {
    assert.equal(L.DEFAULTS.limits.placeLookups, 0);
    assert.equal(L.DEFAULTS.safety.daily.mapsPlace, 300);
    assert.equal(L.SAFETY_PRESETS.safe.limits.placeLookups, 0);
    assert.equal(L.SAFETY_PRESETS.balanced.limits.placeLookups, 0);
    assert.equal(L.SAFETY_PRESETS.balanced.daily.mapsPlace, 600);
    assert.deepEqual(L.needsPlacePage([lead()], L.DEFAULTS.limits.placeLookups), []);
  });
  it("old saved settings get the new defaults", () => {
    const cfg = L.mergeDefaults({ limits: { delaySec: 60 }, safety: { daily: { maps: 10 } } });
    assert.equal(cfg.limits.placeLookups, 0); assert.equal(cfg.limits.delaySec, 60);
    assert.equal(cfg.safety.daily.mapsPlace, 300); assert.equal(cfg.safety.daily.maps, 10);
  });
  it("settings still on the 2.10.0 default (15 or 30) are switched off once; your own number is kept", () => {
    for (const old of [15, 30]) {
      const cfg = L.mergeDefaults({ limits: { placeLookups: old } });
      assert.equal(L.placePagesOff(cfg), true);
      assert.equal(cfg.limits.placeLookups, 0);
      assert.equal(L.placePagesOff(cfg), false);
    }
    for (const own of [0, 5, 20, 60]) {
      const cfg = L.mergeDefaults({ limits: { placeLookups: own } });
      assert.equal(L.placePagesOff(cfg), false);
      assert.equal(cfg.limits.placeLookups, own);
    }
    assert.equal(L.placePagesOff(null), false);
    assert.equal(L.placePagesOff({}), false);
  });
  it("the daily cap stops business pages", () => {
    assert.match(L.safetyBlock("mapsPlace", { mapsPlace: 300 }, {}, { daily: { mapsPlace: 300 } }), /Maps business page/);
    assert.equal(L.safetyBlock("mapsPlace", { mapsPlace: 299 }, {}, { daily: { mapsPlace: 300 } }), "");
  });
});
