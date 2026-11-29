import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { testStoredResendKey, type MailConfigRpcClient } from "@/lib/platform-mail";

export async function POST() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const sb = await supabaseServer();
  const { data: admin } = await sb.rpc("is_admin");
  if (admin !== true) return NextResponse.json({ error: "Only Kestrel admins can test platform keys." }, { status: 403 });

  const res = await testStoredResendKey({
    sb: sb as unknown as MailConfigRpcClient,
    serverSecret: process.env.MAIL_SERVER_SECRET || "",
  });

  return NextResponse.json(res.body, { status: res.status });
}
