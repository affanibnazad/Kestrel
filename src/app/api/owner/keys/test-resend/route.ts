import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { checkAdminMfaAccess } from "@/lib/admin-mfa";
import { testStoredResendKey, type MailConfigRpcClient } from "@/lib/platform-mail";

export async function POST() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const sb = await supabaseServer();
  const gate = await checkAdminMfaAccess(sb);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const res = await testStoredResendKey({
    sb: sb as unknown as MailConfigRpcClient,
    serverSecret: process.env.MAIL_SERVER_SECRET || "",
  });

  return NextResponse.json(res.body, { status: res.status });
}
