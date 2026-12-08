import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import AuthLayout from "@/components/auth-layout";
import { supabaseServer } from "@/lib/supabase/server";
import Consent from "./consent";

// Kestrel MCP sign-in (hosted MCP, 8 Dec 2026): Claude Code / Codex sends the person here through Supabase's OAuth
// server with ?authorization_id=. Signed out → Log in, then back here. Signed in → Allow or Cancel (consent.tsx).
export const metadata: Metadata = { title: "Connect Kestrel", robots: { index: false, follow: false } };

export default function ConsentPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  return (
    <AuthLayout title="Connect your AI to Kestrel" sub="Your own Claude Code or Codex works in your Kestrel account. Kestrel does not pay for or see your AI plan.">
      <Suspense fallback={<p className="auth-sub">Checking your sign-in…</p>}>
        <ConsentContent searchParams={searchParams} />
      </Suspense>
    </AuthLayout>
  );
}

async function ConsentContent({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await connection();
  const sp = await searchParams;
  const id = typeof sp.authorization_id === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(sp.authorization_id) ? sp.authorization_id : null;
  if (!id) return <Ended />;
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`);
  const { data: account } = await sb.rpc("my_account");
  const team = (account as { team_name?: string } | null)?.team_name ?? null;
  return <Consent id={id} email={user.email ?? ""} team={team} />;
}

function Ended() {
  return <div className="auth-sent" role="alert"><b>This sign-in link has ended</b><p>Start again from Claude Code or Codex.</p></div>;
}
