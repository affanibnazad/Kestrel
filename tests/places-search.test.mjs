import { describe, it } from "node:test";
import assert from "node:assert/strict";

// Find leads → Search Google Maps (20261207a): the real request and answer code, no network.
import { searchText, placesBody, placesToLeads, cleanWebsite, placesError, placeExt, FIELD_MASK, PAGE_SIZE } from "@/lib/places";
import { dedupeKey, toRow } from "@/lib/leads";

// The shape Google's Text Search (New) answers with (field names from its documentation).
const answer = {
  places: [
    { id: "ChIJ1", displayName: { text: "Bright Smile Dental" }, formattedAddress: "1 Park Row, Leeds LS1 5HN, UK", primaryTypeDisplayName: { text: "Dentist" },
      businessStatus: "OPERATIONAL", websiteUri: "https://www.brightsmile.example/?utm_source=gmb&utm_medium=organic", internationalPhoneNumber: "+44 113 000 0001",
      googleMapsUri: "https://maps.google.com/?cid=1", rating: 4.7, userRatingCount: 212 },
    { id: "ChIJ2", displayName: { text: "Old Town Dental" }, businessStatus: "CLOSED_PERMANENTLY", websiteUri: "https://oldtown.example" },
    { id: "ChIJ3", displayName: { text: "Phone Only Dental" }, nationalPhoneNumber: "0113 000 0003", businessStatus: "OPERATIONAL" },
    { displayName: { text: "No id" } },
    { id: "ChIJ5", displayName: { text: "" } },
    { id: "ChIJ6", displayName: { text: "Bad Site" }, websiteUri: "javascript:alert(1)" },
  ],
  nextPageToken: "tok-2",
};

describe("searchText", () => {
  it("joins what and where", () => assert.equal(searchText({ what: " dentists ", where: "Leeds,  UK" }), "dentists in Leeds, UK"));
  it("works without a place", () => assert.equal(searchText({ what: "dentists in Leeds" }), "dentists in Leeds"));
  it("refuses an empty or one-letter search", () => { assert.equal(searchText({ what: "" }), null); assert.equal(searchText({ what: "a", where: "Leeds" }), null); });
  it("cuts very long input", () => assert.ok(searchText({ what: "x".repeat(500) }).length <= 120));
});

describe("placesBody and FIELD_MASK", () => {
  it("asks for one page and repeats the text on the next page", () => {
    assert.deepEqual(placesBody("dentists in Leeds"), { textQuery: "dentists in Leeds", pageSize: PAGE_SIZE });
    assert.deepEqual(placesBody("dentists in Leeds", "tok"), { textQuery: "dentists in Leeds", pageSize: PAGE_SIZE, pageToken: "tok" });
  });
  it("asks for website, phone and the place ID, with no spaces", () => {
    for (const f of ["places.id", "places.websiteUri", "places.internationalPhoneNumber", "nextPageToken"]) assert.ok(FIELD_MASK.split(",").includes(f), f);
    assert.ok(!/\s/.test(FIELD_MASK));
  });
});

describe("placesToLeads", () => {
  const r = placesToLeads(answer, { what: "dentists", where: "Leeds" });
  it("keeps open businesses with an id and a name", () => assert.deepEqual(r.leads.map((l) => l.name), ["Bright Smile Dental", "Phone Only Dental", "Bad Site"]));
  it("counts closed businesses", () => assert.equal(r.closed, 1));
  it("passes the next page token", () => assert.equal(r.next, "tok-2"));
  it("maps every field a lead needs", () => {
    assert.deepEqual(r.leads[0], { name: "Bright Smile Dental", category: "Dentist", location: "Leeds", address: "1 Park Row, Leeds LS1 5HN, UK", source: "maps",
      website: "https://www.brightsmile.example", phone: "+44 113 000 0001", keyword: "dentists", place_id: "ChIJ1",
      maps_url: "https://maps.google.com/?cid=1", rating: 4.7, reviews: 212 });
  });
  it("uses the national phone when there is no international one", () => assert.equal(r.leads[1].phone, "0113 000 0003"));
  it("drops a website that is not http(s)", () => assert.equal(r.leads[2].website, null));
  it("handles an empty or broken answer", () => {
    assert.deepEqual(placesToLeads({}, { what: "x", where: "" }), { leads: [], next: null, closed: 0 });
    assert.deepEqual(placesToLeads(null, { what: "x", where: "" }), { leads: [], next: null, closed: 0 });
  });
});

describe("cleanWebsite", () => {
  it("removes tracking parts and keeps the rest", () => assert.equal(cleanWebsite("https://a.example/book?gclid=1&x=2"), "https://a.example/book?x=2"));
  it("keeps a bare site without a trailing slash", () => assert.equal(cleanWebsite("http://a.example/"), "http://a.example"));
  it("refuses other schemes and junk", () => { assert.equal(cleanWebsite("ftp://a.example"), null); assert.equal(cleanWebsite("not a url"), null); assert.equal(cleanWebsite(""), null); });
});

describe("saving a business as a lead", () => {
  const [withSite, phoneOnly] = placesToLeads(answer, { what: "dentists", where: "Leeds" }).leads;
  it("one lead per business: website first, then phone", () => {
    assert.equal(dedupeKey(placeExt(withSite)), "site:brightsmile.example");
    assert.equal(dedupeKey(placeExt(phoneOnly)), "phone:01130000003");
  });
  it("leaves out empty fields so they do not become the text \"null\"", () => {
    const e = placeExt(phoneOnly);
    assert.equal("website" in e && e.website !== undefined, false);
    assert.equal(e.rating, undefined);
  });
  it("row has the place ID and the search in data, and the searched place as location", () => {
    const row = toRow(placeExt(withSite), "team-1");
    assert.equal(row.source, "maps"); assert.equal(row.location, "Leeds"); assert.equal(row.website, "https://www.brightsmile.example");
    assert.equal(row.data.place_id, "ChIJ1"); assert.equal(row.data.keyword, "dentists"); assert.equal(row.data.address, "1 Park Row, Leeds LS1 5HN, UK");
  });
});

describe("placesError", () => {
  it("bad key", () => assert.match(placesError(400, { error: { message: "API key not valid. Please pass a valid API key." } }), /did not accept/));
  it("API not turned on", () => assert.match(placesError(403, { error: { message: "Places API (New) has not been used in project 1 before or it is disabled." } }), /not switched on/));
  it("limit", () => assert.match(placesError(429, {}), /limit/));
  it("other", () => assert.match(placesError(500, {}), /500/));
});
