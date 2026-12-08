#!/usr/bin/env node
// Build the extension zip from extension/ (7 Dec 2026): node scripts/pack-extension.mjs [--store]
// Output: Kestrel-extension-<manifest version>.zip in the repo root (git-ignored by /*.zip), with one top folder "Kestrel"
// like every zip shipped so far. Then publish it: node scripts/release-extension.mjs [--staging] <zip> --source affanibnazad/Kestrel@<commit>
//
// --store: Kestrel-extension-<version>-store.zip for the Chrome Web Store upload (Developer Dashboard → Package).
// The store refuses a "key" in manifest.json and wants manifest.json at the top of the zip, not inside a folder. So this
// build: has no top folder, drops "key" (the store gives the listing its own ID; put it in src/lib/site.ts EXTENSION.storeId),
// drops the localhost pages from externally_connectable (only kestrelleads.com may talk to store copies), and leaves out
// INSTALL.txt (Load unpacked steps). Store copies update themselves; the zip on the site stays for Developer mode.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const store = process.argv.includes("--store");
const { version } = JSON.parse(readFileSync(path.join(root, "extension", "manifest.json"), "utf8"));
const dirty = execFileSync("git", ["status", "--porcelain", "extension"], { cwd: root, encoding: "utf8" }).trim();
if (dirty) { console.log("extension/ has uncommitted changes. Commit them first, so the zip matches a commit."); process.exit(1); }
const tmp = mkdtempSync(path.join(tmpdir(), "kestrel-ext-"));
const skip = new Set(["README.md", ...(store ? ["INSTALL.txt"] : [])].map((f) => path.join(root, "extension", f)));
const top = path.join(tmp, "Kestrel");
cpSync(path.join(root, "extension"), top, { recursive: true, filter: (p) => !/\.DS_Store$/.test(p) && !skip.has(p) });
if (store) {
  const mf = path.join(top, "manifest.json");
  const m = JSON.parse(readFileSync(mf, "utf8"));
  delete m.key;
  if (m.externally_connectable?.matches) m.externally_connectable.matches = m.externally_connectable.matches.filter((u) => u.startsWith("https://"));
  writeFileSync(mf, `${JSON.stringify(m, null, 2)}\n`);
}
const out = path.join(root, `Kestrel-extension-${version}${store ? "-store" : ""}.zip`);
rmSync(out, { force: true });
execFileSync("zip", ["-q", "-r", "-X", out, store ? "." : "Kestrel"], { cwd: store ? top : tmp });
rmSync(tmp, { recursive: true, force: true });
const sha = createHash("sha256").update(readFileSync(out)).digest("hex");
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
console.log(`Built ${path.basename(out)} (${statSync(out).size} bytes, sha256 ${sha}) from commit ${commit.slice(0, 7)}.`);
if (store) console.log("Upload it in the Chrome Web Store Developer Dashboard (Package → Upload new package). See docs/CHROME_WEB_STORE.md.");
else console.log(`Publish: node scripts/release-extension.mjs --staging ${path.basename(out)} --source affanibnazad/Kestrel@${commit}`);
