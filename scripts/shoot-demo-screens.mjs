#!/usr/bin/env node
// Website pictures of the App from DEMO MODE (Affan, 9 Dec 2026: clear sample data, no blur, profile pictures).
// Demo mode shows only made-up sample businesses and people (no real customer data), so nothing needs blurring.
//   KESTREL_ALLOW_DEMO=true npm run dev:staging   (in another terminal, local only)
//   PW_CHANNEL=chrome node scripts/shoot-demo-screens.mjs
// Before each picture: the demo notice bar, the Owner menu item and the "(example)" / "(Demo)" labels are hidden,
// sample web addresses end in .example.com (a reserved name that belongs to nobody), and the round letter avatars
// become drawn profile pictures (no photos of real people). Open every picture afterwards and check it by eye.
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.SITE_BASE || "http://localhost:3333";
const OUT = path.join(process.cwd(), "public", "site");

async function tidy(page) {
  await page.evaluate(() => {
    document.querySelectorAll(".demo-mode-band, [role=dialog]").forEach((d) => {
      if (d.classList.contains("demo-mode-band") || /cookie|privacy/i.test(d.textContent ?? "")) d.remove();
    });
    // Words that only make sense inside the demo.
    const fix = (t) => t
      .replace(/ \((example|Demo)\)/g, "")
      .replace(/([\w.-]+?)(-example)?\.test\b/g, "$1.example.com")
      .replace(/Cansaas/g, "Alex").replace(/Pro · trial 0 days/g, "Pro plan");
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) { const n = walk.currentNode; const t = fix(n.textContent ?? ""); if (t !== n.textContent) n.textContent = t; }
    document.querySelectorAll("input, textarea").forEach((i) => { if (i.value) i.value = fix(i.value); });
    // The Owner page is for Kestrel staff only.
    document.querySelectorAll("nav a, nav button, aside a, aside button").forEach((a) => { if ((a.textContent ?? "").trim() === "Owner") a.remove(); });

    // Drawn profile pictures: a soft background, a face, hair and shoulders, in a few friendly colour sets.
    const sets = [
      ["#DCE7F8", "#F2C9A5", "#3B2A20", "#376DBE"], ["#F6E3D3", "#E0AC84", "#1F1B18", "#2F7A6B"],
      ["#E7E0F7", "#C98E68", "#4A2E1F", "#8B5CF6"], ["#DFF1EA", "#F5D2B5", "#B6743A", "#D97706"],
      ["#F7DFE5", "#8D5A3E", "#151212", "#22314F"], ["#E3EEF6", "#EDC1A0", "#6B4A2E", "#0EA5A4"],
    ];
    const face = (i) => {
      const [bg, skin, hair, top] = sets[i % sets.length];
      const long = i % 2 === 1;
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' fill='${bg}'/>` +
        (long ? `<path d='M17 30c0-12 6-19 15-19s15 7 15 19v16H17z' fill='${hair}'/>` : "") +
        `<path d='M10 64c1-12 10-18 22-18s21 6 22 18z' fill='${top}'/><rect x='27' y='36' width='10' height='11' rx='4' fill='${skin}'/>` +
        `<ellipse cx='32' cy='28' rx='11' ry='12.5' fill='${skin}'/>` +
        `<path d='M20.5 27c0-9 5-14.5 11.5-14.5S43.5 18 43.5 27c-3-5-7-7.5-11.5-7.5S23.5 22 20.5 27z' fill='${hair}'/></svg>`;
      return `data:image/svg+xml,${encodeURIComponent(svg)}`;
    };
    let i = 0;
    document.querySelectorAll(".person-av, .rp-av .biz-av, .rp-av > span:not(.rp-ud), .klead-list .biz-av, .biz-av, .side .av, aside [class*=avatar]").forEach((el) => {
      if (el.querySelector("img") || el.closest(".rp-ud")) return;
      const r = el.getBoundingClientRect();
      if (r.width < 16 || r.width > 80) return;
      el.textContent = "";
      el.style.background = "none";
      el.style.overflow = "hidden";
      const img = document.createElement("img");
      img.src = face(i++);
      img.alt = "";
      img.style.cssText = "width:100%;height:100%;display:block;border-radius:9999px;object-fit:cover";
      el.appendChild(img);
    });
  });
  await page.waitForTimeout(400);
}

const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" })).newPage();
  const shots = [
    { file: "leads.jpg", view: "all" },
    { file: "campaigns.jpg", view: "campaigns" },
    { file: "replies.jpg", view: "inbox" },
    { file: "lead-panel.jpg", view: "good", open: ".klead-biz-title" },
  ];
  for (const s of shots) {
    await page.goto(`${BASE}/app?demo=true&view=${s.view}`, { waitUntil: "networkidle" });
    if (!new URL(page.url()).searchParams.get("demo")) throw new Error("Demo mode is off: start the server with KESTREL_ALLOW_DEMO=true");
    await page.waitForTimeout(2500);
    if (s.open) { await page.locator(s.open).first().click(); await page.waitForTimeout(2500); }
    await tidy(page);
    await page.screenshot({ path: path.join(OUT, s.file), type: "jpeg", quality: 88 });
    console.log(`saved public/site/${s.file}`);
  }
} finally {
  await browser.close();
}
