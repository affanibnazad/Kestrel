#!/usr/bin/env node
// Paddle discounts end-to-end check (8 Dec 2026, migration 20261208d). STAGING ONLY, real Paddle SANDBOX, no mocks.
//   node scripts/verify-paddle-discounts.mjs
// Needs the App running locally against staging (npm run dev with the staging .env.local) at E2E_BASE
// (default http://localhost:3124; anything but localhost is refused), and Paddle sandbox keys in staging Owner → Payments.
// 1. The staging admin (STAGING_ADMIN_EMAIL) makes a code offer (10% off Pro for 2 months) in Owner → Offers: Kestrel makes
//    it in Paddle. The creator offer is synced too.
// 2. The staging test user (STAGING_TEST_EMAIL, a team owner) adds the code, opens a Pro card checkout: Paddle's checkout
//    shows the lower price. Starter gets no discount.
// 3. The admin switches the offer off (archived in Paddle): the next checkout is full price. On again, then deleted.
// The staging database line in .env.staging.local only reads results and puts the team back (its offer code and the
// unpaid checkouts this run made). Screenshots go to E2E_SHOTS (default: the system temp folder). Never prints a secret.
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
const base = (process.env.E2E_BASE || "http://localhost:3124").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error("E2E_BASE must be a local address. Stopping.");
const shots = process.env.E2E_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "kestrel-paddle-e2e-"));
const brave = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";

const dbLine = raw.split("\n").find((l) => l.trim().startsWith("postgresql://")) ?? "";
const m = dbLine.trim().match(/^postgresql:\/\/([^:]+):(.*)@([^@/]+):(\d+)\/(\w+)$/);
if (!m || !m[1].endsWith(STAGING)) throw new Error("No staging database line. Stopping.");
const db = new pg.Client({ user: m[1], password: m[2].replace(/^\[(.*)\]$/, "$1"), host: m[3], port: +m[4], database: m[5], ssl: { rejectUnauthorized: false } });
await db.connect();

const me = createClient(url, env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), { auth: { persistSession: false } });
const { data: signed, error: signErr } = await me.auth.signInWithPassword({ email: env("STAGING_TEST_EMAIL"), password: String(process.env.STAGING_TEST_PASSWORD ?? "") });
if (signErr) throw new Error(`Sign-in failed: ${signErr.message}`);
const team = (await db.query("select t.id, t.offer_code from members m join teams t on t.id = m.team_id where m.user_id = $1 and m.role = 'owner' limit 1", [signed.user.id])).rows[0];
if (!team) throw new Error("The staging test user owns no team.");
const started = new Date();

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!ok) failed++; };
const code = `E2EPADDLE${Math.floor(Math.random() * 9000 + 1000)}`;
const browser = await chromium.launch({ headless: true, ...(fs.existsSync(brave) ? { executablePath: brave } : {}) });
let offerId = null;

async function login(ctx, email, password, next) {
  const p = await ctx.newPage();
  await p.goto(`${base}/login?next=${encodeURIComponent(next)}`);
  await p.getByRole("button", { name: "Reject all" }).click({ timeout: 4000 }).catch(() => {});
  await p.getByPlaceholder("you@company.com").fill(email);
  await p.locator('input[type="password"]').fill(password);
  await p.getByRole("button", { name: "Log in" }).click();
  await p.waitForURL(/\/app/, { timeout: 30000 });
  return p;
}
// Owner → Offers, through the App's own route with the admin's session.
const offers = (p, body) => p.evaluate(async (b) => {
  const r = await fetch("/api/owner/offers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}, body);
const offerRow = async () => (await db.query("select active, paddle_discount_id, paddle_error from offers where code = $1", [code])).rows[0];

// The owner starts a Pro or Starter card checkout: the same form POST the Plan page sends, with the owner's session.
// Kestrel answers with a redirect to Paddle's default payment link (?_ptxn=txn_…), which may be another Kestrel site;
// the checkout is opened on this local /pay page instead, where Paddle.js shows its price. Returns its visible text.
async function checkout(p, plan, shot) {
  const r = await p.context().request.post(`${base}/api/billing/checkout`, {
    form: { plan, provider: "paddle", months: "1" }, maxRedirects: 0, headers: { origin: base, "sec-fetch-site": "same-origin" },
  });
  const loc = r.headers().location ?? "";
  const txn = /[?&]_ptxn=(txn_[a-z0-9]+)/.exec(loc)?.[1];
  if (!txn) throw new Error(`No Paddle checkout for ${plan}: ${r.status()} ${loc.replace(/^https?:\/\/[^/]+/, "")}`);
  await p.goto(`${base}/pay?_ptxn=${txn}`);
  let text = "";
  for (let i = 0; i < 40 && !/\$\d/.test(text); i++) {
    await p.waitForTimeout(1000);
    const f = p.frames().find((x) => /paddle\.com/.test(x.url()));
    text = f ? await f.locator("body").innerText().catch(() => "") : "";
  }
  await p.screenshot({ path: path.join(shots, shot) });
  return { txn, text };
}

try {
  // 1. The admin makes the offer; Kestrel makes it in Paddle.
  const admin = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const a = await login(admin, env("STAGING_ADMIN_EMAIL"), String(process.env.STAGING_ADMIN_PASSWORD ?? ""), "/app?view=owner");
  const offer = { name: "E2E Paddle test", code, kind: "code", amount_type: "percent", amount: 10, duration: "repeating", months: 2, plans: ["pro"],
    starts_at: null, ends_at: null, max_uses: 5, active: true };
  const made = await offers(a, { action: "save", offer });
  let row = await offerRow();
  offerId = (await db.query("select id from offers where code = $1", [code])).rows[0]?.id ?? null;
  check("saving an offer makes it in Paddle", made.status === 200 && /ready in Paddle/.test(made.body.note ?? "") && /^dsc_/.test(row?.paddle_discount_id ?? "") && !row?.paddle_error,
    `${made.status} ${made.body.note || made.body.error || JSON.stringify(made.body)}`);
  const dsc = row?.paddle_discount_id;
  const creator = (await db.query("select id from offers where kind = 'creators' limit 1")).rows[0];
  if (creator) {
    const cs = await offers(a, { action: "sync", id: creator.id });
    const cr = (await db.query("select paddle_discount_id, paddle_error from offers where id = $1", [creator.id])).rows[0];
    check("the creator offer is made in Paddle", cs.status === 200 && /^dsc_/.test(cr?.paddle_discount_id ?? ""), cs.body.note || cs.body.error);
  }

  // 2. The team adds the code and pays for Pro: Paddle shows the discount.
  const add = await me.rpc("apply_offer_code", { code });
  check("the owner adds the code", !add.error, add.error?.message);
  const forPro = await me.rpc("checkout_paddle_discount", { plan: "pro" });
  check("Pro checkout gets the offer's Paddle discount", /^dsc_/.test(String(forPro.data)) && forPro.data === dsc, String(forPro.data ?? forPro.error?.message));
  const forStarter = await me.rpc("checkout_paddle_discount", { plan: "starter" });
  check("Starter checkout gets none (offer is Pro only)", forStarter.data == null, String(forStarter.data));

  const owner = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const o = await login(owner, env("STAGING_TEST_EMAIL"), String(process.env.STAGING_TEST_PASSWORD ?? ""), "/app?view=plan");
  const c1 = await checkout(o, "pro", "1-pro-with-discount.png");
  // Pro is $19.00 before tax; 10% off is a $1.90 discount line (Paddle adds VAT on top, so totals vary by country).
  check("Paddle checkout shows Pro $19.00 with a $1.90 discount", /\$19\.00/.test(c1.text) && /1\.90/.test(c1.text), c1.text.replace(/\s+/g, " ").slice(0, 300));
  const c2 = await checkout(o, "starter", "2-starter-full-price.png");
  check("Starter checkout has no discount ($9.00, no $0.90 line)", /\$9\.00/.test(c2.text) && !/0\.90/.test(c2.text), c2.text.replace(/\s+/g, " ").slice(0, 200));

  // 3. Off: archived in Paddle, full price. On again: the same discount is active again. Then deleted.
  const off = await offers(a, { action: "save", offer: { ...offer, id: offerId, active: false } });
  row = await offerRow();
  check("switching the offer off archives it in Paddle", off.status === 200 && /archived/.test(off.body.note ?? "") && row?.paddle_discount_id === dsc && !row?.paddle_error, off.body.note || off.body.error);
  check("an off offer gives no discount", (await me.rpc("checkout_paddle_discount", { plan: "pro" })).data == null);
  const c3 = await checkout(o, "pro", "3-pro-offer-off.png");
  check("Pro checkout has no discount when the offer is off", /\$19\.00/.test(c3.text) && !/1\.90/.test(c3.text), c3.text.replace(/\s+/g, " ").slice(0, 200));
  const on = await offers(a, { action: "save", offer: { ...offer, id: offerId, active: true } });
  row = await offerRow();
  check("switching it on again re-activates the same Paddle discount", on.status === 200 && /ready in Paddle/.test(on.body.note ?? "") && row?.paddle_discount_id === dsc && !row?.paddle_error, on.body.note || on.body.error);

  await a.goto(`${base}/app?view=owner&tab=offers`).catch(() => {});
  await a.waitForTimeout(4000);
  await a.screenshot({ path: path.join(shots, "4-owner-offers.png"), fullPage: true });
  const del = await offers(a, { action: "delete", id: offerId });
  check("deleting the offer archives it in Paddle", del.status === 200 && !(await offerRow()), del.body.note || del.body.error);
  if (del.status === 200) offerId = null;
  await owner.close(); await admin.close();
} catch (e) {
  check("run finished", false, String(e?.message ?? e).split("\n")[0]);
} finally {
  await browser.close();
  if (offerId) await db.query("delete from offers where id = $1", [offerId]).catch(() => {});
  await db.query("update teams set offer_code = $2 where id = $1", [team.id, team.offer_code]);
  await db.query("delete from payments where team_id = $1 and status = 'pending' and created_at >= $2", [team.id, started]).catch((e) => console.log(`note: unpaid checkouts not removed: ${e.message}`));
  await db.end();
}
console.log(`screenshots: ${shots}`);
console.log(failed ? `\n${failed} check(s) failed` : "\nall Paddle discount checks passed");
process.exit(failed ? 1 : 0);
