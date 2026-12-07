"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// The client types their name and accepts. The version is the one this page showed (database 20261208b): if the team
// changed the proposal since, nothing is accepted and the page reloads with the new text.
export default function AcceptForm({ token, version, team }: { token: string; version: string; team: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function accept(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) { setMsg("Type your name to accept."); return; }
    setBusy(true); setMsg("");
    const r = await fetch("/api/proposals/accept", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, name, version }) })
      .then((x) => x.json()).catch(() => null) as { ok?: boolean; status?: string; error?: string } | null;
    setBusy(false);
    if (r?.ok || r?.status === "accepted") { router.refresh(); return; }
    if (r?.status === "changed") { setMsg(`${team} has just changed this proposal. Read the new version, then accept.`); router.refresh(); return; }
    setMsg(r?.error || (r?.status === "missing" || r?.status === "withdrawn" ? "This proposal is no longer available." : "Could not accept just now. Try again in a minute."));
  }
  return (
    <form className="prop-accept" onSubmit={accept}>
      <label className="prop-field">
        <span>Your name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" required />
      </label>
      <button className="btn go" type="submit" disabled={busy}>{busy ? "Accepting…" : "Accept"}</button>
      {msg ? <p className="prop-msg" role="status">{msg}</p> : null}
    </form>
  );
}
