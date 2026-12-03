import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { checkAdminMfaAccess } from "@/lib/admin-mfa";
import { buildKeysEnvStatusBody } from "@/lib/platform-mail";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const sb = await supabaseServer();
  const gate = await checkAdminMfaAccess(sb);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  return NextResponse.json(buildKeysEnvStatusBody());
}
