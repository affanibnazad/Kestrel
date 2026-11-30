"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import OwnerView from "@/app/app/owner-view";
import AdminMfaGate from "@/app/app/admin-mfa-gate";
import type { AdminMfaGateState } from "@/lib/admin-mfa";

export default function AdminShell({
  email,
  mfaGate,
}: {
  email: string;
  mfaGate?: AdminMfaGateState | null;
}) {
  const [toast, setToast] = useState("");
  const router = useRouter();
  const locked = Boolean(mfaGate && mfaGate.status !== "allow");

  return (
    <div className="app-shell">
      <main className="app-main" style={{ marginLeft: 0, width: "100%", maxWidth: "1280px", margin: "0 auto" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            padding: "16px 0 12px",
            borderBottom: "1px solid var(--line, var(--ds-border-subtle))",
            marginBottom: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ fontWeight: 600, fontSize: "15px" }}>Kestrel Admin</span>
            <span className="tag ok">Platform Admin</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {email ? <span className="muted" style={{ fontSize: "13px" }}>{email}</span> : null}
            <Link className="btn glass small" href="/app">
              Back to App
            </Link>
          </div>
        </div>

        {toast ? (
          <div className="toast" role="status" onClick={() => setToast("")}>
            {toast}
          </div>
        ) : null}

        {locked && mfaGate && mfaGate.status !== "allow" ? (
          <AdminMfaGate
            mode={mfaGate.status}
            toast={setToast}
            onVerified={() => {
              router.refresh();
              window.location.reload();
            }}
          />
        ) : (
          <OwnerView toast={setToast} demo={false} mfaGate={mfaGate} />
        )}
      </main>
    </div>
  );
}
