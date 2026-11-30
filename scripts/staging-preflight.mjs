// Read-only staging preflight checks for Kestrel.
// Loads .env.staging.local, refuses to run against the live Supabase project,
// signs in as STAGING_TEST_EMAIL, validates team + Kestrel AI keys via free
// list-models GET endpoints (never completions, never printing any key), checks
// required Vault secrets (names only), and checks migrations 075..088.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const LIVE_REF = "psocpxaphnfgbxpnkonk";
const STAGING_REF = "xjqtgvhnbyepfinqonzm";
const ENV_FILE = path.resolve(process.cwd(), ".env.staging.local");
const TOKEN_FILE = path.resolve(process.cwd(), ".supabase-token");
const MIGRATION_SQL_FILE = path.resolve(process.cwd(), "scripts/check-migrations.sql");
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

const AI_PROVIDERS = new Set([
  "anthropic",
  "openai",
  "gemini",
  "openrouter",
  "groq",
  "nvidia",
  "together",
  "mistral",
  "deepseek",
  "xai",
  "fireworks",
  "cerebras",
]);

const OPENAI_COMPAT_BASE_URLS = {
  openai: "https://api.openai.com/v1",
  groq: "https://api.groq.com/openai/v1",
  nvidia: "https://integrate.api.nvidia.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  together: "https://api.together.xyz/v1",
  mistral: "https://api.mistral.ai/v1",
  deepseek: "https://api.deepseek.com/v1",
  xai: "https://api.x.ai/v1",
  fireworks: "https://api.fireworks.ai/inference/v1",
  cerebras: "https://api.cerebras.ai/v1",
};

let failCount = 0;
let unknownCount = 0;

function printLine(status, check, detail = "") {
  if (status === "FAIL") failCount += 1;
  if (status === "UNKNOWN") unknownCount += 1;
  console.log(`${status.padEnd(7)} | ${check}${detail ? ` — ${detail}` : ""}`);
}

function redactSecrets(text, secretValues) {
  let out = String(text ?? "");
  for (const s of secretValues) {
    if (s && s.length >= 4) out = out.split(s).join("[redacted]");
  }
  return out
    .replace(/sbp_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/gsk_[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/re_[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/AIza[A-Za-z0-9_-]+/g, "[redacted]");
}

function modelsEndpoint(provider, customBaseUrl) {
  const p = String(provider || "").trim().toLowerCase();
  if (p === "anthropic") {
    return { kind: "anthropic", url: "https://api.anthropic.com/v1/models?limit=1" };
  }
  if (p === "gemini") {
    return { kind: "gemini", url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1" };
  }
  const cleanCustom = String(customBaseUrl || "").trim().replace(/\/+$/, "");
  const base = cleanCustom || OPENAI_COMPAT_BASE_URLS[p] || "";
  if (!base) return null;
  return { kind: "openai", url: `${base}/models` };
}

async function testProviderListModels(provider, apiKey, customBaseUrl, secretBag) {
  const endpoint = modelsEndpoint(provider, customBaseUrl);
  if (!endpoint) {
    return { ok: false, detail: `no list-models endpoint configured for provider '${provider}'` };
  }

  const headers = {};
  if (endpoint.kind === "anthropic") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (endpoint.kind === "gemini") {
    headers["x-goog-api-key"] = apiKey;
  } else {
    headers.authorization = `Bearer ${apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(endpoint.url, { method: "GET", headers, signal: controller.signal });
    const text = await res.text().catch(() => "");
    if (!res.ok) {
      let msg = text.slice(0, 180).replace(/\s+/g, " ").trim();
      try {
        const parsed = JSON.parse(text);
        msg = parsed?.error?.message || parsed?.message || msg;
      } catch {
        // plain text body
      }
      return { ok: false, detail: `HTTP ${res.status}: ${redactSecrets(msg, secretBag)}` };
    }
    let countNote = "accepted";
    try {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed?.data)
        ? parsed.data
        : Array.isArray(parsed?.models)
          ? parsed.models
          : null;
      if (list) countNote = `HTTP ${res.status} (${list.length} models listed)`;
    } catch {
      countNote = `HTTP ${res.status}`;
    }
    return { ok: true, detail: countNote };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, detail: redactSecrets(msg, secretBag) };
  } finally {
    clearTimeout(timer);
  }
}

async function runManagementSql(token, ref, query, secretBag) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, error: `HTTP ${res.status}: ${redactSecrets(text.slice(0, 240), secretBag)}` };
  }
  try {
    return { ok: true, rows: JSON.parse(text) };
  } catch {
    return { ok: false, error: "Unexpected non-JSON response from Supabase SQL API" };
  }
}

function isMissingInSchemaCache(err, kind) {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "");
  if (kind === "table") {
    return code === "PGRST205" || /could not find the table/i.test(msg);
  }
  return code === "PGRST202" || /could not find the function/i.test(msg);
}

async function probeMigrationsReadOnly(sb, mailSecretOk, isUserAdmin) {
  const tableCheck = async (table, col) => {
    const { error } = await sb.from(table).select(col, { head: true, count: "exact" });
    if (!error) return "yes";
    if (isMissingInSchemaCache(error, "table")) return "no";
    return "unknown";
  };

  const rpcCheck = async (fn, args) => {
    const { error } = await sb.rpc(fn, args);
    if (!error) return "yes";
    if (isMissingInSchemaCache(error, "rpc")) return "no";
    // Any application/permission error means the function + parameter signature matched in Postgres.
    return "yes";
  };

  const results = [];
  results.push({ number: "075", name: "075_ai_runs", state: await tableCheck("ai_runs", "id"), obj: "table public.ai_runs" });
  results.push({
    number: "077",
    name: "077_ai_slots",
    state: mailSecretOk ? "yes" : await rpcCheck("ai_slot_for_server", { server_secret: "probe-only-invalid-secret", p_slot: "swift" }),
    obj: "table public.ai_slots / ai_slot_for_server",
  });
  results.push({
    number: "078",
    name: "078_ai_allowance",
    state: await rpcCheck("ai_usage_this_month", { p_team_id: NIL_UUID }),
    obj: "function public.ai_usage_this_month(uuid)",
  });
  results.push({ number: "079", name: "079_lead_brain", state: await tableCheck("ai_jobs", "id"), obj: "table public.ai_jobs" });
  results.push({
    number: "080",
    name: "080_ai_worker_rpc",
    state: await rpcCheck("ai_job_context", { server_secret: "probe-only-invalid-secret", p_team_id: NIL_UUID, p_lead_id: NIL_UUID }),
    obj: "function public.ai_job_context(text,uuid,uuid,uuid,uuid)",
  });
  results.push({
    number: "080b",
    name: "080_ai_jobs_rate_limit_retries",
    state: await rpcCheck("finish_ai_job", {
      server_secret: "probe-only-invalid-secret",
      p_job_id: NIL_UUID,
      p_status: "done",
      p_error: null,
      p_rate_limited: false,
    }),
    obj: "function public.finish_ai_job(..., p_rate_limited)",
  });
  results.push({
    number: "081",
    name: "081_admin_health_summary",
    state: await rpcCheck("admin_health_ai", { days: 1 }),
    obj: "function public.admin_health_ai(integer)",
  });
  results.push({
    number: "082",
    name: "082_enqueue_ai_jobs_payload",
    state: await rpcCheck("enqueue_ai_jobs", {
      p_team_id: NIL_UUID,
      p_lead_ids: [],
      p_kind: "score",
      p_payload: {},
    }),
    obj: "function public.enqueue_ai_jobs(... p_payload ...)",
  });
  results.push({
    number: "083",
    name: "083_platform_keys",
    // owner_keys_overview is read-only; a probe never calls a function that writes (set_resend_key did).
    state: await rpcCheck("owner_keys_overview", {}),
    obj: "rpc owner_keys_overview / platform_settings",
  });
  results.push({
    number: "084",
    name: "084_cron_app_url",
    state: "unknown",
    obj: "function public.cron_app_url() (revoked from authenticated; use SQL)",
  });
  results.push({
    number: "085",
    name: "085_cancel_ai_jobs",
    state: await rpcCheck("cancel_ai_jobs", { p_ids: [] }),
    obj: "function public.cancel_ai_jobs(uuid[])",
  });
  results.push({
    number: "086",
    name: "086_finder_keys_for_team",
    state: "unknown",
    obj: "function public.finder_keys_for_team (use scripts/check-migrations.sql)",
  });
  results.push({
    number: "087",
    name: "087_admin_audit",
    state: await rpcCheck("owner_audit_log", { p_limit: 1 }),
    obj: "function public.owner_audit_log(integer)",
  });
  results.push({
    number: "088",
    name: "088_admin_mfa",
    state: await rpcCheck("admin_mfa_required", {}),
    obj: "table public.admin_security / admin_mfa_required()",
  });
  return results;
}

async function main() {
  console.log("Kestrel Staging Preflight (read-only)");
  console.log("=====================================");

  if (!existsSync(ENV_FILE)) {
    printLine("FAIL", ".env.staging.local", "file not found");
    process.exit(1);
  }
  process.loadEnvFile(ENV_FILE);

  const supabaseUrl = String(process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const anonKey = String(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
  const testEmail = String(process.env.STAGING_TEST_EMAIL || "").trim();
  const testPassword = String(process.env.STAGING_TEST_PASSWORD || "");
  const mailServerSecret = String(process.env.MAIL_SERVER_SECRET || "").trim();

  const secretBag = [
    anonKey,
    testPassword,
    process.env.STAGING_ADMIN_PASSWORD,
    mailServerSecret,
    process.env.STAGING_GROQ_KEY,
  ].filter(Boolean);

  // 1. Live URL guard
  if (!supabaseUrl || !supabaseUrl.startsWith("https://")) {
    printLine("FAIL", "Staging Supabase URL", "NEXT_PUBLIC_SUPABASE_URL is missing or not HTTPS");
    process.exit(1);
  }
  const urlHost = new URL(supabaseUrl).hostname;
  const projectRef = urlHost.split(".")[0] || "";
  if (supabaseUrl.includes(LIVE_REF) || projectRef === LIVE_REF) {
    printLine("FAIL", "Live database guard", `aborted: URL targets live project ${LIVE_REF}`);
    process.exit(1);
  }
  if (!anonKey || !testEmail || !testPassword) {
    printLine("FAIL", "Staging credentials", "missing NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, STAGING_TEST_EMAIL, or STAGING_TEST_PASSWORD");
    process.exit(1);
  }
  printLine("PASS", "Staging Supabase URL is not live", `project ref ${projectRef}`);

  // 2. Sign in as STAGING_TEST_EMAIL
  const sb = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authErr } = await sb.auth.signInWithPassword({
    email: testEmail,
    password: testPassword,
  });
  if (authErr || !authData.session) {
    printLine("FAIL", `Sign in as ${testEmail}`, redactSecrets(authErr?.message || "no session", secretBag));
    process.exit(1);
  }
  printLine("PASS", `Sign in as ${testEmail}`, "session obtained");

  const { data: adminFlag } = await sb.rpc("is_admin");
  const isUserAdmin = adminFlag === true;

  // 3. Vault secret kestrel:mail-server-secret + AI keys (team & Kestrel slots)
  let mailSecretOk = false;
  const slotCache = {};

  if (!mailServerSecret || mailServerSecret.length < 32) {
    printLine("FAIL", "Vault secret kestrel:mail-server-secret", "MAIL_SERVER_SECRET is missing or shorter than 32 chars in .env.staging.local");
  } else {
    const { data: swiftData, error: swiftErr } = await sb.rpc("ai_slot_for_server", {
      server_secret: mailServerSecret,
      p_slot: "swift",
    });
    if (swiftErr) {
      printLine("FAIL", "Vault secret kestrel:mail-server-secret", redactSecrets(swiftErr.message, secretBag));
    } else {
      mailSecretOk = true;
      slotCache.swift = swiftData;
      printLine("PASS", "Vault secret kestrel:mail-server-secret", "exists and matches MAIL_SERVER_SECRET");
    }
  }

  // Team AI keys
  const { data: teamAiRow, error: teamAiErr } = await sb
    .from("team_ai")
    .select("provider, model")
    .maybeSingle();
  if (teamAiErr) {
    printLine("FAIL", "Read team_ai", redactSecrets(teamAiErr.message, secretBag));
  } else if (teamAiRow) {
    printLine("PASS", "Team AI preference", `${teamAiRow.provider}/${teamAiRow.model}`);
  } else {
    printLine("PASS", "Team AI preference", "no team_ai row (defaults to Kestrel AI slots)");
  }

  const { data: teamKeysRaw, error: teamKeysErr } = await sb.rpc("list_team_keys");
  if (teamKeysErr) {
    printLine("FAIL", "List team keys", redactSecrets(teamKeysErr.message, secretBag));
  } else {
    const teamKeys = Array.isArray(teamKeysRaw) ? teamKeysRaw : [];
    const aiTeamKeys = teamKeys.filter((k) => AI_PROVIDERS.has(String(k?.service || "").toLowerCase()));
    if (aiTeamKeys.length === 0) {
      printLine("PASS", "Team AI keys", "none stored in team_keys (team falls back to Kestrel AI slots)");
    } else if (!mailSecretOk) {
      printLine("FAIL", "Team AI keys", `${aiTeamKeys.length} key(s) present but cannot verify because MAIL_SERVER_SECRET failed`);
    } else {
      for (const k of aiTeamKeys) {
        const service = String(k.service);
        const { data: keyVal, error: keyErr } = await sb.rpc("ai_key_for_server", {
          server_secret: mailServerSecret,
          service,
        });
        if (keyErr) {
          printLine("FAIL", `Team AI key (${service})`, redactSecrets(keyErr.message, secretBag));
          continue;
        }
        if (typeof keyVal !== "string" || !keyVal.trim()) {
          printLine("FAIL", `Team AI key (${service})`, "missing decrypted secret in Vault");
          continue;
        }
        secretBag.push(keyVal.trim());
        const check = await testProviderListModels(service, keyVal.trim(), null, secretBag);
        printLine(check.ok ? "PASS" : "FAIL", `Team AI key (${service})`, check.detail);
      }
    }
  }

  // Kestrel AI slots: swift, talon, nest
  if (!mailSecretOk) {
    printLine("FAIL", "Kestrel AI slots (swift, talon, nest)", "skipped because MAIL_SERVER_SECRET failed");
  } else {
    for (const slot of ["swift", "talon", "nest"]) {
      let row = slotCache[slot];
      let slotErr = null;
      if (row === undefined) {
        const res = await sb.rpc("ai_slot_for_server", {
          server_secret: mailServerSecret,
          p_slot: slot,
        });
        row = res.data;
        slotErr = res.error;
      }
      if (slotErr) {
        printLine("FAIL", `Kestrel AI slot (${slot})`, redactSecrets(slotErr.message, secretBag));
        continue;
      }
      if (!row || !row.provider) {
        printLine("FAIL", `Kestrel AI slot (${slot})`, "not configured");
        continue;
      }
      const label = `Kestrel AI slot (${slot}: ${row.provider}/${row.model || "?"})`;
      if (!row.enabled) {
        printLine("PASS", label, "disabled on staging");
        continue;
      }
      if (typeof row.key !== "string" || !row.key.trim()) {
        printLine("FAIL", label, "enabled but no API key saved");
        continue;
      }
      secretBag.push(row.key.trim());
      const check = await testProviderListModels(row.provider, row.key.trim(), row.base_url, secretBag);
      printLine(check.ok ? "PASS" : "FAIL", label, check.detail);
    }
  }

  // 4 & 5. Vault kestrel:app-url + migrations 075..088
  let sqlToken = "";
  if (existsSync(TOKEN_FILE)) {
    sqlToken = readFileSync(TOKEN_FILE, "utf8").trim();
    if (sqlToken) secretBag.push(sqlToken);
  }

  if (sqlToken && /^sbp_[A-Za-z0-9]{40,}$/.test(sqlToken)) {
    const vaultRes = await runManagementSql(
      sqlToken,
      projectRef || STAGING_REF,
      "select name from vault.secrets where name in ('kestrel:mail-server-secret', 'kestrel:app-url') order by name;",
      secretBag
    );
    if (!vaultRes.ok) {
      printLine("FAIL", "Vault secret kestrel:app-url", vaultRes.error);
    } else {
      const names = new Set((vaultRes.rows || []).map((r) => r.name));
      printLine(
        names.has("kestrel:app-url") ? "PASS" : "FAIL",
        "Vault secret kestrel:app-url",
        names.has("kestrel:app-url") ? "exists in vault.secrets" : "missing from vault.secrets"
      );
    }

    const migQuery = readFileSync(MIGRATION_SQL_FILE, "utf8");
    const migRes = await runManagementSql(sqlToken, projectRef || STAGING_REF, migQuery, secretBag);
    if (!migRes.ok) {
      printLine("FAIL", "Migration check (075..088)", migRes.error);
    } else {
      for (const r of migRes.rows || []) {
        const applied = r.applied === "yes";
        printLine(applied ? "PASS" : "FAIL", `Migration ${r.number} (${r.name})`, `${r.checked_object} -> applied: ${r.applied}`);
      }
    }
  } else {
    printLine("UNKNOWN", "Vault secret kestrel:app-url", "no client/admin RPC exposes it and .supabase-token is absent");
    const probes = await probeMigrationsReadOnly(sb, mailSecretOk, isUserAdmin);
    for (const p of probes) {
      const status = p.state === "yes" ? "PASS" : p.state === "no" ? "FAIL" : "UNKNOWN";
      printLine(
        status,
        `Migration ${p.number} (${p.name})`,
        `${p.obj} -> ${p.state === "unknown" ? "unknown without .supabase-token" : `applied: ${p.state}`}`
      );
    }
  }

  console.log("-------------------------------------");
  console.log(`Summary: ${failCount} FAIL, ${unknownCount} UNKNOWN`);
  process.exit(failCount > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("FAIL    | Preflight crashed —", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
