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
  onOpenTab,
}: {
  toast: (t: string) => void;
  demo?: boolean;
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
      <div className="ov-wrap">
        <section className="join-card oa-set">
          <h3>Platform keys</h3>
          <p className="sub">Platform keys and Supabase Vault settings are only accessible to signed-in administrators.</p>
          <p className="plan-msg">{VERCEL_NOTE}</p>
        </section>
      </div>
    );
  }

  if (loading) return <p className="plan-msg">Loading platform keys…</p>;
  if (missingMigration) return <p className="plan-msg">Platform keys require database update 083 (`083_platform_keys.sql`).</p>;
  if (errorMsg) return <p className="plan-msg">{errorMsg}</p>;

  const rows = overview?.keys ?? [];
  const resendRow = rows.find((r) => r.id === "resend");
  const savedInbox = overview?.contact_inbox ?? null;

  return (
    <div className="ov-wrap">
      <section className="join-card oa-set">
        <div className="rules-h">
          <b>All platform keys <Tip text="Every secret stored in Supabase Vault across Kestrel. Keys are never sent to the browser: only status and the last 4 characters when stored." /></b>
        </div>
        <div className="table-card members acct-table">
          <table className="leads">
            <thead>
              <tr>
                <th>Key</th>
                <th>Status</th>
                <th>Key ends</th>
                <th>Last tested</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const envActive =
                  !row.has_key &&
                  ((row.id === "resend" && envFallback.resend) || (row.id === "verifier" && envFallback.verifier));
                const statusLabel = row.has_key
                  ? row.check_ok === false
                    ? "Test failed"
                    : "Connected"
                  : envActive
                    ? "Using Vercel env (fallback)"
                    : "Missing";
                const pillClass = row.has_key
                  ? row.check_ok === false
                    ? "no"
                    : "good"
                  : envActive
                    ? "maybe"
                    : "dnc";
                const canTest =
                  row.has_key &&
                  (row.id === "resend" ||
                    row.id === "lemon" ||
                    row.id === "verifier" ||
                    row.id.startsWith("ai_slot:") ||
                    row.id.startsWith("assistant:"));

                return (
                  <tr key={row.id}>
                    <td>
                      <b>{row.name}</b>
                      <small className="muted-line">{envActive ? "Vercel env fallback" : row.where === "vault" ? "Supabase Vault" : "Vercel env"}</small>
                    </td>
                    <td><em className={`pill ${pillClass}`}>{statusLabel}</em></td>
                    <td>{row.last4 ? `••••${row.last4}` : row.has_key ? "Saved" : "—"}</td>
                    <td>
                      {when(row.checked_at)}
                      {row.check_note ? <small className="muted-line">{row.check_note}</small> : null}
                    </td>
                    <td className="pl-actions">
                      {canTest ? (
                        <button
                          type="button"
                          className="btn glass small"
                          disabled={Boolean(busy)}
                          onClick={() => void testRow(row)}
                        >
                          {busy === `test:${row.id}` ? "Testing…" : "Test"}
                        </button>
                      ) : null}
                      {row.tab && row.tab !== "keys" ? (
                        <button type="button" className="link-btn" onClick={() => onOpenTab(row.tab)}>
                          Open ({TAB_LABELS[row.tab] ?? row.tab})
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="join-card oa-set">
        <div className="rules-h">
          <b>Resend mail key &amp; contact inbox <Tip text="Used for the public /contact form notifications and Owner → Messages replies. Stored encrypted in Supabase Vault; never shown again after saving." /></b>
          <em className={`pill ${resendRow?.has_key ? (resendRow.check_ok === false ? "no" : "good") : envFallback.resend ? "maybe" : "dnc"}`}>
            {resendRow?.has_key
              ? resendRow.check_ok === false
                ? `Test failed (••••${resendRow.last4 ?? ""})`
                : `Vault ••••${resendRow.last4 ?? ""}`
              : envFallback.resend
                ? "Using Vercel env (fallback)"
                : "Missing"}
          </em>
        </div>

        {!resendRow?.has_key && envFallback.resend ? (
          <p className="dr-muted">Using Vercel env (fallback) for Resend right now. Save a key below to store it in Vault.</p>
        ) : null}

        <form onSubmit={saveResendKey} className="join-row">
          <input
            type="password"
            value={resendInput}
            onChange={(e) => setResendInput(e.target.value)}
            placeholder={resendRow?.has_key ? "Paste new re_… key to replace" : "re_…"}
            aria-label="Resend API key"
            autoComplete="new-password"
            spellCheck={false}
          />
          <button type="submit" className="btn go small" disabled={Boolean(busy) || resendInput.trim().length < 20}>
            {busy === "save-resend" ? "Saving…" : "Save"}
          </button>
          {resendRow?.has_key ? (
            <>
              <button type="button" className="btn glass small" disabled={Boolean(busy)} onClick={() => resendRow && void testRow(resendRow)}>
                {busy === "test:resend" ? "Testing…" : "Test"}
              </button>
              <button type="button" className="link-btn bad" disabled={Boolean(busy)} onClick={() => void removeResendKey()}>
                {busy === "remove-resend" ? "Removing…" : "Remove"}
              </button>
            </>
          ) : null}
        </form>
        {resendRow?.check_note ? (
          <p className={resendRow.check_ok ? "dr-muted" : "rules-warn"} role="status">
            {resendRow.check_note}
          </p>
        ) : null}

        <form onSubmit={saveContactInbox} className="join-row">
          <input
            type="email"
            value={inboxInput}
            onChange={(e) => setInboxInput(e.target.value)}
            placeholder="hello@kestrelleads.com"
            aria-label="Contact inbox email"
            autoComplete="off"
          />
          <button type="submit" className="btn glass small" disabled={Boolean(busy)}>
            {busy === "save-inbox" ? "Saving…" : "Save inbox"}
          </button>
        </form>
        {!savedInbox && envFallback.contactInbox ? (
          <p className="dr-muted">Contact inbox is using Vercel env (fallback).</p>
        ) : null}
      </section>

      <section className="join-card oa-set" aria-label="Keys kept in Vercel">
        <b>What stays in Vercel</b>
        <p className="dr-muted">{VERCEL_NOTE}</p>
      </section>

      <section className="join-card oa-set">
        <b>Recent key activity (last 20)</b>
        {audit.length > 0 ? (
          <div className="table-card members acct-table">
            <table className="leads">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Key</th>
                  <th>Action</th>
                  <th>Result</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id}>
                    <td><small>{when(a.at)}</small></td>
                    <td><small>{a.actor_email || a.actor || "Admin"}</small></td>
                    <td><b>{a.key_name}</b></td>
                    <td>{a.action}</td>
                    <td><em className={`pill ${a.ok ? "good" : "no"}`}>{a.ok ? "OK" : "Failed"}</em></td>
                    <td><small>{a.note || "—"}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sub">No key actions recorded yet.</p>
        )}
      </section>
    </div>
  );
}
