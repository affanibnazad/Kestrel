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
