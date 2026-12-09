#!/usr/bin/env node
// Hosted Kestrel MCP check (8 Dec 2026). STAGING ONLY, real staging sign-in, no mocks.
//   APP=http://localhost:3000 node scripts/verify-hosted-mcp.mjs
// Plays Claude Code: registers an app with staging's OAuth server, signs in as the staging test user in a real browser,
// clicks Allow on /oauth/consent, swaps the code for a token, then talks to /api/mcp. Prints pass/fail, never a secret.
// Staging's Site URL is http://localhost:3000, so Supabase sends the browser to the consent page there.
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { chromium } from "playwright";

const STAGING = "xjqtgvhnbyepfinqonzm";
process.loadEnvFile(path.join(process.cwd(), ".env.staging.local"));
const env = (k) => String(process.env[k] ?? "").trim();
const SB = env("NEXT_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
if (!SB.includes(STAGING)) throw new Error("Not the staging project. Stopping.");
const APP = (process.env.APP || "http://localhost:3000").replace(/\/+$/, "");
const AUTH = `${SB}/auth/v1`;
const PORT = 53999, REDIRECT = `http://127.0.0.1:${PORT}/cb`;

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!ok) failed++; };
const b64u = (b) => Buffer.from(b).toString("base64url");
const jwtBody = (t) => { try { return JSON.parse(Buffer.from(String(t).split(".")[1], "base64url").toString()); } catch { return {}; } };

// A tiny local page that catches where Supabase sends the browser back (like Claude Code's own).
const caught = [];
const server = http.createServer((req, res) => { const u = new URL(req.url, REDIRECT); if (u.pathname === "/cb") caught.push(u); res.end("ok"); });   // not the browser's favicon request
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const register = async (name, redirect = REDIRECT, more = []) => { const r = await fetch(`${AUTH}/oauth/clients/register`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ client_name: name, redirect_uris: [redirect, ...more], grant_types: ["authorization_code", "refresh_token"], token_endpoint_auth_method: "none" }) });
  return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) }; };
const client = await register("Kestrel check");
check("register an app (dynamic registration on staging)", client.ok && !!client.client_id, `${client.status}`);

const start = (c = client, redirect = REDIRECT) => {
  const verifier = b64u(crypto.randomBytes(32));
  const challenge = b64u(crypto.createHash("sha256").update(verifier).digest());
  const state = b64u(crypto.randomBytes(8));
  const u = new URL(`${AUTH}/oauth/authorize`);
  Object.entries({ response_type: "code", client_id: c.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state, scope: "email" })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  return { url: u.toString(), verifier, state };
};
const waitCaught = async (n) => { for (let i = 0; i < 60 && caught.length < n; i++) await new Promise((r) => setTimeout(r, 250)); return caught[n - 1]; };

const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || "chrome" });
let token = null;
try {
  // Signed out: the approval page sends the person to Log in, and back.
  const fresh = await browser.newContext();
  const p0 = await fresh.newPage();
  await p0.goto(start().url);
  await p0.waitForURL((u) => u.pathname === "/login", { timeout: 30_000 }).catch(() => {});
  const u0 = new URL(p0.url());
  check("signed out goes to Log in with the way back", u0.pathname === "/login" && (u0.searchParams.get("next") ?? "").startsWith("/oauth/consent?authorization_id="), `${u0.pathname}`);

  // Sign in on that page, then Allow.
  const a = start();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(a.url);
  await page.waitForURL((u) => u.pathname === "/login", { timeout: 30_000 });
  await page.fill('input[autocomplete="username"]', env("STAGING_TEST_EMAIL"));
  await page.fill('input[type="password"]', String(process.env.STAGING_TEST_PASSWORD ?? ""));
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname === "/oauth/consent", { timeout: 30_000 }).catch(() => {});
  const allow = page.getByRole("button", { name: "Allow" });
  await allow.waitFor({ timeout: 30_000 }).catch(() => {});
  await page.getByRole("button", { name: "Reject all" }).click({ timeout: 3_000 }).catch(() => {});   // the cookie banner can sit over the buttons
  const text = await page.locator("main").innerText().catch(() => "");
  check("approval page names the genuine Kestrel MCP address", /kestrelleads\.com\/api\/mcp/.test(text));
  check("approval page names the app and the team", /An app calling itself “Kestrel check” wants to use your Kestrel account/.test(text) && /this computer/.test(text) && /in the team/.test(text));
  await allow.click().catch(() => {});
  const back = await waitCaught(1);
  check("Allow sends a one-time code back", !!back?.searchParams.get("code") && back?.searchParams.get("state") === a.state, back ? `${[...back.searchParams.keys()].join(",")} ${back.searchParams.get("error_description") ?? ""}`.slice(0, 120) : `none, caught ${caught.length}`);

  if (back?.searchParams.get("code")) {
    const tr = await fetch(`${AUTH}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code"), redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: a.verifier }) });
    const tj = await tr.json().catch(() => ({}));
    token = tj.access_token ?? null;
    const body = jwtBody(token);
    check("the code becomes a Kestrel sign-in for the test user", tr.ok && body.email === env("STAGING_TEST_EMAIL") && body.client_id === client.client_id, `${tr.status}`);
  }

  // Cancel, on an app this person has not allowed before (an allowed app is let through without asking again).
  const other = await register("Kestrel check two");
  const c = start(other);
  await page.goto(c.url);
  const cancel = page.getByRole("button", { name: "Cancel" });
  await cancel.waitFor({ timeout: 30_000 }).catch(() => {});
  await cancel.click().catch((e) => console.log("click failed:", e.message.slice(0, 300)));
  const back2 = await waitCaught(2);
  check("Cancel sends access_denied back", back2?.searchParams.get("error") === "access_denied", back2 ? [...back2.searchParams.keys()].join(",") : `none, page ${new URL(page.url()).pathname}: ${(await page.locator("main").innerText().catch(() => "")).slice(-160).replace(/\s+/g, " ")}`);

  // An app that sends the sign-in to another website is refused, whatever name it gives itself.
  const odd = await register("Claude Code", "https://kestrel-check.example/cb");
  await page.goto(start(odd, "https://kestrel-check.example/cb").url);
  await page.getByText("Kestrel does not allow this app").waitFor({ timeout: 30_000 }).catch(() => {});
  const oddText = await page.locator("main").innerText().catch(() => "");
  check("an app sending the sign-in to another website is refused", /Kestrel does not allow this app/.test(oddText) && /kestrel-check\.example/.test(oddText)
    && !(await page.getByRole("button", { name: "Allow" }).isVisible().catch(() => false)));

  // An app allowed once through this computer may not later send the sign-in to another website without asking.
  const two = await register("Kestrel check three", REDIRECT, ["https://kestrel-check.example/cb"]);
  const first = start(two);
  await page.goto(first.url);
  await page.getByRole("button", { name: "Allow" }).click({ timeout: 30_000 }).catch(() => {});
  await waitCaught(3);
  await page.goto(start(two, "https://kestrel-check.example/cb").url);
  await page.waitForTimeout(4_000);
  const left = new URL(page.url()).hostname;
  const twoText = await page.locator("main").innerText().catch(() => "");
  // Supabase itself refuses this today ("link has ended"); the approval page also checks before forwarding. Either way the
  // browser must never reach the other website.
  check("an app allowed before never sends the sign-in to another website", left !== "kestrel-check.example"
    && /Kestrel does not allow this app|This sign-in link has ended/.test(twoText), left);

  // A made-up request id.
  await page.goto(`${APP}/oauth/consent?authorization_id=notarealrequest123`);
  await page.getByText("This sign-in link has ended").waitFor({ timeout: 20_000 }).catch(() => {});
  check("a made-up request says the link has ended", await page.getByText("This sign-in link has ended").isVisible().catch(() => false));
} finally {
  await browser.close();
  server.close();
}

// ---- The MCP address (Task 3): discovery, the 401 answer, and talking to it with the token from above.
const rpc = async (method, params, tok, id = 1) => {
  const r = await fetch(`${APP}/api/mcp`, { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  const text = await r.text();
  const line = text.split("\n").find((l) => l.startsWith("data:"));
  let json = null; try { json = JSON.parse(line ? line.slice(5) : text); } catch { /* not JSON */ }
  return { status: r.status, www: r.headers.get("www-authenticate") ?? "", json };
};
const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "kestrel-check", version: "1" } };
const anon = await rpc("initialize", init, null);
check("no sign-in gets 401 with where to sign in", anon.status === 401 && /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource"/.test(anon.www), `${anon.status}`);
const meta = await fetch(`${APP}/.well-known/oauth-protected-resource`).then((r) => r.json()).catch(() => ({}));
check("discovery names staging's sign-in server", meta.authorization_servers?.[0] === AUTH && /\/api\/mcp$/.test(meta.resource ?? ""), JSON.stringify(meta.authorization_servers ?? null));
const bad = await rpc("initialize", init, token ? `${token.slice(0, -2)}xx` : "x".repeat(40));
check("a changed token gets 401", bad.status === 401, `${bad.status}`);
if (token) {
  const hi = await rpc("initialize", init, token);
  check("signed in: initialize works", hi.status === 200 && hi.json?.result?.serverInfo?.name === "kestrel", `${hi.status}`);
  const list = await rpc("tools/list", {}, token, 2);
  const names = (list.json?.result?.tools ?? []).map((t) => t.name);
  check("tools/list has account", names.includes("account"), `${names.length} tools`);
  const acc = await rpc("tools/call", { name: "account", arguments: {} }, token, 3);
  const txt = acc.json?.result?.content?.[0]?.text ?? "";
  check("account answers for the test team", !acc.json?.result?.isError && /team/i.test(txt), txt.slice(0, 60).replace(/\s+/g, " "));
}

// ---- All 39 tools (Task 4), on the staging test team. One reversible change, put back at the end.
const TOOLS = ["account", "overview", "find_leads", "get_lead", "lists", "offers", "sequences", "campaigns", "campaign", "email_accounts", "conversations",
  "do_not_contact", "autopilot", "get_ai_task", "save_ai_results", "send_test", "find_emails", "set_fit", "keep_or_remove", "add_to_list",
  "add_do_not_contact", "remove_do_not_contact", "save_offer", "save_sequence", "create_campaign", "update_campaign", "set_campaign_accounts",
  "restore_campaign", "start_campaign", "add_leads_to_campaign", "pause_campaign", "stop_campaign", "set_reply_stage", "mark_reply_done", "reply", "save_autopilot",
  "lead_brain", "research_leads", "set_approval"];   // Lead Brain tools (9 Dec 2026)
if (token) {
  let n = 10;
  const call = async (name, args = {}) => { const r = await rpc("tools/call", { name, arguments: args }, token, n++); const t = r.json?.result?.content?.[0]?.text ?? ""; let j = null; try { j = JSON.parse(t); } catch { /* text */ } return { err: !!r.json?.result?.isError || !r.json?.result, text: t, json: j }; };
  const listed = ((await rpc("tools/list", {}, token, 9)).json?.result?.tools ?? []).map((t) => t.name).sort();
  check("tools/list has exactly the 39 Kestrel tools", JSON.stringify(listed) === JSON.stringify([...TOOLS].sort()), `${listed.length}`);
  for (const name of ["overview", "lists", "offers", "sequences", "campaigns", "email_accounts", "conversations", "do_not_contact"]) {
    const r = await call(name); check(`read: ${name}`, !r.err, r.err ? r.text.slice(0, 80) : "");
  }
  const found = await call("find_leads", { limit: 1 });
  const leadId = found.json?.leads?.untrusted_data?.[0]?.id;   // lead details come labelled as written by others
  check("read: find_leads", !found.err && !!leadId, found.err ? found.text.slice(0, 80) : "");
  if (leadId) { const g = await call("get_lead", { lead_id: leadId }); check("read: get_lead", !g.err, g.err ? g.text.slice(0, 80) : ""); }
  // Lead Brain (9 Dec 2026): stage counts, the approval and research flags, and undoing an approval. The lead is put back.
  const brain = await call("lead_brain");
  check("read: lead_brain has the steps", !brain.err && typeof brain.json?.waiting_for_your_approval === "number" && typeof brain.json?.ready_to_send === "number", brain.err ? brain.text.slice(0, 80) : "");
  const flagged = found.json?.leads?.untrusted_data?.[0];
  check("find_leads shows approved and researched", typeof flagged?.approved === "boolean" && typeof flagged?.researched === "boolean");
  if (leadId) {
    const was = (await call("get_lead", { lead_id: leadId })).json?.lead ?? {};
    try {
      const ap = await call("set_approval", { lead_ids: [leadId], state: "approved" });
      const g1 = (await call("get_lead", { lead_id: leadId })).json?.lead;
      check("write: set_approval approved", !ap.err && g1?.approved === true, ap.err ? ap.text.slice(0, 80) : "");
      const inList = await call("find_leads", { approved: true, limit: 500 });
      check("find_leads approved:true finds it", (inList.json?.leads?.untrusted_data ?? []).some((x) => x.id === leadId));
      const back = await call("set_approval", { lead_ids: [leadId], state: "review" });
      const g2 = (await call("get_lead", { lead_id: leadId })).json?.lead;
      check("write: set_approval review undoes the approval", !back.err && g2?.approved === false && g2?.status === was.status, back.err ? back.text.slice(0, 80) : "");
    } finally {
      if (was.approved) await call("set_approval", { lead_ids: [leadId], state: "approved" });
    }
    const rs = await call("research_leads", { lead_ids: [leadId] });
    check("research_leads answers (researched or a reason)", !rs.err && Array.isArray(rs.json?.researched) && Array.isArray(rs.json?.skipped), rs.text.slice(0, 120));
    console.log(`     research_leads: ${rs.json?.researched?.length ?? 0} researched, skipped: ${JSON.stringify(rs.json?.skipped ?? []).slice(0, 160)}`);
  }
  const offer = (await call("offers")).json?.offers?.[0]?.id;
  if (leadId && offer) { const t = await call("get_ai_task", { task: "score", lead_ids: [leadId], offer_id: offer }); check("get_ai_task gives scoring instructions", !t.err && /score|fit/i.test(t.text), t.err ? t.text.slice(0, 80) : ""); }
  else console.log("skip get_ai_task (no lead or offer on the staging test team)");
  const entry = `mcp-check-${Date.now()}.example`;
  try {
    const add = await call("add_do_not_contact", { entries: [entry], reason: "hosted MCP check" });
    const dnc = await call("do_not_contact");
    check("write: add_do_not_contact shows up", !add.err && dnc.text.includes(entry), add.err ? add.text.slice(0, 80) : "");
  } finally {
    const rm = await call("remove_do_not_contact", { entry });
    check("write: remove_do_not_contact puts it back", !rm.err && !(await call("do_not_contact")).text.includes(entry), rm.err ? rm.text.slice(0, 80) : "");
  }
}

// ---- Like a real AI app (Task 6): follow the 401 to the sign-in server, then use the official MCP client library.
const md = /resource_metadata="([^"]+)"/.exec(anon.www)?.[1];
const prm = md ? await fetch(md).then((r) => r.json()).catch(() => null) : null;
const asUrl = prm?.authorization_servers?.[0];
const asMeta = asUrl ? await fetch(`${new URL(asUrl).origin}/.well-known/oauth-authorization-server${new URL(asUrl).pathname}`).then((r) => r.json()).catch(() => null) : null;
check("discovery chain reaches the sign-in and registration addresses", !!asMeta?.authorization_endpoint && !!asMeta?.registration_endpoint && asMeta?.issuer === AUTH);
if (token) {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const c = new Client({ name: "kestrel-check", version: "1" });
  try {
    await c.connect(new StreamableHTTPClientTransport(new URL(`${APP}/api/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    const tl = await c.listTools();
    const acc = await c.callTool({ name: "account", arguments: {} });
    check("official MCP client: connect, list every tool, call account", tl.tools.length === TOOLS.length && !acc.isError, `${tl.tools.length}`);
  } catch (e) { check("official MCP client: connect, list every tool, call account", false, String(e?.message ?? e).slice(0, 100)); }
  finally { await c.close().catch(() => {}); }
}
export { token, rpc };
console.log(failed ? `\n${failed} check(s) failed` : "\nall hosted MCP checks passed");
process.exit(failed ? 1 : 0);
