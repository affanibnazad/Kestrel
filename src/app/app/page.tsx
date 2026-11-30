import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { checkAdminMfaAccess, isAdminAccount, type AdminMfaGateState } from "@/lib/admin-mfa";
import ClientAppShell from "./client-app";
import type { Account } from "./shell";
import { EXAMPLE_LEADS, toRow, type LeadRow } from "@/lib/leads";

export const metadata: Metadata = { title: "App", robots: { index: false, follow: false } };

// The App needs a signed-in team member. The sign-in check streams in behind Suspense.
// The App's one design is styled under :root[data-look="v2"]: set it while the page is still loading, before anything
// paints, so the App never flashes unstyled. The theme is set here too: "auto" (or nothing saved) on a dark OS
// becomes data-theme="dark", as in lib/look.ts, so the light theme never flashes. A fixed string, no user data.
const LOOK = 'document.documentElement.dataset.look="v2";try{var p=new URLSearchParams(window.location.search);var qt=p.get("theme");var t=qt;if(!t||["auto","light","dark"].indexOf(t)===-1){var l=JSON.parse(localStorage.getItem("kestrel-look")||"{}");t=l&&l.theme;}if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;}else if(window.matchMedia("(prefers-color-scheme: dark)").matches){document.documentElement.dataset.theme="dark";}}catch(e){}';

export default function AppPage({ searchParams }: PageProps<"/app">) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LOOK }} />
      <Suspense fallback={<ClientAppShell email="" loading />}>
        <SignedIn searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Demo account: Strictly isolated, synthetic, zero admin privileges.
const DEMO_ACCOUNT: Account = {
  team_id: "demo",
  team_name: "Example Studio (Demo)",
  role: "owner",
  full_name: "Alex Example (Demo)",
  plan: "trial",
  chosen_plan: null,
  trial_ends_at: "2026-11-19T09:00:00.000Z",
  join_code: null,
  is_admin: false,
  members: [{ name: "Alex Example", email: "alex@example.test", role: "owner", joined_at: "2026-11-12T00:00:00.000Z" }]
};

// Preview only: example social links so the lead rows show their icons.
const DEMO_SOCIALS: Record<string, string>[] = [
  { instagram: "https://instagram.com/northlight.example", linkedin: "https://linkedin.com/company/northlight-example", youtube: "https://youtube.com/@northlight-example" },
  { instagram: "https://instagram.com/harbour.example", tiktok: "https://tiktok.com/@harbour.example", facebook: "https://facebook.com/harbour.example" },
  { linkedin: "https://linkedin.com/company/copperleaf-example", instagram: "https://instagram.com/copperleaf.example" },
  { facebook: "https://facebook.com/masonvale.example" },
  { instagram: "https://instagram.com/fieldhouse.example", x: "https://x.com/fieldhouse_example", linkedin: "https://linkedin.com/company/fieldhouse-example" },
  {},
];

const demoLeads = (): LeadRow[] => EXAMPLE_LEADS.map((l, i) => ({
  ...toRow(l, "demo", true),
  keyword: (l.keyword as string) || null,
  id: `demo-${i}`,
  phone: (l.phone as string) || null,
  socials: (l.socials as Record<string, string>) || DEMO_SOCIALS[i % DEMO_SOCIALS.length],
  created_at: `2026-11-${String(12 - i).padStart(2, "0")}T09:00:00.000Z`,
}) as LeadRow);

async function SignedIn({ searchParams }: { searchParams: PageProps<"/app">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const initialView = typeof sp.view === "string" ? sp.view : "home";
  const isDemoAllowed = process.env.KESTREL_ALLOW_DEMO === "true";
  const isExplicitDemo = isDemoAllowed && (sp.demo === "true" || sp.demo === "1" || sp.preview === "1");

  // Check Supabase authentication
  const user = await currentUser();

  // 1. Authenticated user: Load real workspace, pass demo=undefined so real leads load from database
  if (user) {
    const sb = await supabaseServer();
    const { data, error } = await sb.rpc("my_account");
    if (error || !data) {
      return (
        <main className="app" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100vh", padding: "24px", fontFamily: "var(--font-sf-pro, -apple-system, BlinkMacSystemFont, sans-serif)" }}>
          <div className="join-card" style={{ maxWidth: "480px", width: "100%", padding: "32px", textAlign: "center" }}>
            <h2 style={{ margin: "0 0 12px", fontSize: "20px", fontWeight: 600 }}>Unable to load account</h2>
            <p className="sub" style={{ margin: "0 0 24px", fontSize: "14px", color: "var(--ink-muted, #64748b)" }}>
              {error?.message || "Your workspace details could not be loaded from the database."}
            </p>
            <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
              <a href="/app" className="btn go" style={{ textDecoration: "none" }}>Try again</a>
              <a href="/auth/signout" className="btn glass" style={{ textDecoration: "none" }}>Sign out</a>
            </div>
          </div>
        </main>
      );
    }
    let account = data as Account;
    let adminMfaGate: AdminMfaGateState | null = null;
    // my_account.is_admin comes from is_admin(), which (088) stays false for an admin until the
    // two-step code is entered. Ask is_admin_account so that admin still gets the Owner page with
    // the code screen. Admin data stays locked in the database until the code is verified.
    if (!account.is_admin && (await isAdminAccount(sb)).admin) {
      const mfa = await checkAdminMfaAccess(sb);
      if (!mfa.ok && mfa.gate && mfa.gate.status !== "allow") {
        adminMfaGate = mfa.gate;
        account = { ...account, is_admin: true };
      }
    }
    return <ClientAppShell initialView={initialView} email={user.email ?? ""} account={account} demo={undefined} isDemoMode={false} adminMfaGate={adminMfaGate} />;
  }

  // 2. Unauthenticated with explicit demo mode requested:
  if (isExplicitDemo) {
    return <ClientAppShell initialView={initialView} email="alex@example.test" account={DEMO_ACCOUNT} demo={demoLeads()} isDemoMode={true} />;
  }

  // 3. Unauthenticated without demo mode: Redirect to login with return destination
  const query = typeof sp.view === "string" ? `?view=${encodeURIComponent(sp.view)}` : "";
  const next = encodeURIComponent(`/app${query}`);
  redirect(`/login?next=${next}`);
}
