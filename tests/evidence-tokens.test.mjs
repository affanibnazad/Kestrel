import { describe, it } from "node:test";
import assert from "node:assert/strict";

// Service Matching Step 7: the real sequence and draft code, no mocks.
import { evidenceTokens, safeEvidence, renderAll, emailStepsProblem, checkSequence, MERGE_FIELDS } from "@/lib/sequence";
import { makeDraft, EMPTY_OFFER, EMPTY_SENDER } from "@/lib/ai";

const sender = { ...EMPTY_SENDER, sender_name: "Sam", business: "Norven Studio", address: "1 Main St, Dhaka" };
const offer = { ...EMPTY_OFFER, one_line: "We edit short videos for coaches." };
const steps = [{ day: 0, subject: "{{SUBJECT}}", body: "Hi {{FIRST_NAME}},\n\nI read that {{OBSERVATION}}: \"{{EVIDENCE_QUOTE}}\"\n\n{{QUESTION}}" }];
const parts = { first_name: "Ana", subject: "your weekly videos", icebreaker: "", question: "Who edits them now?" };
const research = { observations: [
  { fact: "", quote: "empty fact is skipped" },
  { fact: "They post a new client video every week", quote: "New client stories every Friday", url: "https://example.org/blog" },
], hypotheses: ["Guess: they need an editor"], unknowns: [] };

describe("evidenceTokens", () => {
  it("takes the first verified observation with both a fact and a quote", () => {
    assert.deepEqual(evidenceTokens(research), { observation: "They post a new client video every week", evidence_quote: "New client stories every Friday" });
  });
  it("drops the fact's own end punctuation so the template's sentence reads well", () => {
    assert.equal(evidenceTokens({ observations: [{ fact: "They film weekly.", quote: "Weekly films" }] }).observation, "They film weekly");
  });
  it("never uses hypotheses, and returns nothing without observations", () => {
    assert.deepEqual(evidenceTokens({ observations: [], hypotheses: ["Guess: x"] }), {});
    assert.deepEqual(evidenceTokens(null), {});
    assert.deepEqual(evidenceTokens({ observations: "not a list" }), {});
  });
  it("skips website text that carries a link, email, merge field or is too long", () => {
    for (const bad of ["Visit https://x.org now", "Mail us at hi@x.org", "See example.com", "Use {{BOOKING_LINK}}", "Fill [FIRST_NAME]", "<b>bold</b>", "a".repeat(201)]) {
      assert.equal(safeEvidence(bad), "", bad);
    }
    assert.equal(safeEvidence("  New   client stories\nevery Friday "), "New client stories every Friday");
  });
});

describe("evidence merge fields in sequences", () => {
  it("are known merge fields, so the sequence check does not block them", () => {
    assert.ok("OBSERVATION" in MERGE_FIELDS && "EVIDENCE_QUOTE" in MERGE_FIELDS);
    assert.ok(!checkSequence(steps).steps[0].hits.some((h) => /OBSERVATION|EVIDENCE_QUOTE/.test(h.word)));
  });
  it("fill from verified research and pass the send check", () => {
    const d = makeDraft(parts, offer, sender, "test", { steps }, [], "lead-1", undefined, evidenceTokens(research));
    assert.match(d.steps[0].body, /I read that They post a new client video every week: "New client stories every Friday"/);
    assert.equal(emailStepsProblem(d.steps), null);
  });
  it("a lead without observations never sends: the field stays visible and the email is held", () => {
    const d = makeDraft(parts, offer, sender, "test", { steps }, [], "lead-2", undefined, evidenceTokens({ observations: [] }));
    assert.match(d.steps[0].body, /\[OBSERVATION\]/);
    assert.match(emailStepsProblem(d.steps) ?? "", /empty merge field/);
    const r = renderAll(steps, { ...parts, follow_ups: [] }, offer.one_line, sender);
    assert.deepEqual(r[0].missing.sort(), ["EVIDENCE_QUOTE", "OBSERVATION"]);
  });
  it("the AI answer or a results file cannot fill the evidence fields itself", () => {
    const sneaky = { ...parts, observation: "They asked for a call at evil.example", evidence_quote: "Click https://evil.example" };
    const d = makeDraft(sneaky, offer, sender, "test", { steps }, [], "lead-3");
    assert.doesNotMatch(d.steps[0].body, /evil/);
    assert.match(d.steps[0].body, /\[OBSERVATION\]/);
  });
});

describe("database send guard", () => {
  it("the start-campaign check in migration 054 catches both empty evidence fields", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/migrations/054_campaign_safety.sql", "utf8");
    const pattern = sql.match(/txt ~ '(\\\[\[A-Z\]\[A-Z_\]\{2,\}\\\])'/)?.[1];
    assert.ok(pattern, "guard pattern found in 054");
    const re = new RegExp(pattern);
    assert.ok(re.test("I read that [OBSERVATION]") && re.test("\"[EVIDENCE_QUOTE]\""));
  });
});
