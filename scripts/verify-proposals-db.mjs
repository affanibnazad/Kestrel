#!/usr/bin/env node
// Proposals database check (8 Dec 2026, migrations 20261208a, b and g). STAGING ONLY, real data, no mocks.
//   node scripts/verify-proposals-db.mjs        (reads .env.staging.local)
// Signs in as the staging test user (STAGING_TEST_EMAIL / STAGING_TEST_PASSWORD) and works on one of that team's leads;
// a signed-out client plays the customer. A direct staging database connection (the postgresql:// line in
// .env.staging.local, refused unless it is the staging project) only picks another team's lead for the cross-team check,
// reads the lead's saved result, and puts everything back at the end. Prints pass/fail per check, never a secret.
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const STAGING = "xjqtgvhnbyepfinqonzm";
// pg is not a project dependency: set PG_MODULE to a folder's node_modules/pg/lib/index.js if "pg" is not installed.
const pg = (await import(process.env.PG_MODULE || "pg")).default;
const envPath = path.join(process.cwd(), ".env.staging.local");
const raw = fs.readFileSync(envPath, "utf8");
process.loadEnvFile(envPath);
const env = (k) => String(process.env[k] ?? "").trim();
const url = env("NEXT_PUBLIC_SUPABASE_URL");
if (!url.includes(STAGING)) throw new Error("Not the staging project. Stopping.");
const key = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

const dbLine = raw.split("\n").find((l) => l.trim().startsWith("postgresql://")) ?? "";
const m = dbLine.trim().match(/^postgresql:\/\/([^:]+):(.*)@([^@/]+):(\d+)\/(\w+)$/);
if (!m || !m[1].endsWith(STAGING)) throw new Error("No staging database line. Stopping.");
const db = new pg.Client({ user: m[1], password: m[2].replace(/^\[(.*)\]$/, "$1"), host: m[3], port: +m[4], database: m[5], ssl: { rejectUnauthorized: false } });
await db.connect();

const me = createClient(url, key, { auth: { persistSession: false } });
const anon = createClient(url, key, { auth: { persistSession: false } });
const { error: signErr } = await me.auth.signInWithPassword({ email: env("STAGING_TEST_EMAIL"), password: String(process.env.STAGING_TEST_PASSWORD ?? "") });
if (signErr) throw new Error(`Sign-in failed: ${signErr.message}`);

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!ok) failed++; };
const errOf = (r) => (r.error ? r.error.message : "");

const { data: leads } = await me.from("leads").select("id,team_id,name,data").order("created_at", { ascending: false }).limit(1);
const lead = leads?.[0];
if (!lead) throw new Error("The staging test team has no leads.");
const oldResult = lead.data?.result ?? null;
const other = (await db.query("select id from leads where team_id <> $1 limit 1", [lead.team_id])).rows[0];
const made = [];
const fields = (over = {}) => ({ p_id: null, p_lead: lead.id, p_service: null, p_title: "Website refresh", p_problem: "Old site", p_plan: "New site",
  p_deliverables: ["Home page", "Booking form"], p_timeline: "2 weeks", p_price: null, p_currency: "USD", ...over });

try {
  const a = await me.rpc("save_proposal", fields());
  check("save a draft", !a.error && typeof a.data === "string", errOf(a));
  const id = a.data; made.push(id);
  check("unknown token shows nothing", (await anon.rpc("proposal_public", { p_token: "0".repeat(64) })).data == null);
  const noPrice = await me.rpc("send_proposal", { p_id: id });
  check("send without a price is refused", /price/i.test(errOf(noPrice)), errOf(noPrice));
  check("save with a price", !(await me.rpc("save_proposal", fields({ p_id: id, p_price: 1200 }))).error);
  const sent = await me.rpc("send_proposal", { p_id: id });
  const token = sent.data;
  check("send gives a 64-hex token", /^[0-9a-f]{64}$/.test(String(token)), errOf(sent));
  const pub = await anon.rpc("proposal_public", { p_token: token });
  check("signed-out client sees the proposal", pub.data?.title === "Website refresh" && Number(pub.data?.price) === 1200 && pub.data?.status === "sent", errOf(pub));
  check("public view has no lead email or ids", pub.data && !("email" in pub.data) && !("lead_id" in pub.data) && !("team_id" in pub.data));
  const seen = pub.data?.version;
  check("public view has a version", /^[0-9a-f]{32}$/.test(String(seen)));
  await me.rpc("save_proposal", fields({ p_id: id, p_title: "Website refresh v2", p_price: 1300 }));
  const pub2 = await anon.rpc("proposal_public", { p_token: token });
  check("edit after sending shows on the link", pub2.data?.title === "Website refresh v2" && pub2.data?.version !== seen);
  const stale = await anon.rpc("accept_proposal", { p_token: token, p_name: "Test Client", p_version: seen });
  check("accepting an older version is refused as changed", stale.data?.ok === false && stale.data?.status === "changed", errOf(stale) || JSON.stringify(stale.data));
  await me.rpc("save_proposal", fields({ p_id: id, p_title: "Website refresh v2", p_price: 1200 }));
  const now = (await anon.rpc("proposal_public", { p_token: token })).data?.version;
  check("a too-short name is refused", /name/i.test(errOf(await anon.rpc("accept_proposal", { p_token: token, p_name: "A", p_version: now }))));
  const acc = await anon.rpc("accept_proposal", { p_token: token, p_name: "Test Client", p_version: now });
  check("client accepts", acc.data?.ok === true, errOf(acc) || JSON.stringify(acc.data));
  const res = (await db.query("select data->'result' as r from leads where id = $1", [lead.id])).rows[0]?.r;
  check("lead is Won with the price", res?.stage === "won" && Number(res?.value) === 1200 && res?.currency === "USD", JSON.stringify(res));

  // The team's email when a client accepts (20261208g): only with the server secret, once per proposal.
  const secret = env("MAIL_SERVER_SECRET");
  check("the accept alert needs the server secret", !!(await anon.rpc("proposal_accept_alert", { server_secret: "x".repeat(40), p_token: token })).error);
  const alert = await anon.rpc("proposal_accept_alert", { server_secret: secret, p_token: token });
  check("the accept alert goes to the person who made it", alert.data?.email === env("STAGING_TEST_EMAIL") && alert.data?.accepted_name === "Test Client"
    && Number(alert.data?.price) === 1200 && alert.data?.title === "Website refresh v2", errOf(alert) || JSON.stringify({ ...alert.data, email: alert.data?.email ? "(set)" : null }));
  check("the accept alert is given only once", (await anon.rpc("proposal_accept_alert", { server_secret: secret, p_token: token })).data == null);
  const again = await anon.rpc("accept_proposal", { p_token: token, p_name: "Someone Else", p_version: now });
  check("second accept does not count", again.data?.ok === false && again.data?.status === "accepted", JSON.stringify(again.data));
  check("accepted shows who accepted", (await anon.rpc("proposal_public", { p_token: token })).data?.accepted_name === "Test Client");
  check("accepted proposal is locked", /accepted/i.test(errOf(await me.rpc("save_proposal", fields({ p_id: id, p_price: 1 })))));
  check("accepted proposal cannot be withdrawn", !!(await me.rpc("withdraw_proposal", { p_id: id })).error);

  const b = await me.rpc("save_proposal", fields({ p_price: 500 })); made.push(b.data);
  const t2 = (await me.rpc("send_proposal", { p_id: b.data })).data;
  const noPriceSent = await me.rpc("save_proposal", fields({ p_id: b.data, p_price: null }));
  check("a sent proposal cannot lose its price", /price/i.test(errOf(noPriceSent)), errOf(noPriceSent) || "saved with no price");
  check("withdraw a sent proposal", !(await me.rpc("withdraw_proposal", { p_id: b.data })).error);
  const w = (await anon.rpc("proposal_public", { p_token: t2 })).data;
  check("withdrawn link says it is gone", w?.status === "withdrawn" && !w?.title, JSON.stringify(w));
  check("no accept alert for a withdrawn proposal", (await anon.rpc("proposal_accept_alert", { server_secret: env("MAIL_SERVER_SECRET"), p_token: t2 })).data == null);
  check("withdrawn cannot be accepted", (await anon.rpc("accept_proposal", { p_token: t2, p_name: "Test Client", p_version: "x" })).data?.ok === false);

  if (other) check("another team's lead is refused", !!(await me.rpc("save_proposal", fields({ p_lead: other.id }))).error);
  else console.log("skip another team's lead (no other team on staging)");
  check("signed-out client cannot read the table", ((await anon.from("proposals").select("id")).data ?? []).length === 0);
  check("signed-out client cannot save", !!(await anon.rpc("save_proposal", fields())).error);
} finally {
  if (made.length) await db.query("delete from proposals where id = any($1::uuid[])", [made.filter(Boolean)]);
  await db.query(oldResult ? "update leads set data = jsonb_set(coalesce(data,'{}'::jsonb), '{result}', $2::jsonb) where id = $1" : "update leads set data = coalesce(data,'{}'::jsonb) - 'result' where id = $1",
    oldResult ? [lead.id, JSON.stringify(oldResult)] : [lead.id]);
  await db.query("update campaign_leads set stage = null, stage_at = null where lead_id = $1 and stage = 'won'", [lead.id]).catch(() => {});
  await db.end();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall proposal database checks passed");
process.exit(failed ? 1 : 0);
