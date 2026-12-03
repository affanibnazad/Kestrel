"use client";

import { useCallback, useEffect, useState } from "react";
import { Tip } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

// Owner → Google sign-in (database 048): Kestrel's Google OAuth client for "Sign in with Google" in Email accounts.
// The client secret is kept in Supabase Vault and never shown again; only the App's server can read it.
// Owner U4 (Affan, 3 Dec): flat panels; a load error shows as an error (no made-up client ID).
type Status = { client_id: string | null; has_secret: boolean; updated_at?: string } | null;
const REDIRECT = "https://kestrelleads.com/api/mail/oauth/google/callback";

export default function OwnerGoogle({ toast, demo }: { toast: (t: string) => void; demo?: boolean }) {
  const [st, setSt] = useState<Status>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [id, setId] = useState(""), [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (demo) return;
    try {
      const { data, error } = await supabaseBrowser().rpc("google_mail_admin_status");
      if (error) { setErr(/google_mail_admin_status|schema cache/i.test(error.message) ? "Google sign-in needs database update 048." : error.message); return; }
      const s = (data ?? null) as Status; setErr(""); setSt(s); setId(s?.client_id ?? "");
    } catch {
      setErr("Could not load the Google sign-in settings.");
    } finally {
      setLoaded(true);
    }
  }, [demo]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabaseBrowser().rpc("set_google_mail_client", { client_id: id.trim(), client_secret: secret.trim() });
    setBusy(false);
    if (error) { toast(error.message); return; }
    setSecret(""); toast("Saved. Email accounts now show Sign in with Google."); load();
  }

  if (demo) return <p className="ow-muted">Google sign-in needs a live admin session.</p>;
  if (!loaded) return <p className="ow-muted">Loading…</p>;
  const on = Boolean(st?.client_id && st.has_secret);
  return (
    <div className="ow-stack">
      {err ? <p className="ow-note bad" role="alert">{err}</p> : null}
      <section className="ow-panel">
        <div className="ow-ph">
          <h2>Sign in with Google for email accounts <Tip text="Lets teams connect Gmail and Google Workspace inboxes with one click instead of an app password. Uses Kestrel's Google Cloud OAuth client. While the Google app is in Testing, only its test users (up to 100) can connect, and they must sign in again every 7 days." /></h2>
          {err ? null : <span className={`ow-tag t-${on ? "green" : "none"}`}><i />{on ? "On" : "Off"}</span>}
        </div>
        <ol className="ow-steps">
          <li><b>Google Cloud → Google Auth Platform → Data access</b><span>Add the scope https://mail.google.com/ (and openid, email).</span></li>
          <li><b>Clients → your web client → Authorised redirect URIs</b><span className="ow-copyline"><code className="ow-code">{REDIRECT}</code><button type="button" className="ow-link" onClick={() => { navigator.clipboard.writeText(REDIRECT); toast("Copied the redirect address."); }}>Copy</button></span></li>
          <li><b>Audience → Test users</b><span>Add every Google address that should connect (until Google verifies the app).</span></li>
          <li><b>Paste the client ID and secret below</b><span>The secret is kept in Supabase Vault and never shown again.</span></li>
        </ol>
      </section>
      <form className="ow-panel" onSubmit={save}>
        <div className="ow-ph"><h2>Client ID and secret</h2></div>
        <div className="ow-fields">
          <label className="ow-field"><span>Client ID</span><input className="ow-input" value={id} onChange={(e) => setId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" autoComplete="off" spellCheck={false} /></label>
          <label className="ow-field"><span>Client secret</span><input className="ow-input" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" placeholder={st?.has_secret ? "Saved · leave empty to keep it" : "GOCSPX-…"} /></label>
        </div>
        <div className="ow-actions"><span className="ow-grow" /><button type="submit" className="ow-btn primary" disabled={busy || !id.trim()}>{busy ? "Saving…" : "Save"}</button></div>
      </form>
    </div>
  );
}
