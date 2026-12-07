#!/usr/bin/env node
// Kestrel: publish a new Chrome extension build to the site (7 Dec 2026). Affan runs this himself, staging first:
//   node scripts/release-extension.mjs --staging ~/path/Kestrel-extension-2.9.5.zip --source affanibnazad/<repo>@<commit>
//   node scripts/release-extension.mjs           ~/path/Kestrel-extension-2.9.5.zip --source affanibnazad/<repo>@<commit>
// What it does:
//   1. reads manifest.json inside the zip and refuses if its version is not newer than src/lib/extension-release.json
//      (on --staging the same version may be uploaded again);
//   2. uploads the zip as Kestrel-extension-<version>.zip to the private "downloads" bucket (never overwrites a file);
//   3. on live only: writes version, date, size, SHA-256 and source commit into src/lib/extension-release.json.
//      Commit that file in a pull request; the site serves the new version after the next deploy, and refuses to
//      serve a stored zip whose SHA-256 does not match.
// Reads the Supabase access token from .supabase-token (like run-sql.mjs) and uses it only to fetch the project's
// service key for the upload. Never prints either.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, statSync } from "node:fs";

const isStaging = process.argv.includes("--staging");
const REF = isStaging ? "xjqtgvhnbyepfinqonzm" : "psocpxaphnfgbxpnkonk";
const args = process.argv.slice(2);
const zip = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--source");
const source = args[args.indexOf("--source") + 1];
const RELEASE = new URL("../src/lib/extension-release.json", import.meta.url);
const fail = (m) => { console.log(m); process.exit(1); };

if (!zip) fail("Say which zip: node scripts/release-extension.mjs [--staging] <zip> --source owner/repo@commit");
if (!args.includes("--source") || !/^[\w.-]+\/[\w.-]+@[0-9a-f]{7,40}$/.test(source ?? "")) fail("Say which source commit the zip was built from: --source owner/repo@commit");

// 1. version from the zip's own manifest.json (the top folder is usually Kestrel/).
let manifest;
try {
  const names = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).split("\n");
  const m = names.filter((n) => /(^|\/)manifest\.json$/.test(n)).sort((a, b) => a.length - b.length)[0];
  if (!m) fail("No manifest.json in the zip.");
  manifest = JSON.parse(execFileSync("unzip", ["-p", zip, m], { encoding: "utf8" }));
} catch (e) { fail(`Could not read the zip (${e.message}).`); }
const version = String(manifest.version ?? "");
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`manifest.json version "${version}" is not like 2.9.5.`);
const current = JSON.parse(readFileSync(RELEASE, "utf8"));
const cmp = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
if (!isStaging && cmp(version, current.version) <= 0) fail(`The zip is ${version}; the site already has ${current.version}. Raise the version in manifest.json and build again.`);

const bytes = readFileSync(zip);
const sha256 = createHash("sha256").update(bytes).digest("hex");
const size = statSync(zip).size;
const name = `Kestrel-extension-${version}.zip`;

// 2. upload with the project's service key (fetched with the access token; neither is printed).
let token = "";
try { token = readFileSync(new URL("../.supabase-token", import.meta.url), "utf8").trim(); } catch { fail("The file .supabase-token does not exist."); }
if (!/^sbp_[A-Za-z0-9]{40,}$/.test(token)) fail("The file .supabase-token should hold exactly one Supabase access token (starts with sbp_).");
const keysRes = await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`, { headers: { authorization: `Bearer ${token}` } });
if (!keysRes.ok) fail(`Supabase did not give the project keys (${keysRes.status}).`);
const keys = await keysRes.json();
const service = (keys.find((k) => k.type === "secret") ?? keys.find((k) => k.name === "service_role"))?.api_key;
if (!service) fail("No service key found for the project.");
const up = await fetch(`https://${REF}.supabase.co/storage/v1/object/downloads/${encodeURIComponent(name)}`, {
  method: "POST",
  headers: { authorization: `Bearer ${service}`, apikey: service, "content-type": "application/zip", "x-upsert": isStaging ? "true" : "false" },
  body: bytes,
});
if (!up.ok) {
  const t = (await up.text()).split(service).join("[key]").slice(0, 300);
  fail(/exists|Duplicate/i.test(t) ? `${name} is already in the live bucket. Releases are never overwritten: raise the version.` : `Upload refused (${up.status}): ${t}`);
}
console.log(`Uploaded ${name} (${size} bytes, sha256 ${sha256}) to ${isStaging ? "staging" : "live"}.`);

// 3. record the release (live only: the file describes what live serves).
if (!isStaging) {
  writeFileSync(RELEASE, JSON.stringify({ version, built: new Date().toISOString().slice(0, 10), size, sha256, source }, null, 2) + "\n");
  console.log("Updated src/lib/extension-release.json. Commit it in a pull request, then deploy.");
}
