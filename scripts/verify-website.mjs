#!/usr/bin/env node
// The website is back at / (9 Dec 2026). Run against `npm run dev:staging` (http://localhost:3333), real staging sign-in.
//   node scripts/verify-website.mjs
// Logged out: / shows the home page with Sign in and Get started, no free trial, no made-up numbers, no sideways scroll on
// a phone; /app still asks for a login. Signed in (STAGING_TEST_EMAIL): / stays on the website and offers Open app.
import path from "node:path";
import { chromium } from "playwright";

process.loadEnvFile(path.join(process.cwd(), ".env.staging.local"));
const BASE = process.env.SITE_BASE || "http://localhost:3333";
let failed = 0;
let total = 0;
const check = (name, ok, extra = "") => { total++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!ok) failed++; };

// PW_CHANNEL=chrome uses the installed Google Chrome when Playwright's own browser is not downloaded.
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const res = await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  check("/ answers 200 and stays on /", res?.status() === 200 && new URL(page.url()).pathname === "/", page.url());
  const text = await page.locator("body").innerText();
  check("home page heading", /Find the right clients/.test(text));
  check("no free trial offered", !/free trial/i.test(text));
  check("no made-up numbers or sample leads in the page words", !/Northlight|Harbour Social|\b245\b/.test(text));
  check("Bring your own AI and Kestrel MCP listed", /Bring your own AI/.test(text) && /Kestrel MCP/.test(text));
  const header = page.locator("header.site-header");
  check("header Sign in goes to /login", await header.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href") === "/login");
  check("header Get started goes to /signup", await header.getByRole("link", { name: "Get started", exact: true }).getAttribute("href") === "/signup");
  // The lower pictures load as they scroll into view.
  const pics = "img.site-shot, .rtile-vis img";
  for (const img of await page.locator(pics).all()) { await img.scrollIntoViewIfNeeded(); }
  await page.waitForTimeout(1500);
  const shots = await page.locator(pics).evaluateAll((imgs) => imgs.map((i) => i.naturalWidth));
  check("the five app pictures load (title + four tiles)", shots.length === 5 && shots.every((w) => w > 0), JSON.stringify(shots));

  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  check("/app still asks for a login", new URL(page.url()).pathname === "/login", page.url());

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const p2 = await phone.newPage();
  await p2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  const wide = await p2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("phone: no sideways scroll", wide <= 0, `${wide}px`);
  await phone.close();

  // Sign in with the staging test account, then come back to the website.
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByRole("radio", { name: "Password" }).click();
  await page.getByLabel("Email or username").fill(process.env.STAGING_TEST_EMAIL ?? "");
  await page.getByLabel("Password", { exact: true }).fill(process.env.STAGING_TEST_PASSWORD ?? "");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => u.pathname.startsWith("/app"), { timeout: 30000 });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  check("signed in: / stays on the website", new URL(page.url()).pathname === "/", page.url());
  const open = page.locator("header.site-header").getByRole("link", { name: "Open app", exact: true });
  await open.waitFor({ timeout: 10000 }).catch(() => {});
  check("signed in: header offers Open app", (await open.count()) === 1 && (await open.getAttribute("href")) === "/app");
} finally {
  await browser.close();
}
console.log(`${total - failed}/${total} passed`);
process.exit(failed ? 1 : 0);
