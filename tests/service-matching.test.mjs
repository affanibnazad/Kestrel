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
