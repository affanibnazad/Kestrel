import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";
import { SUPABASE_KEY, SUPABASE_URL, supabaseReady } from "@/lib/supabase/config";
import { serverSecret } from "@/lib/assistant-server";

// Log in with a username and password. The browser never learns the email behind a username: this route asks the
// database for it (login_email_for needs the mail server secret), then signs in on the server, which sets the usual
// sign-in cookies. An unknown username and a wrong password get the same answer, so nobody can test which usernames exist.
// Email + password does not come here: the browser signs in with Supabase directly.
const USERNAME = /^[a-z0-9][a-z0-9_.]{2,29}$/;
const WRONG = "Wrong username or password.";

export async function POST(req: NextRequest) {
  if (!supabaseReady) return NextResponse.json({ error: "Sign-in is not connected yet." }, { status: 503 });
  // Same-site form posts only (a page on another site must not be able to sign someone in here).
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const body = await req.json().catch(() => null) as { username?: unknown; password?: unknown } | null;
  const username = typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!USERNAME.test(username) || username.includes("..") || !password || password.length > 200) {
    return NextResponse.json({ error: WRONG }, { status: 400 });
  }
  const secret = serverSecret();
  if (secret.length < 32) return NextResponse.json({ error: "Username login is not set up on the server yet. Use your email." }, { status: 503 });

  const lookup = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data: email, error: lookupError } = await lookup.rpc("login_email_for", { server_secret: secret, p_username: username });
  if (lookupError) {
    console.error("username-login lookup failed:", lookupError.message);
    return NextResponse.json({ error: "Username login is not available right now. Use your email." }, { status: 503 });
  }
  if (typeof email !== "string" || !email) return NextResponse.json({ error: WRONG }, { status: 401 });

  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (/rate limit/i.test(error.message)) return NextResponse.json({ error: "Too many tries just now. Please wait a few minutes and try again." }, { status: 429 });
    if (/email not confirmed/i.test(error.message)) return NextResponse.json({ error: "Open the confirmation email we sent you first, then log in." }, { status: 401 });
    return NextResponse.json({ error: WRONG }, { status: 401 });
  }
  return NextResponse.json({ ok: true });
}
