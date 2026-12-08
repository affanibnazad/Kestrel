#!/usr/bin/env node
// No free trial for new teams (9 Dec 2026, migration 20261209a). STAGING ONLY, real database, no mocks.
//   PG_MODULE=~/.kestrel-tools/node_modules/pg/lib/index.js node scripts/verify-no-trial.mjs
// Uses the direct staging database line in .env.staging.local (refused unless it is the staging project).
// Every check runs inside one transaction that is rolled back, so nothing is left behind. Never prints a secret.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const STAGING = "xjqtgvhnbyepfinqonzm";
const pg = (await import(process.env.PG_MODULE || "pg")).default;
const raw = fs.readFileSync(path.join(process.cwd(), ".env.staging.local"), "utf8");
const dbLine = raw.split("\n").find((l) => l.trim().startsWith("postgresql://")) ?? "";
const m = dbLine.trim().match(/^postgresql:\/\/([^:]+):(.*)@([^@/]+):(\d+)\/(\w+)$/);
if (!m || !m[1].endsWith(STAGING)) throw new Error("No staging database line. Stopping.");
const db = new pg.Client({ user: m[1], password: m[2].replace(/^\[(.*)\]$/, "$1"), host: m[3], port: +m[4], database: m[5], ssl: { rejectUnauthorized: false } });
await db.connect();

let failed = 0;
let total = 0;
const check = (name, ok, extra = "") => { total++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!ok) failed++; };
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];

try {
  await db.query("begin");
  // An existing team still in its trial keeps its end date (the 15 live trial teams must not change).
  const before = await one("select id, trial_ends_at from teams where trial_ends_at > now() order by trial_ends_at desc limit 1");

  // A real sign-up: a new auth user fires the sign-up trigger, which makes the owner's team.
  const uid = crypto.randomUUID();
  const email = `verify-no-trial-${uid.slice(0, 8)}@example.com`;
  await db.query(
    `insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
     values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, $3, now(), now())`,
    [uid, email, JSON.stringify({ full_name: "Verify No Trial", company: "Verify No Trial", accept_terms: true })]);
  const team = await one("select t.id, t.trial_ends_at, t.created_at from teams t join members m on m.team_id = t.id where m.user_id = $1 and m.role = 'owner'", [uid]);
  check("sign-up makes a team", Boolean(team));
  if (team) {
    const gap = (new Date(team.trial_ends_at) - new Date(team.created_at)) / 1000;
    check("new team gets no trial time", gap <= 60, `trial ends ${Math.round(gap)} s after the team was made`);
    check("new team is not active before paying", (await one("select public.team_active($1) as a", [team.id])).a === false);
    await db.query("insert into access_grants (team_id, plan, ends_at) values ($1, 'pro', now() + interval '1 day')", [team.id]);
    check("an access code unlocks the new team", (await one("select public.team_active($1) as a", [team.id])).a === true);
  }

  if (before) {
    const after = await one("select trial_ends_at from teams where id = $1", [before.id]);
    check("an existing trial team keeps its end date", +new Date(after.trial_ends_at) === +new Date(before.trial_ends_at));
    check("an existing trial team is still active", (await one("select public.team_active($1) as a", [before.id])).a === true);
  } else {
    console.log("skip existing trial team checks (no team on trial in staging)");
  }
} finally {
  await db.query("rollback").catch(() => {});
  await db.end();
}
console.log(`${total - failed}/${total} passed`);
process.exit(failed ? 1 : 0);
