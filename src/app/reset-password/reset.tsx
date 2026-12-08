"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import PasswordForm from "@/components/password-form";

// Only for someone the reset link has just signed in. Without a session there is nothing to change.
export default function ResetPassword() {
  const [state, setState] = useState<"checking" | "in" | "out" | "done">("checking");
  useEffect(() => {
    supabaseBrowser().auth.getUser().then(({ data }) => setState(data.user ? "in" : "out")).catch(() => setState("out"));
  }, []);

  if (state === "checking") return <p className="login-note">One moment…</p>;
  if (state === "out") return (
    <div className="auth-sent"><b>This link has expired or was already used</b>
      <p>Go to <Link href="/login">Log in</Link>, type your email and click <b>Forgot password?</b> to get a new link.</p></div>
  );
  if (state === "done") return (
    <div className="auth-sent"><b>Password saved</b><p>From now on you can log in with your email and this password.</p>
      <p><Link className="btn go auth-go" href="/app">Open Kestrel</Link></p></div>
  );
  return <PasswordForm onDone={() => setState("done")} />;
}
