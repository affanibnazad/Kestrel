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

// Step 2: the background worker (5+ leads) scores against every active service, like /api/ai.
import { executeClaimedJob } from "@/lib/ai-jobs";
import { activeServicesFrom } from "@/lib/ai";

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
function scoreCtx(extra = {}) {
  return {
    lead: { id: "lead-score", team_id: "t1", email: "hi@clinic.example", website: "https://clinic.example", outreach_approved: false,
      data: { name: "Harbour Clinic", research: { observations: [{ url: "clinic.example/jobs", fact: "Hiring", quote: "We are hiring a payroll officer" }] } } },
    offer: { ...EMPTY_OFFER, id: S1, name: "Bookkeeping", offer: "Monthly bookkeeping", customer: "Clinics", good: "Growing clinic", bad: "", one_line: "We keep your books." },
    sequence: null,
    settings: { provider: "groq", model: "openai/gpt-oss-120b", sender_name: "Affan", business: "Norven", address: "London, UK", signature: "Best" },
    about: null, team_plan: { plan: "pro" }, key: "gsk-test", dnc_too_long: false, dnc: [],
    ...extra,
  };
}
function workerSb(ctx, saved) {
  return {
    from: (table) => { throw new Error(`Anon client blocked on ${table}`); },
    rpc: async (fn, args) => {
      if (fn === "ai_job_context") return { data: ctx, error: null };
      if (fn === "ai_job_save_lead") saved.push(args?.p_patch);
      return { data: null, error: null };
    },
  };
}
const scoreJob = { id: "j-score", team_id: "t1", user_id: null, lead_id: "lead-score", offer_id: S1, sequence_id: null, kind: "score", attempts: 1, max_attempts: 3, payload: {} };

describe("background scoring uses every active service", () => {
  it("activeServicesFrom drops inactive services and never guesses triggers", () => {
    const out = activeServicesFrom([
      { ...EMPTY_OFFER, id: "a", name: "Video", good: "Posts weekly" },
      { ...EMPTY_OFFER, id: "b", name: "Web", active: false },
    ]);
    assert.deepEqual(out.map((o) => o.id), ["a"]);
    assert.equal(out[0].buying_triggers, "Posts weekly");
    assert.deepEqual(activeServicesFrom(null), []);
  });

  it("the worker's score prompt lists all active services and saves the matched one", async () => {
    const services = [
      { ...EMPTY_OFFER, id: S1, name: "Bookkeeping", offer: "Monthly bookkeeping", active: true },
      { ...EMPTY_OFFER, id: S2, name: "Payroll", offer: "Payroll for clinics", buying_triggers: "Hiring payroll staff", active: true },
      { ...EMPTY_OFFER, id: "33333333-3333-4333-8333-333333333333", name: "Old service", active: false },
    ];
    const saved = [];
    const prompts = [];
    await executeClaimedJob(workerSb(scoreCtx({ active_services: services }), saved), scoreJob, Date.now() + 5_000, "srv-sec", async (req) => {
      prompts.push(JSON.stringify(req));
      return { text: JSON.stringify({ verdict: "good", fit: 80, reason: "They are hiring a payroll officer.", matched_service_id: S2, matched_service_name: "anything", buying_trigger: "We are hiring a payroll officer" }), usage: { input_tokens: 5, output_tokens: 5 } };
    });
    assert.ok(prompts.length >= 1, "the AI was called");
    assert.match(prompts[0], /Active Services Catalog/);
    assert.match(prompts[0], new RegExp(S2));
    assert.doesNotMatch(prompts[0], /Old service/);
    const patch = saved.find((p) => p && (p.matched_service_id !== undefined || p.data));
    assert.ok(patch, "the lead was saved");
    assert.match(JSON.stringify(patch), new RegExp(S2));
    // The name is taken from the real service, never from the AI's text.
    assert.match(JSON.stringify(patch), /Payroll/);
    assert.doesNotMatch(JSON.stringify(patch), /"anything"/);
  });

  it("without the database update (no active_services) the worker still scores with the one offer", async () => {
    const saved = [];
    const prompts = [];
    const out = await executeClaimedJob(workerSb(scoreCtx(), saved), scoreJob, Date.now() + 5_000, "srv-sec", async (req) => {
      prompts.push(JSON.stringify(req));
      return { text: JSON.stringify({ verdict: "maybe", fit: 40, reason: "Some signal.", matched_service_id: "", buying_trigger: "" }), usage: { input_tokens: 5, output_tokens: 5 } };
    });
    assert.notEqual(out.status, "skipped");
    assert.doesNotMatch(prompts[0] ?? "", /Active Services Catalog/);
  });
});

// Step 3: ranked matches per service, and Kestrel's own check before the AI.
import { prefilterServices } from "@/lib/service-filter";
import { cleanFit } from "@/lib/ai";

describe("prefilterServices (code check before the AI)", () => {
  const s = (id, bad) => ({ ...EMPTY_OFFER, id, name: id, bad });
  it("skips a service whose short disqualifier names the lead's business type", () => {
    const r = prefilterServices([s("a", "agency, Has an in-house team"), s("b", "")], { category: "Digital Marketing Agency" });
    assert.deepEqual(r.skipped.map((x) => [x.service.id, x.disqualified_by]), [["a", "agency"]]);
    assert.deepEqual(r.keep.map((x) => x.id), ["b"]);
  });
  it("never skips on a sentence-like disqualifier (that needs evidence)", () => {
    const r = prefilterServices([s("a", "Has an in-house video team"), s("b", "No website"), s("c", "Already uses an agency")], { category: "Video agency" });
    assert.equal(r.skipped.length, 0);
  });
  it("matches whole words only, case-insensitive", () => {
    assert.equal(prefilterServices([s("a", "art")], { category: "Smart Clinic" }).skipped.length, 0);
    assert.equal(prefilterServices([s("a", "Law firm")], { category: "law firm" }).skipped.length, 1);
  });
  it("no category = nothing skipped", () => {
    assert.equal(prefilterServices([s("a", "agency")], {}).skipped.length, 0);
  });
});

describe("cleanFit candidate_matches", () => {
  it("keeps valid entries, clamps fit, drops broken ones", () => {
    const f = cleanFit({ verdict: "maybe", fit: 40, reason: "r", candidate_matches: [
      { service_id: "a", fit: 140, why: "  Hiring   now ", disqualified_by: "" },
      { service_id: "", fit: 10, why: "x", disqualified_by: "" },
      { service_id: "b", fit: "n/a", why: "x", disqualified_by: "" },
      "junk",
    ] });
    assert.deepEqual(f.candidate_matches, [{ service_id: "a", fit: 100, why: "Hiring now", disqualified_by: "", by: "ai" }]);
  });
});

describe("scoring with ranked services", () => {
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const svcA = { ...EMPTY_OFFER, id: A, name: "Agency retainer", offer: "Retainer", bad: "agency", active: true };
  const svcB = { ...EMPTY_OFFER, id: B, name: "Payroll", offer: "Payroll", active: true };
  const lead = (category) => ({ ...scoreCtx().lead, data: { ...scoreCtx().lead.data, category } });

  it("every service skipped by the check = a clear no, with no AI call", async () => {
    const saved = []; let calls = 0;
    const ctx = scoreCtx({ lead: lead("Creative agency"), active_services: [svcA] });
    const out = await executeClaimedJob(workerSb(ctx, saved), scoreJob, Date.now() + 5_000, "srv-sec", async () => { calls++; throw new Error("AI must not be called"); });
    assert.equal(calls, 0);
    assert.notEqual(out.status, "retry");
    const p = JSON.stringify(saved[0]);
    assert.match(p, /"verdict":"no"|"verdict":"bad"|"no"/);
    assert.match(p, /"by":"rules"/);
    assert.match(p, /kestrel-rules/);
  });

  it("a skipped service is hidden from the AI; ranked list uses real names and drops unknown ids", async () => {
    const saved = []; const prompts = [];
    const ctx = scoreCtx({ lead: lead("Creative agency"), active_services: [svcA, svcB] });
    await executeClaimedJob(workerSb(ctx, saved), scoreJob, Date.now() + 5_000, "srv-sec", async (req) => {
      prompts.push(String(req.system));
      return { text: JSON.stringify({ verdict: "good", fit: 75, reason: "Hiring payroll.", matched_service_id: A, buying_trigger: "",
        candidate_matches: [
          { service_id: B, fit: 75, why: "Hiring a payroll officer.", disqualified_by: "" },
          { service_id: "made-up-id", fit: 90, why: "x", disqualified_by: "" },
        ] }), usage: { input_tokens: 5, output_tokens: 5 } };
    });
    assert.doesNotMatch(prompts[0], new RegExp(A));
    assert.match(prompts[0], new RegExp(B));
    const ai = saved[0].data.ai;
    assert.deepEqual(ai.candidate_matches.map((c) => [c.service_id, c.service_name, c.fit, c.by]), [[B, "Payroll", 75, "ai"], [A, "Agency retainer", 0, "rules"]]);
    // The AI tried to match the skipped service: Kestrel does not accept it.
    assert.equal(ai.matched_service_id, undefined);
    assert.equal(saved[0].matched_service_id, null);
  });
});

// Step 4: emails are written (and checked) for each lead's matched service, with its value words and linked proof.
import { serviceForLead, planForLead } from "@/lib/lead-steps";
import { pickAngle } from "@/lib/angles";
import { emailSystem, qcSystem } from "@/lib/ai";

describe("writing for the lead's matched service", () => {
  const sender = { sender_name: "Affan", business: "Norven", address: "London, UK", signature: "Best" };
  const book = { ...EMPTY_OFFER, id: S1, name: "Bookkeeping", offer: "Monthly bookkeeping", customer: "Clinics", one_line: "We keep your books.", active: true };
  const pay = { ...EMPTY_OFFER, id: S2, name: "Payroll", offer: "Payroll for clinics", customer: "Clinics", one_line: "We run your payroll.", active: true,
    deliverables: "Monthly payslips", problems_solved: "Late pay runs", dream_outcome: "Staff paid on time", time_to_result: "First run in 2 weeks", risk_reversal: "Money-back guarantee", proof_ids: ["p1"] };
  const plan = (task, services) => ({ task, offer: book, sender, activeServices: services, voiceNotes: undefined, about: null, seq: null, system: "batch", hash: "h" });
  const lead = (id, extra = {}) => ({ id: "l", email: "a@b.c", data: { ai: id ? { matched_service_id: id } : {}, ...extra } });

  it("uses the matched active service, else the chosen offer", () => {
    assert.equal(serviceForLead(plan("emails", [book, pay]), lead(S2)).id, S2);
    assert.equal(serviceForLead(plan("emails", [book, pay]), lead(null)).id, S1);
    assert.equal(serviceForLead(plan("emails", [book, { ...pay, active: false }]), lead(S2)).id, S1);
    assert.equal(serviceForLead(plan("emails", [book]), lead(S2)).id, S1);
    // A matched service without a one line cannot be written for: the chosen offer is used.
    assert.equal(serviceForLead(plan("emails", [book, { ...pay, one_line: "" }]), lead(S2)).id, S1);
  });

  it("rebuilds the writer and QC prompts for the matched service; scoring is untouched", () => {
    const w = planForLead(plan("emails", [book, pay]), lead(S2));
    assert.equal(w.offer.id, S2);
    assert.match(w.system, /Payroll for clinics/);
    assert.match(w.system, /What the client gets: Monthly payslips/);
    assert.match(w.system, /Time to first result: First run in 2 weeks/);
    assert.doesNotMatch(w.system, /Money-back guarantee/);
    const q = planForLead(plan("qc", [book, pay]), lead(S2));
    assert.match(q.system, /Payroll for clinics/);
    assert.match(q.system, /The seller's problems it solves: Late pay runs/);
    const s = plan("score", [book, pay]);
    assert.equal(planForLead(s, lead(S2)), s);
    // Same plan back when nothing changes (so a second call is free).
    assert.equal(planForLead(w, lead(S2)), w);
  });

  it("the chosen proof goes into the email prompt; QC knows every verified proof point", () => {
    const about = { proof: [{ id: "p1", title: "Harbour Dental", result: "Payroll in 2 days", link: "https://x.example" }, { id: "p2", title: "Other", result: "", link: "" }] };
    const angle = pickAngle({}, pay, about, null);
    assert.ok(angle.principles.includes("social_proof"));
    assert.deepEqual(angle.proof, { id: "p1", title: "Harbour Dental", result: "Payroll in 2 days" });
    const sys = emailSystem(pay, sender, undefined, undefined, angle);
    assert.match(sys, /Proof to mention \(once, exactly as written, no link\): Harbour Dental: Payroll in 2 days/);
    assert.doesNotMatch(sys, /x\.example/);
    assert.equal(pickAngle({}, book, about, null).proof, undefined);
    const qc = qcSystem(pay, undefined, about.proof);
    assert.match(qc, /- Harbour Dental: Payroll in 2 days/);
    assert.match(qcSystem(book), /Verified proof points: none/);
  });

  it("the worker writes and checks the email for the matched service and records it on the draft", async () => {
    const saved = []; const systems = [];
    const ctx = scoreCtx({
      offer: book, active_services: [book, pay],
      lead: { ...scoreCtx().lead, outreach_approved: true, data: { ...scoreCtx().lead.data, outreach_approved: true, ai: { verdict: "good", matched_service_id: S2 } } },
    });
    const job = { ...scoreJob, id: "j-write", kind: "write" };
    await executeClaimedJob(workerSb(ctx, saved), job, Date.now() + 20_000, "srv-sec", async (req) => {
      systems.push(String(req.system));
      if (/QC checker/.test(String(req.system))) return { text: JSON.stringify({ pass: true, issues: [] }), usage: { input_tokens: 5, output_tokens: 5 } };
      return { text: JSON.stringify({ first_name: "", subject: "payroll at harbour clinic",
        icebreaker: "I saw your site says \"We are hiring a payroll officer\" which caught my eye today.",
        one_line: "Our small team runs payroll for clinics each month so staff get paid without the usual stress.",
        question: "Honestly, is outside help with payroll something you are planning for this year at Harbour Clinic?" }), usage: { input_tokens: 5, output_tokens: 5 } };
    });
    assert.ok(systems.length >= 2, "writer and QC ran");
    assert.match(systems[0], /Payroll for clinics/);
    assert.doesNotMatch(systems[0], /Monthly bookkeeping/);
    assert.ok(systems.some((x) => /QC checker/.test(x) && /Payroll for clinics/.test(x)), "QC checked against the matched service");
    const outreach = saved[0]?.data?.outreach;
    assert.ok(outreach, "the draft was saved");
    assert.deepEqual(outreach.service, { id: S2, name: "Payroll" });
  });
});

// Step 5: what the person sets by hand on the Opportunity report survives a new score.
import { aiAnswer } from "@/lib/lead-steps";

describe("hand-set service and trigger", () => {
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const svcs = [{ ...EMPTY_OFFER, id: A, name: "Audit", offer: "Audit", active: true }, { ...EMPTY_OFFER, id: B, name: "Build", offer: "Build", active: true }];
  const p = { task: "score", provider: "groq", offer: svcs[0], sender: {}, hash: "h", activeServices: svcs };
  const ans = (extra = {}) => ({ verdict: "good", fit: 80, reason: "r", matched_service_id: A, buying_trigger: "", ...extra });
  const lead = (ai) => ({ id: "l1", email: null, data: { ai } });

  it("keeps the service picked by hand, not the AI's pick", () => {
    const r = aiAnswer(p, lead({ matched_service_id: B, matched_by: "hand" }), ans());
    assert.equal(r.patch.data.ai.matched_service_id, B);
    assert.equal(r.patch.data.ai.matched_service_name, "Build");
    assert.equal(r.patch.data.ai.matched_by, "hand");
    assert.equal(r.patch.matched_service_id, B);
  });
  it("a hand pick of a service that was turned off is dropped", () => {
    const r = aiAnswer({ ...p, activeServices: [svcs[0]] }, lead({ matched_service_id: B, matched_by: "hand" }), ans());
    assert.equal(r.patch.data.ai.matched_service_id, undefined);
  });
  it("keeps a hand-written trigger; a 'no' verdict clears both", () => {
    const r = aiAnswer(p, lead({ buying_trigger: "Opening a second clinic", trigger_by: "hand" }), ans());
    assert.equal(r.patch.data.ai.buying_trigger, "Opening a second clinic");
    assert.equal(r.patch.buying_trigger, "Opening a second clinic");
    const no = aiAnswer(p, lead({ matched_service_id: B, matched_by: "hand", buying_trigger: "x", trigger_by: "hand" }), ans({ verdict: "no", fit: 10 }));
    assert.equal(no.patch.data.ai.matched_service_id, undefined);
    assert.equal(no.patch.data.ai.buying_trigger, undefined);
  });
  it("without a hand pick the AI's valid match is used as before", () => {
    const r = aiAnswer(p, lead({}), ans());
    assert.equal(r.patch.data.ai.matched_service_id, A);
    assert.equal(r.patch.data.ai.matched_by, undefined);
  });
});
