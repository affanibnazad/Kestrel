"use client";

import { askConfirm } from "@/components/dialog";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Tip } from "@/components/ui";

// Owner → Email verifier (Kestrel admins, database 045). Kestrel's own verifier server, set up from here:
// 1. the server's address, 2. a secret Kestrel makes and keeps in Vault, 3. the line to paste on the server, 4. Test.
// Once it works, every team's Leads → Verify emails asks this server first (Hunter only when it cannot decide).
// Owner U4 (Affan, 3 Dec): flat numbered steps; a load error shows as an error (no made-up server or secret).
type Status = { host: string | null; has_secret: boolean; enabled: boolean; updated_at: string | null; checked_at: string | null; check_ok: boolean | null; check_note: string | null };

const HELP = {
  host: "A name on a spare domain you own, pointing to your server, e.g. check.kestrelverify.site. Not your sending domain and not kestrelleads.com.",
  secret: "A long random code Kestrel makes and keeps encrypted. The install line gives it to your server, so only Kestrel can use the server.",
  line: "Open your server's console (or in the Mac's Terminal: ssh root@YOUR_SERVER_IP), paste this line and press Enter. It takes about 2 minutes and is safe to run again.",
  buy: "A VPS with Ubuntu 24.04 where outbound port 25 is open and you can set reverse DNS, e.g. Contabo or OVH. Normal web hosting cannot run it.",
};
const when = (s: string | null) => (s ? new Date(s).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export default function OwnerVerifier({ toast, demo }: { toast: (t: string) => void; demo?: boolean }) {
  const [st, setSt] = useState<Status | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [host, setHost] = useState("");
  const [secret, setSecret] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (demo) return;
    try {
      const sb = supabaseBrowser();
      const { data, error } = await sb.rpc("verifier_admin_status");
      if (error) { setErr(/verifier_admin_status|schema cache/i.test(error.message) ? "The email verifier needs database update 045." : error.message); return; }
      const s = (data ?? null) as Status | null;
      setErr(""); setSt(s); setHost(s?.host ?? "");
      if (s?.has_secret) { const r = await sb.rpc("verifier_install_secret"); setSecret(typeof r.data === "string" ? r.data : ""); } else setSecret("");
    } catch {
      setErr("Could not load the email verifier settings.");
    } finally {
      setLoaded(true);
    }
  }, [demo]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function save(enabled = st?.enabled ?? true) {
    setBusy("save");
    const { error } = await supabaseBrowser().rpc("set_verifier_host", { host, enabled });
    setBusy("");
    if (error) { toast(error.message); return; }
    toast(enabled ? "Saved." : "Switched off: Verify emails uses Kestrel's own checks and Hunter only."); load();
  }
  async function makeSecret() {
    if (st?.has_secret && !await askConfirm("Make a new secret? The server stops answering until you run the new install line on it.")) return;
    setBusy("secret");
    const { error } = await supabaseBrowser().rpc("new_verifier_secret");
    setBusy("");
    if (error) toast(error.message); else { toast("Secret made. Copy the install line below."); load(); }
  }
  async function test() {
    setBusy("test");
    const r = await fetch("/api/owner/verifier-test", { method: "POST" }).then((x) => x.json()).catch(() => ({ error: "No connection." })) as { ok?: boolean; note?: string; error?: string };
    setBusy("");
    toast(r.error ?? r.note ?? "Done."); load();
  }

  if (demo) return <p className="ow-muted">The email verifier needs a live admin session.</p>;
  if (!loaded) return <p className="ow-muted">Loading…</p>;
  if (err) return <p className="ow-note bad" role="alert">{err}</p>;
  const has = { host: st?.host ?? null, secret: Boolean(st?.has_secret), enabled: st?.enabled ?? true };
  const line = has.host && secret ? `curl -fsSL https://kestrelleads.com/verifier/install.sh | DOMAIN=${has.host} SECRET=${secret} bash` : "";
  const shownLine = show ? line : line.replace(secret, "•".repeat(12));
  const status: [string, string] = !has.host || !has.secret ? ["Not set up", "none"] : !has.enabled ? ["Off", "none"] : st?.check_ok ? ["Working", "green"] : st?.check_ok === false ? ["Problem", "red"] : ["Not tested", "orange"];
  const copy = async () => { try { await navigator.clipboard.writeText(line); toast("Install line copied."); } catch { setShow(true); toast("Copy it from the box."); } };

  return (
    <div className="ow-stack">
      <div className="ow-stats ow-2">
        <div className="ow-stat"><small>Email verifier</small><b><span className={`ow-tag t-${status[1]}`}><i />{status[0]}</span></b><span>{has.host ?? "No server yet"}</span></div>
        <div className="ow-stat"><small>Last test</small><b>{st?.checked_at ? when(st.checked_at) : "Never"}</b><span>{st?.check_note ?? "Run Test after the install"}</span></div>
      </div>

      <section className="ow-panel">
        <ol className="ow-steps ow-steps-big">
          <li>
            <b>Server address <Tip text={HELP.host} /></b>
            <div className="ow-inline">
              <input className="ow-input ow-fill" value={host} onChange={(e) => setHost(e.target.value)} placeholder="check.yourdomain.site" aria-label="Verifier server address" autoComplete="off" />
              <button type="button" className="ow-btn primary" disabled={Boolean(busy) || host.trim() === (has.host ?? "")} onClick={() => save()}>{busy === "save" ? "Saving…" : "Save"}</button>
            </div>
            <span>At your domain provider add a DNS record: type <b>A</b>, name <b>{(host || "check.yourdomain.site").split(".")[0]}</b>, value <b>your server&apos;s IP</b>.</span>
          </li>
          <li>
            <b>Secret <Tip text={HELP.secret} /></b>
            <div className="ow-inline">
              <span className="ow-note ow-fill">{has.secret ? "Made and kept encrypted." : "Not made yet."}</span>
              <button type="button" className="ow-btn" disabled={Boolean(busy)} onClick={makeSecret}>{busy === "secret" ? "Making…" : has.secret ? "Make a new one" : "Make secret"}</button>
            </div>
          </li>
          <li>
            <b>Install on the server <Tip text={HELP.line} /></b>
            {line ? <>
              <pre className="ow-code ow-line" aria-label="Install line">{shownLine}</pre>
              <div className="ow-inline">
                <button type="button" className="ow-btn primary" onClick={copy}>Copy install line</button>
                <button type="button" className="ow-link" onClick={() => setShow(!show)}>{show ? "Hide secret" : "Show secret"}</button>
              </div>
            </> : <span>Save the server address and make a secret first. <Tip text={HELP.buy} /></span>}
          </li>
          <li>
            <b>Test</b>
            <div className="ow-inline">
              <button type="button" className="ow-btn primary" disabled={Boolean(busy) || !line} onClick={test}>{busy === "test" ? "Testing… (up to 1 minute)" : "Test"}</button>
              {has.host ? <label className="ow-check"><input type="checkbox" checked={has.enabled} disabled={Boolean(busy)} onChange={(e) => save(e.target.checked)} /> Use it for Verify emails</label> : null}
            </div>
            {st?.check_note ? <span className={st.check_ok ? "" : "ow-bad"} role="status">{st.check_note}</span> : null}
          </li>
        </ol>
      </section>
    </div>
  );
}
