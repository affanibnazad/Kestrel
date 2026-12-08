"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { consentTrust } from "@/lib/consent-trust";
import { SITE } from "@/lib/site";

type Ask = { client: string; email: string; allowed: boolean; where: string };

// Allow or Cancel for one Claude Code / Codex sign-in. Supabase answers with the address to send the person back to
// (their AI's local sign-in page), with a one-time code on Allow or "access_denied" on Cancel.
export default function Consent({ id, email, team }: { id: string; email: string; team: string | null }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [state, setState] = useState<"loading" | "ask" | "busy" | "ended" | "error">("loading");

  useEffect(() => {
    let live = true;
    supabaseBrowser().auth.oauth.getAuthorizationDetails(id).then(({ data, error }) => {
      if (!live) return;
      if (error || !data) { setState("ended"); return; }
      if ("redirect_url" in data) {
        // Allowed before: Supabase answers straight away. The same trust rule still applies, because one app may have
        // registered several return addresses (allowed once through this computer, then asked again for a website).
        const t = consentTrust(data.redirect_url);
        if (t.allowed) { location.assign(data.redirect_url); return; }
        setAsk({ client: "", email, ...t });
        setState("ask");
        return;
      }
      // Trust where the sign-in goes back to (lib/consent-trust), never the name the app chose for itself.
      setAsk({ client: (data.client?.name || "").slice(0, 60), email: data.user?.email || email, ...consentTrust(data.redirect_uri) });
      setState("ask");
    });
    return () => { live = false; };
  }, [id, email]);

  async function answer(allow: boolean) {
    setState("busy");
    const auth = supabaseBrowser().auth.oauth;
    const { data, error } = allow
      ? await auth.approveAuthorization(id, { skipBrowserRedirect: true })
      : await auth.denyAuthorization(id, { skipBrowserRedirect: true });
    if (error || !data?.redirect_url) { setState("error"); return; }
    location.assign(data.redirect_url);
  }

  if (state === "loading") return <p className="auth-sub">Checking this sign-in…</p>;
  if (state === "ended") return <div className="auth-sent" role="alert"><b>This sign-in link has ended</b><p>Start again from Claude Code or Codex.</p></div>;
  if (ask && !ask.allowed) return (
    <div className="auth-form">
      <div className="auth-sent" role="alert">
        <b>Kestrel does not allow this app</b>
        <p>It would send your Kestrel sign-in to <b>{ask.where}</b>. Kestrel only connects to Claude Code or Codex on this computer, or to Claude.</p>
      </div>
      <button className="btn auth-go" type="button" disabled={state === "busy"} onClick={() => answer(false)}>Cancel</button>
    </div>
  );
  return (
    <div className="auth-form">
      <div className="auth-sent">
        <b>{ask?.client ? <>An app calling itself “{ask.client}”</> : "An app"} wants to use your Kestrel account</b>
        <p>It runs on <b>{ask?.where}</b>.</p>
        <p>Signed in as <b>{ask?.email}</b>{team ? <> in the team <b>{team}</b></> : null}. It can do what you can do in Kestrel: read and change leads, campaigns and replies.</p>
        <p>Only allow this if you started it yourself from your own Claude Code or Codex, and the Kestrel address you added there is <b>{SITE.url}/api/mcp</b>.</p>
      </div>
      <button className="btn go auth-go" type="button" disabled={state === "busy"} onClick={() => answer(true)}>{state === "busy" ? "Connecting…" : "Allow"}</button>
      <button className="btn auth-go" type="button" disabled={state === "busy"} onClick={() => answer(false)}>Cancel</button>
      {state === "error" ? <p className="login-note bad" role="alert">Kestrel could not finish this sign-in. Start again from Claude Code or Codex.</p> : null}
    </div>
  );
}
