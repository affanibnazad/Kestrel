#!/usr/bin/env node
// End-to-end on STAGING (7 Dec 2026): sign in → send a real campaign email → the lead replies → the reply shows in Replies.
// Runs in CI (.github/workflows/e2e-staging.yml) against a locally started production build of this branch, and by hand:
//   APP_URL=http://localhost:3333 node scripts/e2e-staging-reply.mjs   (env from .env.staging.local when present)
//
// Real path, no mocks:
//   1. Sign in as the staging test user (Supabase password sign-in, the session goes into the browser as cookies,
//      same as the other scripts/verify-*.mjs; the login page itself only offers magic link and Google).
//   2. Put one campaign lead (to E2E_LEAD_EMAIL, a mailbox CI controls) in the "CI end-to-end" campaign of the
//      test user's team, due now. Seeding uses the STAGING service key: campaign_leads has no insert grant for users,
//      and the UI path (sequence → test send → QC → start) is too long to be a reliable smoke test.
//   3. Call this build's /api/mail/tick with the staging mail server secret: the app sends the email through the team's
//      own mailbox (SMTP), exactly as in production.
//   4. Wait for the email in the lead mailbox (IMAP), reply to it from there (SMTP).
//   5. Call /api/mail/tick again until the app's IMAP scan records the reply (mail_replies).
//   6. Open /app?view=inbox in the signed-in browser and wait for the reply's unique token on screen.
//   7. Clean up: stop the campaign lead (kept for the record; the campaign stays paused between runs).
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { createBrowserClient } from "@supabase/ssr";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";

const envPath = path.join(process.cwd(), ".env.staging.local");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const STAGING_REF = "xjqtgvhnbyepfinqonzm";
const env = (k, d = "") => String(process.env[k] ?? d).trim();
const BASE_URL = env("APP_URL", "http://localhost:3333");
const SUPABASE_URL = env("NEXT_PUBLIC_SUPABASE_URL");
const PUBLIC_KEY = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const SERVICE_KEY = env("STAGING_SUPABASE_SERVICE_ROLE_KEY");
const MAIL_SECRET = env("MAIL_SERVER_SECRET");
const USER_EMAIL = env("STAGING_TEST_EMAIL");
const USER_PASSWORD = String(process.env.STAGING_TEST_PASSWORD ?? "");
const MAILBOX_EMAIL = env("E2E_MAILBOX_EMAIL"); // optional: which team mailbox sends; default = first ready one with IMAP
const LEAD = {
  email: env("E2E_LEAD_EMAIL").toLowerCase(),
  user: env("E2E_LEAD_USERNAME") || env("E2E_LEAD_EMAIL"),
  password: String(process.env.E2E_LEAD_PASSWORD ?? ""),
  imapHost: env("E2E_LEAD_IMAP_HOST", "imap.gmail.com"),
  imapPort: Number(env("E2E_LEAD_IMAP_PORT", "993")),
  smtpHost: env("E2E_LEAD_SMTP_HOST", "smtp.gmail.com"),
  smtpPort: Number(env("E2E_LEAD_SMTP_PORT", "465")),
};
const CAMPAIGN_NAME = "CI end-to-end";
const SEND_WAIT_MS = 4 * 60_000, REPLY_WAIT_MS = 6 * 60_000;

const missing = Object.entries({ NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLIC_KEY,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, MAIL_SERVER_SECRET: MAIL_SECRET, STAGING_TEST_EMAIL: USER_EMAIL,
  STAGING_TEST_PASSWORD: USER_PASSWORD, E2E_LEAD_EMAIL: LEAD.email, E2E_LEAD_PASSWORD: LEAD.password }).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) { console.error(`❌ Missing: ${missing.join(", ")}`); process.exit(1); }
// Hard stop: this script writes to the database and sends email. It must never point at live.
if (new URL(SUPABASE_URL).hostname !== `${STAGING_REF}.supabase.co`) { console.error("❌ NEXT_PUBLIC_SUPABASE_URL is not the staging project. Refusing."); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (n, m) => console.log(`\n[${n}] ${m}`);
const ok = (m) => console.log(`  ✓ ${m}`);
class Stop extends Error {}
const die = (m) => { console.error(`  ❌ ${m}`); throw new Stop(m); };
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const token = `kestrel-e2e-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
let campaignLeadId = null, teamId = null, browser = null;

async function tick() {
  const r = await fetch(`${BASE_URL}/api/mail/tick`, { method: "POST", headers: { "x-kestrel-secret": MAIL_SECRET } });
  if (r.status === 401) die("/api/mail/tick refused the mail server secret (MAIL_SERVER_SECRET does not match staging).");
  if (!r.ok) console.log(`  … tick answered ${r.status}`);
}

async function withImap(fn) {
  const c = new ImapFlow({ host: LEAD.imapHost, port: LEAD.imapPort, secure: true, auth: { user: LEAD.user, pass: LEAD.password }, logger: false });
  await c.connect();
  try { return await fn(c); } finally { await c.logout().catch(() => {}); }
}

async function main() {
  console.log(`Kestrel staging e2e · app ${BASE_URL} · run ${token}`);

  step(1, "Sign in as the staging test user");
  const jar = {};
  const sb = createBrowserClient(SUPABASE_URL, PUBLIC_KEY, { cookies: {
    getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
    setAll: (c) => c.forEach(({ name, value }) => { jar[name] = value; }),
  } });
  const { data: auth, error: authErr } = await sb.auth.signInWithPassword({ email: USER_EMAIL, password: USER_PASSWORD });
  if (authErr || !auth.session) die(`sign-in failed: ${authErr?.message ?? "no session"}`);
  browser = await chromium.launch({ headless: true });
  const host = new URL(BASE_URL).hostname;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies(Object.entries(jar).map(([name, value]) => ({ name, value, domain: host, path: "/", httpOnly: false, secure: false, sameSite: "Lax" })));
  const page = await ctx.newPage();
  await page.addInitScript(() => { try { localStorage.setItem("kestrel-consent", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "2026-12-07T00:00:00Z" })); } catch { /* private mode */ } });
  const res = await page.goto(`${BASE_URL}/app`, { waitUntil: "domcontentloaded" });
  if (!res || new URL(page.url()).pathname.startsWith("/login")) die("/app sent the signed-in user to /login");
  ok(`signed in, /app answered ${res.status()}`);

  step(2, "Seed one due campaign email to the lead mailbox");
  const { data: mem } = await admin.from("members").select("team_id").eq("user_id", auth.user.id).limit(1).maybeSingle();
  if (!mem) die("the test user is in no team");
  const team = mem.team_id;
  teamId = team;
  let q = admin.from("mailboxes").select("id,email,status,imap_host").eq("team_id", team).eq("status", "ok").not("imap_host", "is", null);
  if (MAILBOX_EMAIL) q = q.eq("email", MAILBOX_EMAIL);
  const { data: boxes } = await q.order("created_at").limit(1);
  const box = boxes?.[0];
  if (!box) die(`no ready mailbox with IMAP in the test team${MAILBOX_EMAIL ? ` named ${MAILBOX_EMAIL}` : ""}`);
  ok(`sending mailbox ${box.email}`);

  // Safety: a tick sends every due email on staging, not only ours. Refuse if anything else is due.
  const { data: others } = await admin.from("campaign_leads").select("id,to_email,campaigns!inner(status,name)")
    .eq("status", "active").lte("next_at", new Date().toISOString()).eq("campaigns.status", "running").neq("campaigns.name", CAMPAIGN_NAME).limit(5);
  if (others?.length) die(`staging has ${others.length}+ other due campaign emails (e.g. to ${others[0].to_email}); a tick would send them too. Pause those campaigns first.`);

  const camp = { team_id: team, name: CAMPAIGN_NAME, mailbox_ids: [box.id], status: "running", time_zone: "UTC", window_start: 0, window_end: 24,
    weekdays_only: false, lead_time_zone: false, track_opens: false, verify_emails: false };
  const { data: c, error: cErr } = await admin.from("campaigns").upsert(camp, { onConflict: "team_id,name" }).select("id").single();
  if (cErr) die(`campaign: ${cErr.message}`);
  // Earlier runs: stop anything still open to this lead so mail_inbox_report matches only this run's email.
  await admin.from("campaign_leads").update({ status: "stopped", next_at: null }).eq("team_id", team).eq("to_email", LEAD.email).eq("status", "active");
  const steps = [{ day: 0, subject: `Kestrel CI check ${token}`, body: `Automated Kestrel staging check ${token}.\n\nNot interested? Just reply no.` }];
  const { data: cl, error: clErr } = await admin.from("campaign_leads").insert({ campaign_id: c.id, team_id: team, mailbox_id: box.id, to_email: LEAD.email,
    lead_name: "Kestrel CI", steps, next_step: 0, next_at: new Date(Date.now() - 60_000).toISOString(), status: "active" }).select("id").maybeSingle();
  if (clErr) die(`campaign lead: ${clErr.message}`);
  if (!cl) die("campaign lead was skipped by a trigger (email_steps_problem?)");
  campaignLeadId = cl.id;
  await admin.from("mailboxes").update({ next_send_at: null }).eq("id", box.id);
  ok(`campaign lead ${cl.id} due now`);

  step(3, "Send through the app (/api/mail/tick → team mailbox SMTP)");
  let sent = null;
  for (const start = Date.now(); Date.now() - start < SEND_WAIT_MS; await sleep(15_000)) {
    await tick();
    const { data: row } = await admin.from("campaign_leads").select("status,first_sent_at,last_error").eq("id", cl.id).single();
    if (row.first_sent_at) { sent = row; break; }
    if (["failed", "blocked", "stopped"].includes(row.status)) die(`the app did not send: status ${row.status}${row.last_error ? `, ${row.last_error}` : ""}`);
  }
  if (!sent) die("the app did not send within 4 minutes (check the mailbox's status, daily limit and next_send_at)");
  ok(`sent at ${sent.first_sent_at}`);

  step(4, "Lead mailbox receives it and replies");
  let original = null;
  for (const start = Date.now(); !original && Date.now() - start < SEND_WAIT_MS; await sleep(10_000)) {
    original = await withImap(async (imap) => {
      for (const folder of ["INBOX", "[Gmail]/Spam"]) {
        const lock = await imap.getMailboxLock(folder).catch(() => null);
        if (!lock) continue;
        try {
          const uids = await imap.search({ subject: token }, { uid: true });
          if (uids?.length) {
            const msg = await imap.fetchOne(String(uids.at(-1)), { envelope: true }, { uid: true });
            return { folder, messageId: msg.envelope.messageId, subject: msg.envelope.subject };
          }
        } finally { lock.release(); }
      }
      return null;
    });
  }
  if (!original) die("the email did not arrive in the lead mailbox within 4 minutes");
  ok(`arrived in ${original.folder}${original.folder !== "INBOX" ? " (⚠ spam: staging mailbox deliverability)" : ""}`);
  const smtp = nodemailer.createTransport({ host: LEAD.smtpHost, port: LEAD.smtpPort, secure: LEAD.smtpPort === 465, auth: { user: LEAD.user, pass: LEAD.password } });
  await smtp.sendMail({ from: LEAD.email, to: box.email, subject: `Re: ${original.subject}`, inReplyTo: original.messageId, references: original.messageId,
    text: `Thanks, interested. Reply token ${token}.` });
  smtp.close();
  ok(`replied to ${box.email}`);

  step(5, "App reads the reply (/api/mail/tick → IMAP scan)");
  let reply = null;
  for (const start = Date.now(); Date.now() - start < REPLY_WAIT_MS; await sleep(20_000)) {
    await admin.from("mailboxes").update({ scanned_at: null }).eq("id", box.id); // scan this box on the next tick, not in 50 s
    await tick();
    const { data } = await admin.from("mail_replies").select("id,kind,snippet").eq("campaign_lead_id", cl.id).limit(1);
    if (data?.length) { reply = data[0]; break; }
  }
  if (!reply) die("the reply was not recorded within 6 minutes (mail_replies is empty for this campaign lead)");
  if (reply.kind !== "reply") die(`the reply was recorded as "${reply.kind}", not "reply"`);
  ok(`recorded reply ${reply.id}`);

  step(6, "Reply shows in Replies (signed-in browser)");
  await page.goto(`${BASE_URL}/app?view=inbox`, { waitUntil: "domcontentloaded" });
  try {
    await page.getByText(token, { exact: false }).first().waitFor({ state: "visible", timeout: 45_000 });
  } catch {
    await page.screenshot({ path: "e2e-replies-failure.png", fullPage: true }).catch(() => {});
    die("the reply is in the database but not on the Replies page (screenshot: e2e-replies-failure.png)");
  }
  ok("reply visible in Replies");
  console.log("\n✅ Staging e2e passed: sign in → send → reply → Replies.");
}

let failed = false;
try { await main(); } catch (e) { failed = true; if (!(e instanceof Stop)) console.error("  ❌ Unexpected error:", e); }
finally {
  if (campaignLeadId) await admin.from("campaign_leads").update({ status: "stopped", next_at: null }).eq("id", campaignLeadId).eq("status", "active");
  if (teamId) await admin.from("campaigns").update({ status: "paused" }).eq("team_id", teamId).eq("name", CAMPAIGN_NAME);
  await browser?.close();
}
process.exit(failed ? 1 : 0);
