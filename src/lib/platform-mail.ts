import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config";

export type MailConfig = {
  resendKey: string;
  contactInbox: string;
  source: "db" | "env" | "none";
};

export type MailConfigRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export function redactKeyText(text: string, secretValues: string[] = []): string {
  let out = String(text ?? "");
  for (const s of secretValues) {
    if (s && s.length >= 6) {
      out = out.split(s).join("[redacted]");
    }
  }
  return out
    .replace(/\b(?:re|gsk|sk|sbp)_[a-z0-9_-]{8,}\b/gi, "[redacted]")
    .replace(/\b(bearer)\s+\S+/gi, "$1 [redacted]")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/**
 * Loads Resend API key + contact inbox: DB (`platform_mail_config` via Vault) first,
 * falling back per-field to Vercel env (`RESEND_API_KEY` / `CONTACT_INBOX`).
 */
export async function getMailConfig(opts?: {
  sb?: MailConfigRpcClient;
  env?: Record<string, string | undefined>;
  serverSecret?: string;
}): Promise<MailConfig> {
  const env = opts?.env ?? process.env;
  const secret = opts?.serverSecret ?? env.MAIL_SERVER_SECRET ?? "";
  let dbKey = "";
  let dbInbox = "";

  if (secret.length >= 32) {
    try {
      const client =
        opts?.sb ??
        (createClient(SUPABASE_URL, SUPABASE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false },
        }) as unknown as MailConfigRpcClient);
      const { data, error } = await client.rpc("platform_mail_config", { server_secret: secret });
      if (!error && data && typeof data === "object") {
        const row = data as { resend_key?: unknown; contact_inbox?: unknown };
        if (typeof row.resend_key === "string") dbKey = row.resend_key.trim();
        if (typeof row.contact_inbox === "string") dbInbox = row.contact_inbox.trim();
      }
    } catch {
      // Safe rollout: fall back to Vercel env if 083 isn't applied yet or DB RPC fails.
    }
  }

  const envKey = String(env.RESEND_API_KEY ?? "").trim();
  const envInbox = String(env.CONTACT_INBOX ?? "").trim();
  const resendKey = dbKey || envKey;
  const contactInbox = dbInbox || envInbox;
  return {
    resendKey,
    contactInbox,
    source: dbKey ? "db" : envKey ? "env" : "none",
  };
}

/** Returns strictly boolean presence flags for Vercel env fallbacks (never secret text). */
export function mailEnvFallbackFlags(env: Record<string, string | undefined> = process.env) {
  return {
    resend: Boolean(String(env.RESEND_API_KEY ?? "").trim()),
    contactInbox: Boolean(String(env.CONTACT_INBOX ?? "").trim()),
    verifier: Boolean(String(env.VERIFIER_URL ?? "").trim() && String(env.VERIFIER_SECRET ?? "").trim()),
  };
}

export function buildKeysEnvStatusBody(env: Record<string, string | undefined> = process.env) {
  return { envFallback: mailEnvFallbackFlags(env) };
}

export async function testStoredResendKey(opts: {
  sb: MailConfigRpcClient;
  serverSecret: string;
  fetchFn?: typeof fetch;
}): Promise<{ status: number; body: { ok: boolean; note: string } }> {
  const { sb, serverSecret, fetchFn = fetch } = opts;
  if (serverSecret.length < 32) {
    return { status: 503, body: { ok: false, note: "MAIL_SERVER_SECRET is missing on the server." } };
  }

  const { data, error } = await sb.rpc("platform_mail_config", { server_secret: serverSecret });
  if (error) {
    return { status: 400, body: { ok: false, note: redactKeyText(error.message || "Could not read stored Resend key.") } };
  }

  const storedKey =
    data && typeof data === "object" && typeof (data as { resend_key?: unknown }).resend_key === "string"
      ? (data as { resend_key: string }).resend_key.trim()
      : "";

  if (!storedKey) {
    return { status: 400, body: { ok: false, note: "No Resend key saved in Vault yet." } };
  }

  let ok = false;
  let note = "Could not reach Resend.";
  try {
    const r = await fetchFn("https://api.resend.com/domains", {
      method: "GET",
      headers: { authorization: `Bearer ${storedKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (r.ok) {
      const payload = (await r.json().catch(() => null)) as { data?: unknown[] } | null;
      const count = Array.isArray(payload?.data) ? payload.data.length : null;
      ok = true;
      note = count === null ? "Connected to Resend." : `Connected. ${count} ${count === 1 ? "domain" : "domains"} in Resend.`;
    } else if (r.status === 401 || r.status === 403) {
      // A "sending access" key cannot list domains. Resend says so by name, and the key still works for sending.
      const err = (await r.json().catch(() => null)) as { name?: unknown } | null;
      if (err?.name === "restricted_api_key") {
        ok = true;
        note = "Connected. This key can send email only (it cannot list domains).";
      } else {
        note = `Resend rejected the key (HTTP ${r.status}).`;
      }
    } else {
      note = `Resend returned HTTP ${r.status}.`;
    }
  } catch (e) {
    note = redactKeyText(e instanceof Error ? e.message : "Could not reach Resend.", [storedKey]);
  }

  const safeNote = redactKeyText(note, [storedKey]) || (ok ? "Connected." : "Test failed.");
  await sb.rpc("record_resend_check", { ok, note: safeNote });

  return { status: 200, body: { ok, note: safeNote } };
}
