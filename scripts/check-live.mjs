#!/usr/bin/env node
// Kestrel release process, step 5 (Affan, 4 Dec): after each deploy, check the live site from the outside.
// Read-only: plain GET requests to public pages. No sign-in, no database, no keys.
// node scripts/check-live.mjs [--url https://kestrelleads.com] [--css ow-ugrid,ow-steps]
//   --css: class names that must be in the live CSS (proves the new styles are deployed).
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (opt("url") || "https://kestrelleads.com").replace(/\/$/, "");
const CSS = (opt("css") || "").split(",").map((s) => s.trim()).filter(Boolean);

// Public pages load (200), the home page included (the website is back at /, 9 Dec 2026); signed-in pages send
// visitors to the login (307), never an error.
const PAGES = [["/", 200], ["/login", 200], ["/pricing", 200], ["/privacy", 200], ["/terms", 200], ["/app", 307], ["/lead-brain", 307]];
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"}  ${what}`); if (!ok) fails.push(what); };

for (const [path, want] of PAGES) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + path, { redirect: "manual" });
    const ms = Date.now() - t0;
    check(r.status === want && ms < 8000, `${path} → ${r.status} (want ${want}) in ${ms} ms`);
  } catch (e) {
    check(false, `${path} → no answer (${e instanceof Error ? e.message : e})`);
  }
}

if (CSS.length) {
  const html = await fetch(`${BASE}/login`).then((r) => r.text()).catch(() => "");
  const files = [...new Set(html.match(/\/_next\/static\/[^"']+\.css/g) ?? [])];
  const css = (await Promise.all(files.map((f) => fetch(BASE + f).then((r) => r.text()).catch(() => "")))).join("\n");
  for (const c of CSS) check(css.includes(`.${c}`), `live CSS has .${c}`);
}

console.log(fails.length ? `\n${fails.length} live check(s) FAILED` : "\nall live checks passed");
process.exit(fails.length ? 1 : 0);
