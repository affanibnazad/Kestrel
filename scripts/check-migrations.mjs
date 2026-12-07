#!/usr/bin/env node
// CI migration guard (7 Dec 2026). Code deploys right after a merge, but migrations are run by hand
// (node scripts/run-sql.mjs, staging then live). This check stops a pull request from merging while the database
// it needs is not there yet. It reads supabase/applied-migrations.json, which run-sql.mjs updates by itself.
//
// Fails when:
//   1. a forward migration has no "live" entry in the manifest (it was never run on live: run it, commit the manifest);
//   2. a migration file changed after it ran (its SHA-256 differs from the one recorded): write a NEW migration instead;
//   3. a new migration is not named YYYYMMDDx_name.sql, or reuses a date+letter another migration already has;
//   4. the manifest names a file that does not exist, or a rollback file has no matching forward migration.
// Warns (does not fail) about old numbering problems that cannot be fixed without renaming files that already ran.
import { DATED, LEGACY, MANIFEST, fileHash, kindOf, listMigrations, readManifest } from "./migrations-lib.mjs";
import { existsSync } from "node:fs";

const errors = [];
const warnings = [];

if (!existsSync(MANIFEST)) {
  console.error("❌ supabase/applied-migrations.json is missing.");
  process.exit(1);
}
const manifest = readManifest();
const applied = manifest.applied ?? {};
const files = listMigrations();
const forward = files.filter((f) => kindOf(f) === "forward");

// 1 + 2: every forward migration ran on live, and no file changed after it ran.
for (const f of forward) {
  const rec = applied[f];
  const hash = fileHash(f);
  if (!rec?.live) {
    errors.push(`${f}: not recorded as run on live. Run it (staging first):\n` +
      `      node scripts/run-sql.mjs --staging supabase/migrations/${f}\n` +
      `      node scripts/run-sql.mjs supabase/migrations/${f}\n` +
      `    then commit supabase/applied-migrations.json in this pull request.`);
    continue;
  }
  for (const env of ["staging", "live"]) {
    const r = rec[env];
    if (r?.sha256 && r.sha256 !== hash) {
      errors.push(`${f}: changed after it ran on ${env} (${r.at}). A migration that ran must not be edited. Put the change in a new migration file.`);
    }
  }
}

// 3: naming and collisions. Old numbered files (001-089) are history; new files use the date scheme.
const keys = new Map();
for (const f of forward) {
  const d = f.match(DATED), l = f.match(LEGACY);
  const key = d ? d[1] : l ? l[1] : null;
  if (!key) { errors.push(`${f}: name must look like 20261207a_short_name.sql (date + letter, lower case).`); continue; }
  if (!keys.has(key)) keys.set(key, []);
  keys.get(key).push(f);
}
for (const [key, list] of keys) {
  if (list.length < 2) continue;
  const allLegacy = list.every((f) => LEGACY.test(f));
  const msg = `${key} is used by ${list.length} migrations: ${list.join(", ")}`;
  // Old collisions (079, 080, 083…) already ran; renaming them now would only confuse. New ones must not happen.
  if (allLegacy && list.every((f) => applied[f]?.baseline)) warnings.push(`${msg} (old, left as is; run order between them is unknown)`);
  else errors.push(`${msg}. Give the new one the next free letter for that day.`);
}
// New numbered migrations are not allowed any more.
for (const f of forward) {
  if (LEGACY.test(f) && !applied[f]?.baseline) errors.push(`${f}: numbered names ended at 089. Use 20261207a_short_name.sql.`);
}
// Gaps in the old numbering, so nobody hunts for a missing file again.
const nums = forward.map((f) => f.match(LEGACY)?.[1]).filter(Boolean).map(Number);
if (nums.length) {
  const max = Math.max(...nums);
  for (let n = 1; n <= max; n++) if (!nums.includes(n)) warnings.push(`${String(n).padStart(3, "0")}: no migration file with this number (gap in the old numbering).`);
}

// 4: manifest and rollbacks point at real files.
for (const f of Object.keys(applied)) if (!files.includes(f)) errors.push(`supabase/applied-migrations.json names ${f}, but there is no such file.`);
for (const f of files.filter((x) => kindOf(x) === "rollback" && /_rollback\.sql$/i.test(x))) {
  const base = f.replace(/_rollback\.sql$/i, ".sql");
  if (!files.includes(base)) errors.push(`${f}: no matching forward migration ${base}.`);
}

for (const w of warnings) console.log(`⚠️  ${w}`);
if (errors.length) {
  console.error(`\n❌ Migration guard: ${errors.length} problem(s)\n`);
  for (const e of errors) console.error(`  • ${e}\n`);
  process.exit(1);
}
console.log(`✓ Migration guard: ${forward.length} forward migrations, all recorded as run on live, none edited after running.`);
