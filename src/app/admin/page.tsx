import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { checkAdminMfaAccess, isAdminAccount } from "@/lib/admin-mfa";
import AdminShell from "./admin-shell";

export const metadata = {
  title: "Admin Portal — Kestrel",
};

async function AdminGate() {
  await connection();
  const user = await currentUser();
  if (!user) redirect("/login?next=/admin");

  const sb = await supabaseServer();
  // is_admin_account, not is_admin: with two-step on, is_admin() is false until the code is entered.
  const { admin: isAdmin } = await isAdminAccount(sb);
  if (!isAdmin) redirect("/app");

  const mfa = await checkAdminMfaAccess(sb);
  const mfaGate = !mfa.ok ? mfa.gate : null;

  return <AdminShell email={user.email ?? ""} mfaGate={mfaGate} />;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="app-shell" />}>
      <AdminGate />
    </Suspense>
  );
}
