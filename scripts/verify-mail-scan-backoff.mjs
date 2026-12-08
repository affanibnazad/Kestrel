#!/usr/bin/env node
// Inbox read backoff check (8 Dec 2026, migration 20261208f). STAGING ONLY, real database, nothing kept.
//   node scripts/verify-mail-scan-backoff.mjs
// Takes one staging mailbox that has campaign sends in the last 30 days, sets its failure count and last read time
// inside a transaction, asks mail_scan_due() (the call the sending timer makes) whether it is due, and rolls everything
// back. Expected: after 1, 2, 3 failures the inbox waits 2, 4, 8 minutes, then at most 15. Never prints a secret.
import fs from "node:fs";
import path from "node:path";

const STAGING = "xjqtgvhnbyepfinqonzm";
const pg = (await import(process.env.PG_MODULE || "pg")).default;
const envPath = path.join(process.cwd(), ".env.staging.local");
const raw = fs.readFileSync(envPath, "utf8");
process.loadEnvFile(envPath);
const m = (raw.split("\n").find((l) => l.trim().startsWith("postgresql://")) ?? "").trim().match(/^postgresql:\/\/([^:]+):(.*)@([^@/]+):(\d+)\/(\w+)$/);
if (!m || !m[1].endsWith(STAGING)) throw new Error("No staging database line. Stopping.");
const db = new pg.Client({ user: m[1], password: m[2].replace(/^\[(.*)\]$/, "$1"), host: m[3], port: +m[4], database: m[5], ssl: { rejectUnauthorized: false } });
await db.connect();
const secret = String(process.env.MAIL_SERVER_SECRET ?? "").trim();

const box = (await db.query(`select m.id from mailboxes m where m.imap_host is not null
  and exists (select 1 from campaign_leads cl where cl.mailbox_id = m.id and cl.first_sent_at > now() - interval '30 days') limit 1`)).rows[0];
if (!box) { console.log("skip: no staging mailbox with sends in the last 30 days"); await db.end(); process.exit(0); }

let failed = 0;
await db.query("begin");
try {
  const due = async (fails, agoMin) => {
    await db.query("update mailboxes set status = 'ok', scan_failures = $2, scanned_at = now() - make_interval(mins => $3) where id = $1", [box.id, fails, agoMin]);
    await db.query("savepoint x");
    const r = (await db.query("select public.mail_scan_due($1, 8) as d", [secret])).rows[0].d.some((b) => b.id === box.id);
    await db.query("rollback to savepoint x");
    return r;
  };
  const cases = [[0, 1, true], [1, 1, false], [1, 3, true], [2, 3, false], [2, 5, true], [3, 7, false], [3, 9, true], [6, 14, false], [6, 16, true], [40, 14, false], [40, 16, true]];
  for (const [f, a, want] of cases) {
    const got = await due(f, a);
    console.log(`${got === want ? "ok  " : "FAIL"} ${f} failures, last read ${a} min ago: due ${got}`);
    if (got !== want) failed++;
  }
} finally {
  await db.query("rollback");
  await db.end();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall inbox backoff checks passed");
process.exit(failed ? 1 : 0);
