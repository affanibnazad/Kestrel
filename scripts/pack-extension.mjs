#!/usr/bin/env node
// Build the extension zip from extension/ (7 Dec 2026): node scripts/pack-extension.mjs
// Output: Kestrel-extension-<manifest version>.zip in the repo root (git-ignored by /*.zip), with one top folder "Kestrel"
// like every zip shipped so far. Then publish it: node scripts/release-extension.mjs [--staging] <zip> --source affanibnazad/Kestrel@<commit>
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(path.join(root, "extension", "manifest.json"), "utf8"));
const dirty = execFileSync("git", ["status", "--porcelain", "extension"], { cwd: root, encoding: "utf8" }).trim();
if (dirty) { console.log("extension/ has uncommitted changes. Commit them first, so the zip matches a commit."); process.exit(1); }
const tmp = mkdtempSync(path.join(tmpdir(), "kestrel-ext-"));
cpSync(path.join(root, "extension"), path.join(tmp, "Kestrel"), { recursive: true, filter: (p) => !/\.DS_Store$/.test(p) && p !== path.join(root, "extension", "README.md") });
const out = path.join(root, `Kestrel-extension-${version}.zip`);
rmSync(out, { force: true });
execFileSync("zip", ["-q", "-r", "-X", out, "Kestrel"], { cwd: tmp });
rmSync(tmp, { recursive: true, force: true });
const sha = createHash("sha256").update(readFileSync(out)).digest("hex");
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
console.log(`Built ${path.basename(out)} (${statSync(out).size} bytes, sha256 ${sha}) from commit ${commit.slice(0, 7)}.`);
console.log(`Publish: node scripts/release-extension.mjs --staging ${path.basename(out)} --source affanibnazad/Kestrel@${commit}`);
