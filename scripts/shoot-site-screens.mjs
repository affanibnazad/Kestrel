#!/usr/bin/env node
// Real App pictures for the home page (9 Dec 2026). STAGING ONLY, the staging test team, light theme, 1440 x 900.
//   npm run dev:staging   (in another terminal)
//   PW_CHANNEL=chrome node scripts/shoot-site-screens.mjs
// Business names, people's names, email addresses, phone numbers, web addresses, business logos and message text are
// blurred before each picture is taken. Always open every picture afterwards and check by eye that nothing is readable.
import path from "node:path";
import { chromium } from "playwright";

process.loadEnvFile(path.join(process.cwd(), ".env.staging.local"));
const BASE = process.env.SITE_BASE || "http://localhost:3333";
const OUT = path.join(process.cwd(), "public", "site");

// Parts of the App that show who a lead or a person is, or what they wrote.
const PRIVATE = [
  ".klead-biz-title", ".klead-biz-meta", ".klead-email-txt", ".klead-phone", ".klead-contact-item", ".klead-list img",
  ".rp-cname", ".rp-cbiz", ".rp-csnip", ".rp-tn", ".rp-ts", ".rp-msg", ".rp-trunc", ".rp-to", ".biz-av", ".rp-av",
  ".dr-head h2", ".dr-head img", ".dr-line a", ".dr-opp-obs", ".dr-opp-guesses", ".dr-opp-unknowns", ".dr-opp-next", ".dr-draft", ".dr-qc li",
  ".rp-mwrap.in .rp-mfoot",
  ".dr-opp-trigger", ".dr-opp-old", ".dr-opp-line span", ".dr-opp-src", ".dr-reason", ".dr-facts", ".dr-desc", ".dr-custom-draft",
];
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /\+?\d[\d ()-]{7,}\d/;
const DOMAIN = /\b[\w-]+\.(com|co|uk|io|net|org|test|app|dev|studio|agency|media)\b/i;

async function blur(page) {
  await page.addStyleTag({ content: `${PRIVATE.join(",")} { filter: blur(10px) !important; } [role=dialog].cookie, .cookie-banner { display: none !important; }` });
  // A second net: any other text that looks like an email address, a phone number or a web address.
  await page.evaluate(({ e, p, d }) => {
    const [re1, re2, re3] = [new RegExp(e), new RegExp(p), new RegExp(d, "i")];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const hits = [];
    while (walk.nextNode()) {
      const t = walk.currentNode.textContent ?? "";
      if (/kestrelleads\.com/i.test(t)) continue;   // Kestrel's own address is not private
      if (re1.test(t) || re2.test(t) || re3.test(t)) hits.push(walk.currentNode.parentElement);
    }
    hits.forEach((el) => el && el.style.setProperty("filter", "blur(10px)", "important"));
    // The signed-in account in the sidebar (the staging test account) is not shown either.
    for (const el of document.querySelectorAll("aside *, nav *")) {
      if (el.children.length === 0 && /staging|free access until/i.test(el.textContent ?? "")) el.style.setProperty("filter", "blur(10px)", "important");
    }
  }, { e: EMAIL.source, p: PHONE.source, d: DOMAIN.source });
  await page.locator("[role=dialog]").evaluateAll((els) => els.filter((x) => /privacy|cookie/i.test(x.textContent ?? "")).forEach((x) => x.remove()));
  await page.waitForTimeout(300);
}

const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" })).newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByRole("radio", { name: "Password" }).click();
  await page.getByLabel("Email or username").fill(process.env.STAGING_TEST_EMAIL ?? "");
  await page.getByLabel("Password", { exact: true }).fill(process.env.STAGING_TEST_PASSWORD ?? "");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => u.pathname.startsWith("/app"), { timeout: 30000 });

  const shots = [
    { file: "leads.jpg", view: "all" },
    { file: "campaigns.jpg", view: "campaigns" },
    { file: "replies.jpg", view: "inbox" },
    { file: "lead-panel.jpg", view: "good", open: ".klead-biz-title" },
  ];
  for (const s of shots) {
    await page.goto(`${BASE}/app?view=${s.view}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2500);
    if (s.open) { await page.locator(s.open).first().click(); await page.waitForTimeout(2500); }
    await blur(page);
    await page.screenshot({ path: path.join(OUT, s.file), type: "jpeg", quality: 85 });
    console.log(`saved public/site/${s.file}`);
  }
} finally {
  await browser.close();
}
