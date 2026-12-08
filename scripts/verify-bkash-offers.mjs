#!/usr/bin/env node
// bKash discounts + reminder emails end-to-end check (8 Dec 2026, migration 20261208e). STAGING ONLY, real data, no mocks.
//   node scripts/verify-bkash-offers.mjs
// Needs the App running locally against staging (npm run dev with the staging .env.local) at E2E_BASE
// (default http://localhost:3125; anything but localhost is refused) for the reminders part.
// 1. The staging admin (STAGING_ADMIN_EMAIL) makes code offers with the same database call Owner → Offers uses.
// 2. The staging test user (STAGING_TEST_EMAIL, a team owner on trial) adds each code and starts bKash payments
//    (billing_begin, the same call the Plan page's bKash button makes): the amounts must follow the offer rules.
// 3. One payment is recorded as paid with bkash_paid(), the database call the bKash callback makes after bKash says
//    Completed (staging has no bKash keys, so bKash itself is not called). Then "for N months" counts those months.
// 4. Reminders: the team's bKash plan is moved to end in 6 days, then in 20 hours; /api/billing/reminders sends one real
//    email through Resend to the test user each time, and never twice for the same period.
// Everything this run made is removed at the end and the team is put back. Never prints a secret.
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const STAGING = "xjqtgvhnbyepfinqonzm";
const pg = (await import(process.env.PG_MODULE || "pg")).default;
const envPath = path.join(process.cwd(), ".env.staging.local");
const raw = fs.readFileSync(envPath, "utf8");
process.loadEnvFile(envPath);
const env = (k) => String(process.env[k] ?? "").trim();
const url = env("NEXT_PUBLIC_SUPABASE_URL");
if (!url.includes(STAGING)) throw new Error("Not the staging project. Stopping.");
const base = (process.env.E2E_BASE || "http://localhost:3125").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error("E2E_BASE must be a local address. Stopping.");
const secret = env("MAIL_SERVER_SECRET");

const dbLine = raw.split("\n").find((l) => l.trim().startsWith("postgresql://")) ?? "";
const m = dbLine.trim().match(/^postgresql:\/\/([^:]+):(.*)@([^@/]+):(\d+)\/(\w+)$/);
if (!m || !m[1].endsWith(STAGING)) throw new Error("No staging database line. Stopping.");
const db = new pg.Client({ user: m[1], password: m[2].replace(/^\[(.*)\]$/, "$1"), host: m[3], port: +m[4], database: m[5], ssl: { rejectUnauthorized: false } });
await db.connect();

const client = async (email, password) => {
  const c = createClient(url, env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed: ${error.message}`);
  return { c, id: data.user.id };
};
const me = await client(env("STAGING_TEST_EMAIL"), String(process.env.STAGING_TEST_PASSWORD ?? ""));
const admin = await client(env("STAGING_ADMIN_EMAIL"), String(process.env.STAGING_ADMIN_PASSWORD ?? ""));
const team = (await db.query(
  "select t.id, t.offer_code, t.plan, t.chosen_plan, t.paid_until, t.billing_status, t.billing_portal from members m join teams t on t.id = m.team_id where m.user_id = $1 and m.role = 'owner' order by m.joined_at limit 1",
  [me.id])).rows[0];
if (!team) throw new Error("The staging test user owns no team.");
if ((await db.query("select 1 from subscriptions where team_id = $1", [team.id])).rowCount) throw new Error("The test team already has a subscription; this check needs a team on trial. Stopping.");
const started = new Date();

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!ok) failed++; };
const tag = Math.floor(Math.random() * 9000 + 1000);
const offerIds = [];
const trx = `E2EBK${tag}X`;

async function saveOffer(o) {
  const { data, error } = await admin.c.rpc("offer_save", {
    o_id: o.id ?? null, o_name: o.name, o_code: o.code, o_kind: "code", o_amount_type: o.amount_type, o_amount: o.amount,
    o_duration: o.duration, o_months: o.months ?? null, o_plans: o.plans ?? [], o_starts_at: null, o_ends_at: null,
    o_max_uses: o.max_uses ?? null, o_active: true,
  });
  if (error) throw new Error(`offer_save: ${error.message}`);
  if (!o.id) offerIds.push(String(data));
  return String(data);
}
async function pay(plan, months) {
  const { data, error } = await me.c.rpc("billing_begin", { p_plan: plan, p_provider: "bkash", p_months: months });
  if (error) throw new Error(`billing_begin ${plan} ${months}: ${error.message}`);
  const row = (await db.query("select amount_minor, usd_cents, offer_id, discount_months, discount_minor from payments where id = $1", [data.payment_id])).rows[0];
  return { ...data, row };
}
const useCode = async (code) => { const r = await me.c.rpc("apply_offer_code", { code }); if (r.error) throw new Error(`apply_offer_code: ${r.error.message}`); };
async function reminders(key = secret) {
  const r = await fetch(`${base}/api/billing/reminders`, { method: "POST", headers: { "x-kestrel-secret": key, "content-type": "application/json" }, body: "{}" });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const sent = async () => (await db.query("select kind from billing_reminders where team_id = $1 order by sent_at", [team.id])).rows.map((x) => x.kind);

try {
  // A. 10% off Pro for 2 months.
  const codeA = `E2EBKA${tag}`;
  const a = await saveOffer({ name: "E2E bKash 2 months", code: codeA, amount_type: "percent", amount: 10, duration: "repeating", months: 2, plans: ["pro"] });
  await useCode(codeA);
  const s1 = await pay("starter", 1);
  check("Starter (offer is Pro only) is full price", s1.amount_minor === 99900 && s1.row.offer_id === null && s1.row.discount_minor === 0, `${s1.amount_minor}`);
  const p3 = await pay("pro", 3);
  // 3 months 5,799 taka: 2 of the 3 months get 10% off = 386.60 taka off.
  check("Pro 3 months: 10% off 2 of the 3 months", p3.amount_minor === 541240 && p3.row.discount_months === 2 && p3.row.discount_minor === 38660 && p3.row.offer_id === a,
    `${p3.amount_minor} months ${p3.row.discount_months}`);
  check("its US dollar value is lowered too", p3.row.usd_cents === Math.round(4753 * 541240 / 579900), `${p3.row.usd_cents}`);
  check("the bKash button gets the lower amount", p3.amount_minor === p3.row.amount_minor && p3.full_minor === 579900 && p3.discount_minor === 38660);

  // bKash says Completed: the callback's database call records it (amount must match the lower one).
  const wrong = await me.c.rpc("bkash_paid", { server_secret: secret, p_payment: p3.payment_id, p_ref: null, p_trx: `${trx}W`, p_amount_minor: 579900, p_raw: {} });
  check("a full-price amount is refused for a discounted payment", Boolean(wrong.error), wrong.error?.message?.slice(0, 60));
  const paid = await me.c.rpc("bkash_paid", { server_secret: secret, p_payment: p3.payment_id, p_ref: null, p_trx: trx, p_amount_minor: 541240, p_raw: {} });
  check("the discounted payment is recorded as paid", !paid.error && /^paid/.test(String(paid.data)), paid.error?.message ?? String(paid.data));
  const t1 = (await db.query("select billing_status from teams where id = $1", [team.id])).rows[0];
  check("the team now shows a prepaid bKash plan", t1.billing_status === "prepaid", t1.billing_status);

  const p12 = await pay("pro", 12);
  check("Pro 12 months later: the 2 months are used up, full price", p12.amount_minor === 1999000 && p12.row.discount_months === 0 && p12.row.offer_id === null, `${p12.amount_minor}`);

  // Max teams counts bKash payers now: with a limit of 1, this prepaid team fills it for any other team.
  await saveOffer({ id: a, name: "E2E bKash 2 months", code: codeA, amount_type: "percent", amount: 10, duration: "repeating", months: 2, plans: ["pro"], max_uses: 1 });
  const full = (await db.query("select public.offer_live(o) as live from offers o where id = $1", [a])).rows[0].live;
  check("a bKash-paying team counts toward max teams", full === false);

  // B. First payment only: 50% off one month of the first pack.
  const codeB = `E2EBKB${tag}`;
  await saveOffer({ name: "E2E bKash once", code: codeB, amount_type: "percent", amount: 50, duration: "once" });
  await useCode(codeB);
  const b12 = await pay("pro", 12);
  check("first payment only: 50% off 1 of 12 months", b12.amount_minor === 1999000 - 83292 && b12.row.discount_months === 1, `${b12.amount_minor}`);

  // C. $5 off forever, turned into taka at the plan's own rate.
  const codeC = `E2EBKC${tag}`;
  await saveOffer({ name: "E2E bKash fixed", code: codeC, amount_type: "fixed", amount: 500, duration: "forever" });
  await useCode(codeC);
  const c1 = await pay("starter", 1);
  check("$5 off Starter 1 month = 609.89 taka off", c1.amount_minor === 99900 - 60989 && c1.row.discount_months === 1, `${c1.amount_minor}`);
  const c3 = await pay("starter", 3);
  // $5 is 500 × 289,900 / 2,376 paisa a month (610.06 taka), for all 3 months, rounded once to whole paisa.
  check("$5 off every month of Starter 3 months", c3.amount_minor === 289900 - Math.round(3 * 500 * 289900 / 2376), `${c3.amount_minor}`);

  // D. Reminder emails (real email through Resend to the test user).
  check("the reminders job refuses a wrong secret", (await reminders("x".repeat(40))).status === 401);
  const end7 = new Date(Date.now() + 6 * 86400e3 - 3600e3);
  await db.query("update subscriptions set current_period_end = $2, cancel_at = $2 where team_id = $1", [team.id, end7]);
  const r1 = await reminders();
  if (r1.status === 503 && r1.body.error === "no mail key") {
    // Staging has no Resend key: no email can go out. The job must still find the team and record nothing, so the
    // reminder is tried again the next day.
    check("7 days before: the job finds the team", r1.body.due >= 1, JSON.stringify(r1.body));
    check("with no mail key nothing is recorded as sent (tried again next day)", (await sent()).length === 0);
    const end1 = new Date(Date.now() + 20 * 3600e3);
    await db.query("update subscriptions set current_period_end = $2, cancel_at = $2 where team_id = $1", [team.id, end1]);
    const due = (await db.query("select public.billing_reminders_due($1) as d", [secret])).rows[0].d.filter((x) => x.team_id === team.id);
    check("1 day before: the team is due a 1-day reminder", due.length === 1 && due[0].kind === "1d" && due[0].email === env("STAGING_TEST_EMAIL"));
    await db.query("select public.billing_reminder_sent($1, $2, $3, '1d', $4)", [secret, team.id, due[0].period_end, due[0].email]);
    const again = (await db.query("select public.billing_reminders_due($1) as d", [secret])).rows[0].d.filter((x) => x.team_id === team.id);
    check("once recorded, it is not due again for this period", again.length === 0);
    console.log("skip real email: staging has no Resend key (Owner → Keys), so no email was sent");
  } else {
    check("7 days before: one email is sent", r1.status === 200 && r1.body.sent >= 1 && (await sent()).join() === "7d", `${r1.status} ${JSON.stringify(r1.body)}`);
    const r2 = await reminders();
    check("the next run sends it no second time", r2.status === 200 && (await sent()).join() === "7d", JSON.stringify(r2.body));
    const end1 = new Date(Date.now() + 20 * 3600e3);
    await db.query("update subscriptions set current_period_end = $2, cancel_at = $2 where team_id = $1", [team.id, end1]);
    const r3 = await reminders();
    check("1 day before: one more email is sent", r3.status === 200 && (await sent()).filter((k) => k === "1d").length === 1, JSON.stringify(r3.body));
    const r4 = await reminders();
    check("and no second 1-day email", r4.status === 200 && (await sent()).filter((k) => k === "1d").length === 1, JSON.stringify(r4.body));
  }
} catch (e) {
  check("run finished", false, String(e?.message ?? e).split("\n")[0]);
} finally {
  // Put the team back exactly as it was.
  await db.query("delete from billing_reminders where team_id = $1", [team.id]).catch(() => {});
  await db.query("delete from billing_events where provider = 'bkash' and event_id like $1", [`E2EBK${tag}%`]).catch(() => {});
  await db.query("delete from commissions where invoice_id in (select 'bkash:' || id::text from payments where team_id = $1 and created_at >= $2)", [team.id, started]).catch(() => {});
  await db.query("delete from payments where team_id = $1 and created_at >= $2", [team.id, started]).catch((e) => console.log(`note: payments not removed: ${e.message}`));
  await db.query("delete from subscriptions where team_id = $1", [team.id]).catch(() => {});
  await db.query("update teams set offer_code = $2, plan = $3, chosen_plan = $4, paid_until = $5, billing_status = $6, billing_portal = $7 where id = $1",
    [team.id, team.offer_code, team.plan, team.chosen_plan, team.paid_until, team.billing_status, team.billing_portal]);
  for (const id of offerIds) await db.query("delete from offers where id = $1", [id]).catch(() => {});
  await db.end();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall bKash offer and reminder checks passed");
process.exit(failed ? 1 : 0);
