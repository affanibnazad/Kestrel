#!/usr/bin/env node
// Proposals end-to-end check (8 Dec 2026, migrations 20261208a/b). STAGING ONLY, real data, real AI, no mocks.
//   E2E_LEAD="Leeds City Dentalcare" PG_MODULE=<…/node_modules/pg/lib/index.js> node scripts/verify-proposals-e2e.mjs
// Needs the app running locally against staging (npm run dev with the staging .env.local) at E2E_BASE
// (default http://localhost:3123; anything but localhost is refused). Uses Brave when installed, else Playwright's Chromium.
// 1. Signs in as the staging test user on the real login page, opens the lead, Draft with Kestrel AI, price 1200 USD, Get link.
// 2. Opens the link in a fresh signed-out browser, types a name, Accept.
// 3. Back in the app: the lead is in Pipeline → Won and its saved result is 1200 USD.
// The staging database line in .env.staging.local is only used to read the lead's result first and put it back at the
// end, with the proposals this run made deleted. Screenshots go to E2E_SHOTS (default: the system temp folder), never
// the repo. Prints pass/fail per check, never a secret.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const STAGING = "xjqtgvhnbyepfinqonzm";
const pg = (await import(process.env.PG_MODULE || "pg")).default;
const envPath = path.join(process.cwd(), ".env.staging.local");
const raw = fs.readFileSync(envPath, "utf8");
process.loadEnvFile(envPath);
const env = (k) => String(process.env[k] ?? "").trim();
const url = env("NEXT_PUBLIC_SUPABASE_URL");
if (!url.includes(STAGING)) throw new Error("Not the staging project. Stopping.");
const base = (process.env.E2E_BASE || "http://localhost:3123").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error("E2E_BASE must be a local address. Stopping.");
const leadName = process.env.E2E_LEAD || "Leeds City Dentalcare";
const shots = process.env.E2E_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "kestrel-proposals-e2e-"));
const brave = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";

const dbLine = raw.split("\n").find((l) => l.trim().startsWith("postgresql://")) ?? "";
const m = dbLine.trim().match(/^postgresql:\/\/([^:]+):(.*)@([^@/]+):(\d+)\/(\w+)$/);
if (!m || !m[1].endsWith(STAGING)) throw new Error("No staging database line. Stopping.");
const db = new pg.Client({ user: m[1], password: m[2].replace(/^\[(.*)\]$/, "$1"), host: m[3], port: +m[4], database: m[5], ssl: { rejectUnauthorized: false } });
await db.connect();

const me = createClient(url, env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), { auth: { persistSession: false } });
const { error: signErr } = await me.auth.signInWithPassword({ email: env("STAGING_TEST_EMAIL"), password: String(process.env.STAGING_TEST_PASSWORD ?? "") });
if (signErr) throw new Error(`Sign-in failed: ${signErr.message}`);
const { data: lead } = await me.from("leads").select("id,name,data").eq("name", leadName).limit(1).maybeSingle();
if (!lead) throw new Error(`No staging lead named "${leadName}". Set E2E_LEAD.`);
const oldResult = lead.data?.result ?? null;
const { data: before } = await me.from("proposals").select("id").eq("lead_id", lead.id);
const had = new Set((before ?? []).map((r) => r.id));

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!ok) failed++; };
const browser = await chromium.launch({ headless: true, ...(fs.existsSync(brave) ? { executablePath: brave } : {}) });

try {
  // 1. The team writes the proposal in the app.
  const team = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const p = await team.newPage();
  await p.goto(`${base}/login?next=%2Fapp%3Fview%3Dleads`);
  await p.getByRole("button", { name: "Reject all" }).click({ timeout: 4000 }).catch(() => {});
  await p.getByPlaceholder("you@company.com").fill(env("STAGING_TEST_EMAIL"));
  await p.locator('input[type="password"]').fill(String(process.env.STAGING_TEST_PASSWORD ?? ""));
  await p.getByRole("button", { name: "Log in" }).click();
  await p.waitForURL(/\/app/, { timeout: 30000 });
  await p.waitForTimeout(4000);
  await p.getByText(leadName, { exact: true }).first().click();
  const blk = p.locator(".prop-block");
  await blk.waitFor({ timeout: 15000 });
  await blk.scrollIntoViewIfNeeded();
  await blk.getByRole("button", { name: had.size ? "New proposal" : "Write proposal" }).click();
  const ed = p.locator(".prop-ed");
  // The AI provider can rate-limit ("busy"): like a person, wait a minute and try again, at most 3 tries.
  let title = "", aiErr = "";
  for (let i = 0; i < 3; i++) {
    if (i) { console.log(`     Kestrel AI said: ${aiErr}. Waiting a minute, then trying again.`); await p.waitForTimeout(60000); }
    await ed.getByRole("button", { name: "Draft with Kestrel AI" }).click();
    await ed.getByRole("button", { name: "Draft with Kestrel AI" }).waitFor({ timeout: 90000 });
    title = await ed.locator("input").first().inputValue();
    aiErr = (await ed.locator(".prop-ed-err").count()) ? await ed.locator(".prop-ed-err").innerText() : "";
    if (!/busy/i.test(aiErr)) break;
  }
  if (/busy/i.test(aiErr)) {
    // Still rate-limited after 3 tries: the provider's limit, not Kestrel. Said as a skip, never as a pass; the person
    // can still write the proposal by hand (design: "the user can still write"), so the rest of the flow goes on.
    console.log("skip Kestrel AI writes a draft (the team's AI provider is rate-limiting; run again later to cover it)");
    await ed.locator("input").first().fill("E2E proposal");
    await ed.locator("textarea").nth(0).fill("Written by hand because the AI provider was busy.");
  } else {
    check("Kestrel AI writes a draft", !aiErr && title.length > 0, aiErr || title);
  }
  check("the price stays empty until a person types it", (await ed.locator("input[inputmode=decimal]").inputValue()) === "");
  await ed.locator("input[inputmode=decimal]").fill("1200");
  await ed.locator("select").nth(1).selectOption("USD");
  await ed.getByRole("button", { name: "Get link" }).click();
  await ed.getByRole("button", { name: "Save and copy link" }).waitFor({ timeout: 20000 });
  await p.screenshot({ path: path.join(shots, "1-editor-sent.png") });
  const { data: mine } = await me.from("proposals").select("id,token,status,price,currency").eq("lead_id", lead.id).order("created_at", { ascending: false }).limit(1).single();
  check("Get link sends the proposal", mine && !had.has(mine.id) && mine.status === "sent" && Number(mine.price) === 1200 && mine.currency === "USD");
  await ed.getByRole("button", { name: "Close" }).click();
  check("the lead panel shows Sent", /Sent/.test(await blk.innerText()));

  // 2. The client accepts on the public page, signed out.
  const client = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const c = await client.newPage();
  await c.goto(`${base}/p/${mine.token}`);
  await c.getByRole("button", { name: "Reject all" }).click({ timeout: 4000 }).catch(() => {});
  check("the client sees the price", /\$1,200\.00/.test(await c.locator("article").innerText()));
  await c.getByRole("textbox").fill("E2E Client");
  await c.getByRole("button", { name: "Accept" }).click();
  await c.getByText(/Accepted by E2E Client/).waitFor({ timeout: 20000 });
  await c.screenshot({ path: path.join(shots, "2-client-accepted.png"), fullPage: true });
  check("the client page says accepted", true);
  await client.close();

  // 3. The team sees the lead won.
  await p.goto(`${base}/app?view=pipeline`);
  await p.waitForTimeout(5000);
  const won = p.locator('section[aria-label^="Won,"]');
  check("the lead is in Pipeline → Won", (await won.innerText()).includes(leadName));
  await won.scrollIntoViewIfNeeded().catch(() => {});
  await p.screenshot({ path: path.join(shots, "3-pipeline-won.png") });
  const res = (await db.query("select data->'result' as r from leads where id = $1", [lead.id])).rows[0]?.r;
  check("the lead's result is 1200 USD", res?.stage === "won" && Number(res?.value) === 1200 && res?.currency === "USD", JSON.stringify(res));
  await team.close();
} catch (e) {
  check("run finished", false, String(e?.message ?? e).split("\n")[0]);
} finally {
  await browser.close();
  const { data: after } = await me.from("proposals").select("id").eq("lead_id", lead.id);
  const made = (after ?? []).map((r) => r.id).filter((id) => !had.has(id));
  if (made.length) await db.query("delete from proposals where id = any($1::uuid[])", [made]);
  await db.query(oldResult ? "update leads set data = jsonb_set(coalesce(data,'{}'::jsonb), '{result}', $2::jsonb) where id = $1" : "update leads set data = coalesce(data,'{}'::jsonb) - 'result' where id = $1",
    oldResult ? [lead.id, JSON.stringify(oldResult)] : [lead.id]);
  if (!oldResult) await db.query("update campaign_leads set stage = null, stage_at = null where lead_id = $1 and stage = 'won'", [lead.id]).catch(() => {});
  await db.end();
}
console.log(`screenshots: ${shots}`);
console.log(failed ? `\n${failed} check(s) failed` : "\nall proposal end-to-end checks passed");
process.exit(failed ? 1 : 0);
