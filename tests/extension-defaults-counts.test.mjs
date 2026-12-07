import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

// Extension 2.10.1: job words for any business (core/sources.js) and website/email counts in search progress.
const require = createRequire(import.meta.url);
globalThis.btoa ??= (s) => Buffer.from(s, "binary").toString("base64");
require("../extension/core/sources.js");
const S = globalThis.QuarrySources;
const L = require("../extension/core/lib.js");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("default job words", () => {
  it("match common agency roles, not only video", () => {
    const re = S.jobWords("");
    for (const t of ["Marketing Manager", "Social Media Executive", "Web Developer", "Graphic Designer", "SEO Specialist", "Video Editor", "Sales Executive"]) assert.ok(re.test(t), t);
    assert.ok(!re.test("Warehouse Operative"));
  });
  it("the old video words still exist for workspaces that used them", () => {
    const re = S.jobWords(S.VIDEO_JOB_WORDS);
    assert.ok(re.test("Videographer"));
    assert.ok(!re.test("Marketing Manager"));
  });
  it("careers pages find non-video roles that match the words", () => {
    const html = "<h3>Senior Web Developer</h3><li>Marketing Coordinator</li><a>Office cleaner</a>";
    assert.deepEqual(S.careersJobs(html, "https://x.example/careers", "").map((j) => j.title), ["Senior Web Developer", "Marketing Coordinator"]);
  });
  it("Companies House presets are appended only (saved choices are positions)", () => {
    assert.equal(S.CH_PRESETS[0][0], "Advertising and marketing agencies");
    assert.equal(S.CH_PRESETS[19][0], "Artists and content creators");
    assert.ok(S.CH_PRESETS.length >= 31);
    for (const [, codes] of S.CH_PRESETS) assert.match(codes, /^\d{5}(,\d{5})*$/);
  });
  it("no video-only wording is left in the hiring check", () => {
    const ui = read("extension/ui/console.js") + read("extension/ui/console.html");
    assert.doesNotMatch(ui, /hiring video people|Hiring video"|open video jobs/i);
  });
});

describe("progress quality counts", () => {
  it("mergeCoverage keeps the larger website and email counts", () => {
    const out = L.mergeCoverage({ k: { status: "done", saved: 5, withWebsite: 4, withEmail: 1, at: 2 } }, { k: { status: "done", saved: 6, withWebsite: 3, withEmail: 2, at: 1 } });
    assert.equal(out.k.withWebsite, 4);
    assert.equal(out.k.withEmail, 2);
    assert.equal(out.k.saved, 6);
  });
  it("the extension sends with_website and with_email, and the migration accepts them", () => {
    assert.match(read("extension/core/cloud.js"), /with_website: Number\(rec\.withWebsite\) \|\| 0, with_email: Number\(rec\.withEmail\) \|\| 0/);
    const sql = read("supabase/migrations/20261207b_progress_quality.sql");
    assert.match(sql, /add column if not exists with_website integer/);
    assert.match(sql, /x\(key text, status text, found integer, saved integer, with_website integer, with_email integer, at timestamptz\)/);
  });
  it("the App page still loads before the migration runs (selects *)", () => {
    assert.match(read("src/app/app/shell.tsx"), /from\("progress"\)\.select\("\*"\)/);
  });
});
