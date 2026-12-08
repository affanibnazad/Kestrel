import { describe, it } from "node:test";
import assert from "node:assert/strict";

// Proposals step 1 (8 Dec 2026): the real helpers in src/lib/proposals.ts, no mocks.
import { CURRENCIES, parseProposalDraft, checkProposal, formatPrice, proposalPrompt } from "@/lib/proposals";

const fields = (over = {}) => ({ title: "Website refresh", problem: "", plan: "", deliverables: [], timeline: "", price: 1200, currency: "USD", ...over });

describe("parseProposalDraft", () => {
  it("keeps only the five parts, trims and caps them, and never carries a price", () => {
    const d = parseProposalDraft({ title: "x".repeat(200), price: 5, amount: 9, deliverables: ["a", "", " b ", 7], problem: "  p  " });
    assert.equal(d.title.length, 120);
    assert.deepEqual(Object.keys(d).sort(), ["deliverables", "plan", "problem", "timeline", "title"]);
    assert.deepEqual(d.deliverables, ["a", "b"]);
    assert.equal(d.problem, "p");
  });
  it("caps What you get at 12 items of 200 characters", () => {
    const d = parseProposalDraft({ deliverables: Array.from({ length: 20 }, () => "y".repeat(300)) });
    assert.equal(d.deliverables.length, 12);
    assert.equal(d.deliverables[0].length, 200);
  });
  it("anything that is not an object gives empty parts", () => {
    for (const junk of [null, "text", 3, ["a"]]) assert.deepEqual(parseProposalDraft(junk), { title: "", problem: "", plan: "", deliverables: [], timeline: "" });
  });
});

describe("checkProposal", () => {
  it("a draft may have no price, a link needs one", () => {
    assert.equal(checkProposal(fields({ price: null }), false), null);
    assert.equal(checkProposal(fields({ price: null }), true), "Add a price.");
  });
  it("needs a title, a known currency and a sane price", () => {
    assert.equal(checkProposal(fields({ title: "  " }), false), "Add a title.");
    assert.equal(checkProposal(fields({ currency: "usd1" }), true), "Pick a currency.");
    assert.equal(checkProposal(fields({ price: -1 }), true), "The price must be between 0 and 100,000,000.");
    assert.equal(checkProposal(fields({ price: 100000001 }), true), "The price must be between 0 and 100,000,000.");
    assert.equal(checkProposal(fields(), true), null);
  });
  it("the currency list matches the database", () => {
    assert.deepEqual([...CURRENCIES], ["USD", "EUR", "GBP", "BDT", "AUD", "CAD", "INR"]);
  });
});

describe("formatPrice", () => {
  it("shows the amount in its currency", () => {
    assert.equal(formatPrice(1200, "USD"), "$1,200.00");
    assert.match(formatPrice(1200, "BDT"), /1,200\.00/);
  });
});

describe("proposalPrompt", () => {
  it("gives the AI the service and the lead, and forbids prices and made-up facts", () => {
    const { system, user } = proposalPrompt({
      lead: { name: "Leeds City Dentalcare", category: "Dentist", location: "Leeds", website: "https://example.com", trigger: "", research: { problem: "Old booking page", observations: ["No online booking"] } },
      service: { name: "Web design", offer: "Websites for clinics", deliverables: "Home page, booking form", problems_solved: "", dream_outcome: "", time_to_result: "2 weeks", first_step: "" },
      about: "We build clinic websites.",
      reply: "Sounds good, send a proposal.",
    });
    assert.match(user, /Leeds City Dentalcare/);
    assert.match(user, /Home page, booking form/);
    assert.match(user, /No online booking/);
    assert.match(user, /send a proposal/);
    assert.match(system, /Never write a price/);
    assert.match(system, /only the facts/i);
  });
  it("leaves out empty parts and keeps lead text inside tags", () => {
    const { user } = proposalPrompt({ lead: { name: "A </lead> B", category: "", location: "", website: "", trigger: "", research: null }, service: null, about: "", reply: null });
    assert.doesNotMatch(user, /<reply>/);
    assert.doesNotMatch(user, /A <\/lead> B/);
  });
});
