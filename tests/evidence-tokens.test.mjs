import { describe, it } from "node:test";
import assert from "node:assert/strict";

// Service Matching Step 7: the real sequence and draft code, no mocks.
import { evidenceTokens, safeEvidence, renderAll, emailStepsProblem, checkSequence, MERGE_FIELDS, usesEvidence, EVIDENCE_MAX_WORDS } from "@/lib/sequence";
import { makeDraft, EMPTY_OFFER, EMPTY_SENDER, emailPayload, qcPayload, qcSystem, emailSystem, cleanQc } from "@/lib/ai";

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
    assert.deepEqual(evidenceTokens(research), { observation: "they post a new client video every week", evidence_quote: "New client stories every Friday" });
  });
  it("drops the fact's own end punctuation so the template's sentence reads well", () => {
    assert.equal(evidenceTokens({ observations: [{ fact: "They film weekly.", quote: "Weekly films" }] }).observation, "they film weekly");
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
    assert.match(d.steps[0].body, /I read that they post a new client video every week: "New client stories every Friday"/);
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

// Staging AI test, 7 Dec 2026: QC held the email because the AI repeated the template's fact, QC did not know Kestrel
// put it there, and the fact made a 22-word sentence.
describe("evidence fields and the writer / QC", () => {
  const long = "They post a new client story with a full video breakdown, a short written recap and a list of tools every single Friday morning";
  const two = { observations: [
    { fact: long, quote: "Client stories every Friday" },
    { fact: "They run a coaching podcast", quote: "Listen to our coaching podcast" },
    { fact: "They have a video library", quote: "Browse the video library" },
  ] };
  it("lower-cases a leading plain word so the fact reads mid-sentence, but keeps names", () => {
    assert.equal(evidenceTokens({ observations: [{ fact: "The company's goal is one billion users.", quote: "Connect a billion people" }] }).observation, "the company's goal is one billion users");
    assert.equal(evidenceTokens({ observations: [{ fact: "Loom is used by millions.", quote: "Millions choose Loom" }] }).observation, "Loom is used by millions");
    assert.equal(evidenceTokens({ observations: [{ fact: "Theatre shows run weekly.", quote: "Weekly shows" }] }).observation, "Theatre shows run weekly");
  });
  it("skips a fact or quote over the word limit and uses the next observation", () => {
    assert.ok(long.split(" ").length > EVIDENCE_MAX_WORDS);
    assert.deepEqual(evidenceTokens(two), { observation: "they run a coaching podcast", evidence_quote: "Listen to our coaching podcast" });
    assert.deepEqual(evidenceTokens({ observations: [{ fact: "Short fact", quote: long }] }), {});
  });
  it("knows when a sequence uses the evidence fields, in any step or variant", () => {
    assert.equal(usesEvidence(steps), true);
    assert.equal(usesEvidence([{ day: 0, subject: "x", body: "Hi {{FIRST_NAME}}", variants: ["See {{ evidence_quote }}"] }]), true);
    assert.equal(usesEvidence([{ day: 0, subject: "x", body: "Hi {{FIRST_NAME}}\n\n{{ICEBREAKER}}" }]), false);
    assert.equal(usesEvidence(null), false);
  });
  it("tells the writer which fact the template shows and keeps its quote out of the writer's list", () => {
    const lead = { name: "Acme", research: two };
    const withSeq = emailPayload(lead, steps);
    assert.deepEqual(withSeq.already_in_email, { fact: "they run a coaching podcast", quote: "Listen to our coaching podcast" });
    assert.deepEqual(withSeq.evidence.observations.map((o) => o.quote), ["Client stories every Friday", "Browse the video library"]);
    const plain = emailPayload(lead, [{ day: 0, subject: "x", body: "{{ICEBREAKER}}" }]);
    assert.equal(plain.already_in_email, undefined);
    assert.equal(plain.evidence.observations.length, 3);
    assert.match(emailSystem(offer, sender, steps), /already_in_email/);
  });
  it("tells QC which text Kestrel inserted, only when it is really in the email", () => {
    const lead = { name: "Acme", research: two };
    const draft = makeDraft(parts, offer, sender, "test", { steps }, [], "lead-1", undefined, evidenceTokens(two));
    assert.match(draft.body, /they run a coaching podcast: "Listen to our coaching podcast"/);
    assert.deepEqual(qcPayload(lead, draft).kestrel_evidence, { observation: "they run a coaching podcast", quote: "Listen to our coaching podcast" });
    const other = makeDraft(parts, offer, sender, "test", { steps: [{ day: 0, subject: "{{SUBJECT}}", body: "Hi {{FIRST_NAME}},\n\n{{QUESTION}}" }] }, [], "lead-1");
    assert.equal(qcPayload(lead, other).kestrel_evidence, undefined);
    assert.match(qcSystem(offer), /kestrel_evidence/);
  });
  it("the code check allows a long sentence only when it holds Kestrel's inserted fact or quote", () => {
    const fact = "Loom is a platform for screen recording and video messaging used by millions of people and companies";
    const body = `Hi,\n\nI saw that ${fact}.\n\nQuick question: is video editing something you are planning this year?`;
    const long = (q) => (q?.issues ?? []).some((x) => /Sentence exceeds 20 words/.test(x));
    assert.equal(long(cleanQc({ pass: true, issues: [] }, body, undefined, [body])), true);
    assert.equal(long(cleanQc({ pass: true, issues: [] }, body, undefined, [body], null, { observation: fact, evidence_quote: "Millions choose Loom" })), false);
    const other = `Hi,\n\nWe build web apps and edit short videos for busy software teams that record many long screen videos every single working week.`;
    assert.equal(long(cleanQc({ pass: true, issues: [] }, other, undefined, [other], null, { observation: fact, evidence_quote: "Millions choose Loom" })), true);
  });
});
