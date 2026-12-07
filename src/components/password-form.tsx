"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

// Set or change the signed-in person's Kestrel password (Your profile, and the page a reset email opens).
// Supabase stores only a hash. 8 to 72 characters: 72 is the most bcrypt reads, so a longer one would be cut silently.
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export function passwordProblem(pw: string, again: string): string | null {
  if (pw.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (new TextEncoder().encode(pw).length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (pw !== again) return "The two passwords are not the same.";
  return null;
}

export function friendlyPasswordError(message: string): string {
  if (/same.*(old|previous)|should be different/i.test(message)) return "That is already your password. Choose a new one.";
  if (/weak|pwned|leaked|compromised/i.test(message)) return "That password is too easy to guess or has appeared in a data leak. Choose another.";
  if (/reauthentic|recent login|session.*(missing|expired)|not.*logged in|Auth session missing/i.test(message))
    return "For safety, sign in again (email link or Google), then set your password.";
  if (/rate limit/i.test(message)) return "Too many tries just now. Please wait a few minutes.";
  return message;
}

export default function PasswordForm({ submitLabel = "Save password", onDone }: { submitLabel?: string; onDone?: () => void }) {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(pw, again);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    setBusy(true); setMsg(null);
    const { error } = await supabaseBrowser().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: friendlyPasswordError(error.message) }); return; }
    setPw(""); setAgain("");
    setMsg({ ok: true, text: "Password saved. Next time you can log in with your email and this password." });
    onDone?.();
  }

  return (
    <form className="auth-form" onSubmit={save}>
      <label className="in"><span>New password</span>
        <input type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <label className="in"><span>Type it again</span>
        <input type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>
      <button className="btn go auth-go" type="submit" disabled={busy}>{busy ? "Saving…" : submitLabel}</button>
      {msg ? <p className={`login-note${msg.ok ? "" : " bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p> : null}
    </form>
  );
}

// Your profile: the username that can be typed instead of the email on Log in. Empty = no username.
export function UsernameForm() {
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const sb = supabaseBrowser();
    sb.auth.getUser().then(({ data }) => data.user
      ? sb.from("usernames").select("username").eq("user_id", data.user.id).maybeSingle()
      : null)
      .then((r) => { const u = (r?.data as { username?: string } | null)?.username ?? ""; setName(u); setSaved(u); })
      .catch(() => setSaved(""));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { data, error } = await supabaseBrowser().rpc("set_my_username", { p_username: name });
    setBusy(false);
    if (error) {
      const m = /USERNAME_\w+:\s*(.*)$/.exec(error.message);
      setMsg({ ok: false, text: m ? m[1] : /set_my_username|schema cache/i.test(error.message) ? "Usernames are not switched on yet." : error.message });
      return;
    }
    const u = typeof data === "string" ? data : "";
    setName(u); setSaved(u);
    setMsg({ ok: true, text: u ? `Saved. You can log in with "${u}" and your password.` : "Username removed. Log in with your email." });
  }

  return (
    <form className="auth-form" onSubmit={save}>
      <label className="in"><span>Username</span>
        <input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} disabled={saved === null} maxLength={30}
          autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="for example affan.norven" /></label>
      <button className="btn glass small" type="submit" disabled={busy || saved === null || name.trim() === (saved ?? "")}>{busy ? "Saving…" : "Save username"}</button>
      {msg ? <p className={`login-note${msg.ok ? "" : " bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p> : null}
    </form>
  );
}
