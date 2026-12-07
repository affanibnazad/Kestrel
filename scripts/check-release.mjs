#!/usr/bin/env node
// CI: the extension release data is complete and is the only place the extension file name comes from (7 Dec 2026).
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rel = JSON.parse(readFileSync(path.join(root, "src/lib/extension-release.json"), "utf8"));
const errors = [];

if (!/^\d+\.\d+\.\d+$/.test(rel.version ?? "")) errors.push(`version "${rel.version}" is not like 2.9.5`);
if (!/^\d{4}-\d{2}-\d{2}$/.test(rel.built ?? "") || Number.isNaN(Date.parse(rel.built))) errors.push(`built "${rel.built}" is not a date like 2026-12-07`);
if (!Number.isInteger(rel.size) || rel.size <= 0) errors.push(`size must be the zip's size in bytes`);
if (rel.sha256 !== null && !/^[0-9a-f]{64}$/.test(rel.sha256 ?? "")) errors.push(`sha256 must be null or 64 hex characters`);
if (rel.source !== null && !/^[\w.-]+\/[\w.-]+@[0-9a-f]{7,40}$/.test(rel.source ?? "")) errors.push(`source must be null or owner/repo@commit`);
// Releases after 2.9.4 must say what they are and where they came from.
const [ma, mi, pa] = rel.version.split(".").map(Number);
const after294 = ma > 2 || (ma === 2 && (mi > 9 || (mi === 9 && pa > 4)));
if (after294 && (!rel.sha256 || !rel.source)) errors.push(`${rel.version}: sha256 and source are required (use scripts/release-extension.mjs)`);

// No hard-coded extension zip names anywhere else in src/.
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|js|mjs)$/.test(f) ? [p] : [];
  });
}
for (const f of walk(path.join(root, "src"))) {
  if (f.endsWith(path.join("lib", "downloads.ts"))) continue;
  if (/Kestrel-extension-\d/.test(readFileSync(f, "utf8"))) errors.push(`${path.relative(root, f)}: hard-coded extension zip name; import DOWNLOADS from @/lib/downloads`);
}

if (errors.length) {
  console.error("❌ Extension release data:");
  for (const e of errors) console.error(`  • ${e}`);
  process.exit(1);
}
console.log(`✓ Extension release ${rel.version} (${rel.built}, ${rel.size} bytes, sha256 ${rel.sha256 ? "recorded" : "unknown"}, source ${rel.source ?? "unknown"})`);
