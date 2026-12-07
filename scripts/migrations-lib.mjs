// Shared by scripts/check-migrations.mjs (CI) and scripts/run-sql.mjs (Affan, by hand).
// The manifest supabase/applied-migrations.json records which migration files have been run on staging and live,
// with the SHA-256 of the exact file that ran. CI compares it with supabase/migrations/ (7 Dec 2026).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");
export const MANIFEST = path.join(ROOT, "supabase", "applied-migrations.json");

// New migrations since 23 Nov 2026 are named by date: 20261207a_short_name.sql (letter = order within the day).
export const DATED = /^(\d{8}[a-z])_[a-z0-9_]+\.sql$/;
export const LEGACY = /^(\d{3})_[a-z0-9_]+\.sql$/i;

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// forward = a migration that changes the database; rollback = undoes one; snapshot = a "before" copy kept for reference.
export function kindOf(file) {
  if (/_rollback\.sql$/i.test(file) || /^rollback_/i.test(file)) return "rollback";
  if (/_BEFORE\.sql$/.test(file)) return "snapshot";
  return "forward";
}

export function listMigrations() {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
}

export function fileHash(file) {
  return sha256(readFileSync(path.join(MIGRATIONS_DIR, file)));
}

export function readManifest() {
  if (!existsSync(MANIFEST)) return { applied: {} };
  return JSON.parse(readFileSync(MANIFEST, "utf8"));
}

export function writeManifest(m) {
  const applied = Object.fromEntries(Object.entries(m.applied).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(MANIFEST, JSON.stringify({ ...m, applied }, null, 2) + "\n");
}

// Called by run-sql.mjs after Supabase answered OK. Returns the relative name it recorded, or null if the file is not a migration.
export function recordRun(fileArg, env, now = new Date()) {
  const abs = path.resolve(fileArg);
  if (path.dirname(abs) !== MIGRATIONS_DIR) return null;
  const file = path.basename(abs);
  if (kindOf(file) !== "forward") return null;
  const m = readManifest();
  const entry = m.applied[file] ?? {};
  entry[env] = { at: now.toISOString().slice(0, 10), sha256: fileHash(file) };
  m.applied[file] = entry;
  writeManifest(m);
  return file;
}
