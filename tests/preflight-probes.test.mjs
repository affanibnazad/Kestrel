// The preflight's fallback probes call RPCs by argument name. A wrong name makes PostgREST answer "function not found",
// which the preflight reads as "migration not applied" (080b reported "no" while applied: p_id instead of p_job_id).
// This checks every probe's argument names against the newest definition of that function in supabase/migrations.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const script = fs.readFileSync(path.join(root, "scripts/staging-preflight.mjs"), "utf8");
const migDir = path.join(root, "supabase/migrations");
const migrations = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql") && !/rollback|BEFORE/i.test(f)).sort()
  .map((f) => fs.readFileSync(path.join(migDir, f), "utf8")).join("\n");

function params(fn) {
  const re = new RegExp(`create or replace function public\\.${fn}\\s*\\(([^)]*)\\)`, "gi");
  let last = null;
  for (const m of migrations.matchAll(re)) last = m[1];
  if (last === null) return null; // function from a migration that is not in this branch
  return last.split(",").map((p) => p.trim().split(/\s+/)[0]).filter(Boolean);
}

describe("Preflight probes use real argument names", () => {
  const calls = [...script.matchAll(/rpcCheck\("(\w+)",\s*\{([^}]*)\}/g)];
  it("finds the probes", () => assert.ok(calls.length >= 8, `found ${calls.length}`));
  for (const [, fn, body] of calls) {
    it(fn, () => {
      const have = params(fn);
      if (have === null) return;
      const used = [...body.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
      for (const u of used) assert.ok(have.includes(u), `${fn}: "${u}" is not a parameter (has: ${have.join(", ")})`);
    });
  }
});
