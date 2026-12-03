"use client";

import { askConfirm } from "@/components/dialog";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Tip } from "@/components/ui";

export type OwnerTabTarget =
  | "overview"
  | "health"
  | "people"
  | "usage"
  | "access"
  | "creators"
  | "offers"
  | "ai"
  | "assistant"
  | "google"
  | "verifier"
  | "keys"
  | "messages";

type OverviewRow = {
  id: string;
  name: string;
  where: "vault" | "env";
  has_key: boolean;
  last4: string | null;
  checked_at: string | null;
  check_ok: boolean | null;
  check_note: string | null;
  tab: OwnerTabTarget;
  slot?: string;
  provider?: string;
};

type OverviewData = {
  keys: OverviewRow[];
  contact_inbox: string | null;
};

type AuditRow = {
  id: number;
  at: string;
  actor: string | null;
  actor_email: string | null;
  key_name: string;
  action: "set" | "remove" | "test";
  ok: boolean;
  note: string | null;
};

type EnvFallbackFlags = {
  resend: boolean;
  contactInbox: boolean;
  verifier: boolean;
};

const TAB_LABELS: Partial<Record<OwnerTabTarget, string>> = {
  ai: "AI",
  assistant: "Assistant",
  google: "Google sign-in",
  verifier: "Email verifier",
  offers: "Offers",
  keys: "Keys",
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Never";

const VERCEL_NOTE =
  "These stay in Vercel, on purpose: NEXT_PUBLIC_SUPABASE_URL and the publishable key (the app needs them to reach the database at all), MAIL_SERVER_SECRET (it is the password the server uses to unlock these keys, so it can't be stored behind itself), Sentry DSN/auth token (read at build time). Encryption is done by Supabase Vault; its root key is managed by Supabase and is never in Kestrel.";

export default function OwnerKeys({
  toast,
  demo = false,
  hideAssistant = false,
  onOpenTab,
}: {
  toast: (t: string) => void;
  demo?: boolean;
  hideAssistant?: boolean;
  onOpenTab: (tab: OwnerTabTarget) => void;
}) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [envFallback, setEnvFallback] = useState<EnvFallbackFlags>({ resend: false, contactInbox: false, verifier: false });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [missingMigration, setMissingMigration] = useState(false);
  const [loading, setLoading] = useState(!demo);

  const [resendInput, setResendInput] = useState("");
  const [inboxInput, setInboxInput] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (demo) {
      setLoading(false);
      return;
    }
    try {
      const sb = supabaseBrowser();
      const [ovRes, audRes, envRes] = await Promise.all([
        sb.rpc("owner_keys_overview"),
        sb.rpc("owner_keys_audit", { p_limit: 20 }),
        fetch("/api/owner/keys/status").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);

      if (ovRes.error) {
        if (/owner_keys_overview|platform_settings|schema cache|does not exist/i.test(ovRes.error.message)) {
          setMissingMigration(true);
        } else {
          setErrorMsg(ovRes.error.message);
        }
        setLoading(false);
        return;
      }

      const ov = ovRes.data as OverviewData | null;
      setOverview(ov);
      setInboxInput(ov?.contact_inbox ?? "");
      setAudit(Array.isArray(audRes.data) ? (audRes.data as AuditRow[]) : []);
      if (envRes && typeof envRes === "object" && "envFallback" in envRes) {
        setEnvFallback((envRes as { envFallback: EnvFallbackFlags }).envFallback);
      }
      setErrorMsg(null);
      setMissingMigration(false);
      setLoading(false);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Could not load platform keys.");
      setLoading(false);
    }
  }, [demo]);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  async function saveResendKey(e: React.FormEvent) {
    e.preventDefault();
    const val = resendInput.trim();
    if (!val) return;
    setBusy("save-resend");
    const { error } = await supabaseBrowser().rpc("set_resend_key", { value: val });
    setBusy("");
    if (error) {
      toast(error.message);
      return;
    }
    setResendInput("");
    toast("Resend API key saved to Vault.");
    void load();
  }

  async function removeResendKey() {
    const ok = await askConfirm(
      "Remove the stored Resend API key from Vault? Contact and reply emails will use RESEND_API_KEY from Vercel env if set.",
      { ok: "Remove key", danger: true },
    );
    if (!ok) return;
    setBusy("remove-resend");
    const { error } = await supabaseBrowser().rpc("remove_resend_key");
    setBusy("");
    if (error) {
      toast(error.message);
      return;
    }
    setResendInput("");
    toast("Resend API key removed from Vault.");
    void load();
  }

  async function saveContactInbox(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save-inbox");
    const { error } = await supabaseBrowser().rpc("set_contact_inbox", { email: inboxInput.trim() });
    setBusy("");
    if (error) {
      toast(error.message);
      return;
    }
    toast(inboxInput.trim() ? "Contact inbox saved." : "Contact inbox cleared (using Vercel env fallback if set).");
    void load();
  }

  async function testRow(row: OverviewRow) {
    setBusy(`test:${row.id}`);
    try {
      let ok = false;
      let note = "Done.";
      if (row.id === "resend") {
        const res = await fetch("/api/owner/keys/test-resend", { method: "POST" });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string } | null;
        ok = Boolean(res.ok && body?.ok);
        note = body?.error ?? body?.note ?? (ok ? "Connected." : "Test failed.");
        toast(note);
        void load();
        return;
      }

      if (row.id.startsWith("ai_slot:") && row.slot) {
        const res = await fetch("/api/owner/ai-slots/test", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ slot: row.slot }),
        });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string } | null;
        ok = Boolean(res.ok && body?.ok);
        note = body?.error ?? body?.note ?? (ok ? "Connected." : "Test failed.");
      } else if (row.id === "lemon") {
        const res = await fetch("/api/owner/offers", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "lemon_test" }),
        });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string } | null;
        ok = Boolean(res.ok && !body?.error);
        note = body?.error ?? body?.note ?? "Done.";
      } else if (row.id === "verifier") {
        const res = await fetch("/api/owner/verifier-test", { method: "POST" });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string } | null;
        ok = Boolean(res.ok && body?.ok);
        note = body?.error ?? body?.note ?? "Done.";
      } else if (row.id.startsWith("assistant:")) {
        const res = await fetch("/api/owner/assistant-test", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(row.provider === "anthropic" ? {} : { provider: row.provider }),
        });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string } | null;
        ok = Boolean(res.ok && body?.ok);
        note = body?.error ?? body?.note ?? "Done.";
      }

      await supabaseBrowser().rpc("record_key_audit", {
        p_key_name: row.name,
        p_action: "test",
        p_ok: ok,
        p_note: note,
      });
      toast(note);
      void load();
    } catch {
      toast("Network error while testing key.");
    } finally {
      setBusy("");
    }
  }

  if (demo) {
    return (
      <section className="ow-sec">
        <h2>Platform keys</h2>
        <p className="ow-note">Platform keys and Supabase Vault settings are only shown to signed-in administrators.</p>
        <p className="ow-muted">{VERCEL_NOTE}</p>
      </section>
    );
  }

  if (loading) return <p className="ow-muted">Loading platform keys…</p>;
  if (missingMigration) return <p className="ow-muted">Platform keys need database update 083 (<code>083_platform_keys.sql</code>).</p>;
  if (errorMsg) return <p className="ow-muted">{errorMsg}</p>;

  // The old Assistant keys are only a backup for Kestrel AI while an AI slot is not set. Once all 3 slots are ready they
  // are not used, so they are hidden here (the same rule hides the old Assistant screen).
  const rows = (overview?.keys ?? []).filter((r) => !(hideAssistant && r.id.startsWith("assistant:")));
  const resendRow = rows.find((r) => r.id === "resend");
  const savedInbox = overview?.contact_inbox ?? null;
  const resendTone = resendRow?.has_key ? (resendRow.check_ok === false ? "red" : "green") : envFallback.resend ? "orange" : "none";
  const resendLabel = resendRow?.has_key
    ? resendRow.check_ok === false ? `Test failed (••••${resendRow.last4 ?? ""})` : `In Vault ••••${resendRow.last4 ?? ""}`
    : envFallback.resend ? "Using Vercel env (fallback)" : "Missing";

  return (
    <>
      <section className="ow-sec">
        <h2>All platform keys <Tip text="Every secret stored in Supabase Vault across Kestrel. Keys are never sent to the browser: only status and the last 4 characters when stored." /></h2>
        <div className="ow-panel ow-flush">
          <div className="ow-scroll">
            <table className="ow-table">
              <thead>
                <tr><th>Key</th><th>Status</th><th>Key ends</th><th>Last tested</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const envActive = !row.has_key && ((row.id === "resend" && envFallback.resend) || (row.id === "verifier" && envFallback.verifier));
                  const statusLabel = row.has_key ? (row.check_ok === false ? "Test failed" : "Connected") : envActive ? "Vercel env (fallback)" : "Missing";
                  const tone = row.has_key ? (row.check_ok === false ? "red" : "green") : envActive ? "orange" : "none";
                  const canTest = row.has_key && (row.id === "resend" || row.id === "lemon" || row.id === "verifier" || row.id.startsWith("ai_slot:") || row.id.startsWith("assistant:"));
                  const openTab = row.tab && row.tab !== "keys" && !(hideAssistant && row.tab === "assistant") ? row.tab : null;

                  return (
                    <tr key={row.id}>
                      <td><b>{row.name}</b><small>{envActive ? "Vercel env fallback" : row.where === "vault" ? "Supabase Vault" : "Vercel env"}</small></td>
                      <td><span className={`ow-tag t-${tone}`}><i />{statusLabel}</span></td>
                      <td className="nowrap">{row.last4 ? `••••${row.last4}` : row.has_key ? "Saved" : "—"}</td>
                      <td className="wrap">{when(row.checked_at)}{row.check_note ? <small>{row.check_note}</small> : null}</td>
                      <td className="end">
                        <span className="ow-acts">
                          {canTest ? (
                            <button type="button" className="ow-btn sm" disabled={Boolean(busy)} onClick={() => void testRow(row)}>
                              {busy === `test:${row.id}` ? "Testing…" : "Test"}
                            </button>
                          ) : null}
                          {openTab ? <button type="button" className="ow-link" onClick={() => onOpenTab(openTab)}>Open {TAB_LABELS[openTab] ?? openTab}</button> : null}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="ow-panel">
        <div className="ow-ph">
          <h2>Resend mail key &amp; contact inbox <Tip text="Used for the public /contact form notifications and Owner → Messages replies. Stored encrypted in Supabase Vault; never shown again after saving." /></h2>
          <span className={`ow-tag t-${resendTone}`}><i />{resendLabel}</span>
        </div>
        {!resendRow?.has_key && envFallback.resend ? (
          <p className="ow-note">Resend is using the Vercel env key (fallback) right now. Save a key below to store it in Vault.</p>
        ) : null}

        <form onSubmit={saveResendKey} className="ow-inline">
          <label className="ow-field ow-fill">
            <span>Resend API key</span>
            <input className="ow-input" type="password" value={resendInput} onChange={(e) => setResendInput(e.target.value)}
              placeholder={resendRow?.has_key ? "Paste a new re_… key to replace it" : "re_…"} autoComplete="new-password" spellCheck={false} />
          </label>
          <button type="submit" className="ow-btn primary" disabled={Boolean(busy) || resendInput.trim().length < 20}>{busy === "save-resend" ? "Saving…" : "Save"}</button>
          {resendRow?.has_key ? (
            <>
              <button type="button" className="ow-btn" disabled={Boolean(busy)} onClick={() => resendRow && void testRow(resendRow)}>{busy === "test:resend" ? "Testing…" : "Test"}</button>
              <button type="button" className="ow-link bad" disabled={Boolean(busy)} onClick={() => void removeResendKey()}>{busy === "remove-resend" ? "Removing…" : "Remove"}</button>
            </>
          ) : null}
        </form>
        {resendRow?.check_note ? <p className={`ow-note${resendRow.check_ok ? "" : " bad"}`} role="status">{resendRow.check_note}</p> : null}

        <form onSubmit={saveContactInbox} className="ow-inline">
          <label className="ow-field ow-fill">
            <span>Contact inbox</span>
            <input className="ow-input" type="email" value={inboxInput} onChange={(e) => setInboxInput(e.target.value)} placeholder="hello@kestrelleads.com" autoComplete="off" />
          </label>
          <button type="submit" className="ow-btn" disabled={Boolean(busy)}>{busy === "save-inbox" ? "Saving…" : "Save inbox"}</button>
        </form>
        {!savedInbox && envFallback.contactInbox ? <p className="ow-note">The contact inbox is using the Vercel env value (fallback).</p> : null}
      </section>

      <section className="ow-sec">
        <h2>Recent key activity <small>last 20</small></h2>
        {audit.length > 0 ? (
          <div className="ow-panel ow-flush">
            <div className="ow-scroll">
              <table className="ow-table">
                <thead><tr><th>When</th><th>Who</th><th>Key</th><th>Action</th><th>Result</th><th>Note</th></tr></thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id}>
                      <td className="nowrap">{when(a.at)}</td>
                      <td>{a.actor_email || a.actor || "Admin"}</td>
                      <td><b>{a.key_name}</b></td>
                      <td>{a.action}</td>
                      <td><span className={`ow-tag t-${a.ok ? "green" : "red"}`}><i />{a.ok ? "OK" : "Failed"}</span></td>
                      <td className="ow-err">{a.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="ow-muted">No key actions recorded yet.</p>
        )}
      </section>

      <section className="ow-sec" aria-label="Keys kept in Vercel">
        <h2>What stays in Vercel</h2>
        <p className="ow-note">{VERCEL_NOTE}</p>
      </section>
    </>
  );
}
