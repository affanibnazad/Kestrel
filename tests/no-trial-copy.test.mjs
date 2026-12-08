// No free trial for new sign-ups (Affan, 8 Dec 2026): nothing a new visitor reads may offer one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const PUBLIC = [
  "src/lib/site.ts", "src/lib/help.ts", "src/app/signup/page.tsx", "src/app/signup/form.tsx", "src/app/login/form.tsx",
  "src/app/pricing/page.tsx", "src/app/creators/terms/page.tsx", "src/components/site-header.tsx", "src/app/page.tsx",
  "src/app/app/home-view.tsx", "src/lib/ai-router/run.ts",
];
const TRIAL = /free trial|\d+-day trial|no card needed/i;

test("public copy offers no free trial", () => {
  for (const f of PUBLIC) assert.doesNotMatch(read(f), TRIAL, f);
});

test("pricing plan buttons say Get started and go to sign-up", () => {
  const src = read("src/app/pricing/page.tsx");
  assert.match(src, /href=\{`\/signup\?plan=\$\{p\.id\}`\}>Get started</);
});

test("AI says the team has no active plan", () => {
  assert.match(read("src/lib/ai-router/run.ts"), /"Your team has no active plan\. Choose a plan to keep using AI\."/);
});

test("the demo bar does not offer a free trial", () => {
  assert.doesNotMatch(read("src/app/app/shell.tsx"), /Start Free Trial/);
});

test("sign-up and the Plan page do not speak of a trial for a team with no plan", () => {
  assert.match(read("src/app/signup/form.tsx"), /<legend>Your plan<\/legend>/);
  assert.doesNotMatch(read("src/app/signup/form.tsx"), /after your trial/i);
  assert.match(read("src/app/app/shell.tsx"), /Your team has no active plan, so Kestrel is read-only\./);
  assert.doesNotMatch(read("src/app/app/shell.tsx"), /Your trial has ended/);
});

test("the home title band is the moving periwinkle gradient with white text, on a white website", () => {
  const css = read("src/app/globals.css");
  assert.match(read("src/components/gradient.tsx"), /const PALETTE = \["#7EA5DE", "#8BAEE2", "#D2E1F4", "#7FA6DD", "#E8EFFB"\];/);
  assert.match(css, /:root \.site \.home-hero h1,\n:root \.site \.page-hero h1,\n:root \.site \.cta-band h2 \{\n  color: #fff !important;/);
  assert.match(css, /:root \.site \{\n  --k-bg: #F7F7F7;/);
  assert.match(read("src/app/page.tsx"), /<SiteHeader onColor \/>/);
});

test("the home page pictures come from demo mode: no blur, no real customer data", () => {
  const page = read("src/app/page.tsx");
  assert.match(page, /scripts\/shoot-demo-screens\.mjs/);
  assert.doesNotMatch(page, /MacBook/);
  assert.match(read("scripts/shoot-demo-screens.mjs"), /demo=true/);
  assert.doesNotMatch(read("scripts/shoot-demo-screens.mjs"), /filter: blur/);
});

test("the sign-in side panel text is readable: no white text on the flat panel", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /\.auth-panel,\n\.auth-brand,\n\.auth-points span,\n\.auth-foot a \{\n  color: var\(--label\);\n\}/);
});
