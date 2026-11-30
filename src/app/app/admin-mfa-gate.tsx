"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdminMfaStatus } from "@/lib/admin-mfa";

type EnrollData = {
  factorId: string;
  qrCode: string;
  secret: string;
};

export default function AdminMfaGate({
  mode,
  onVerified,
  toast,
}: {
  mode: Exclude<AdminMfaStatus, "allow">;
  onVerified: () => void;
  toast?: (t: string) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [enrollData, setEnrollData] = useState<EnrollData | null>(null);

  async function startEnroll() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const sb = supabaseBrowser();
      // Remove any abandoned unverified TOTP factors so enroll does not collide.
      const { data: listed } = await sb.auth.mfa.listFactors();
      const unverified = (listed?.all ?? []).filter(
        (f) => f.factor_type === "totp" && f.status !== "verified"
      );
      for (const f of unverified) {
        await sb.auth.mfa.unenroll({ factorId: f.id });
      }

      const { data, error } = await sb.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Kestrel Admin",
      });
      if (error || !data || data.type !== "totp") {
        setErr(error?.message || "Could not start authenticator setup.");
        return;
      }
      setEnrollData({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
    } catch {
      setErr("Could not start authenticator setup.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(trimmed)) {
      setErr("Enter the 6-digit code from your authenticator app.");
      return;
    }

    setBusy(true);
    setErr("");
    try {
      const sb = supabaseBrowser();
      let factorId = enrollData?.factorId ?? "";
      if (!factorId) {
        const { data: listed, error: listErr } = await sb.auth.mfa.listFactors();
        if (listErr) {
          setErr(listErr.message);
          return;
        }
        const verified = (listed?.totp ?? []).find((f) => f.status === "verified");
        if (!verified) {
          setErr("No verified authenticator app found. Set up two-step sign-in first.");
          return;
        }
        factorId = verified.id;
      }

      const { error } = await sb.auth.mfa.challengeAndVerify({
        factorId,
        code: trimmed,
      });
      if (error) {
        setErr(error.message || "Code did not match. Try the current 6-digit code.");
        return;
      }

      setEnrollData(null);
      setCode("");
      toast?.("Two-step sign-in verified.");
      onVerified();
    } catch {
      setErr("Verification failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-page" style={{ maxWidth: 480, margin: "40px auto" }}>
      <section className="join-card" style={{ display: "grid", gap: "14px" }}>
        <div>
          <h2 style={{ margin: "0 0 6px", fontSize: "18px", fontWeight: 600 }}>
            {mode === "setup" ? "Set up two-step sign-in" : "Enter your 6-digit code"}
          </h2>
          <p className="sub" style={{ margin: 0 }}>
            {mode === "setup"
              ? "Two-step sign-in is required for Kestrel admins. Scan the QR code in your authenticator app and enter the 6-digit code."
              : "Admin access requires two-step verification. Enter the current 6-digit code from your authenticator app."}
          </p>
        </div>

        {mode === "setup" && !enrollData ? (
          <div className="join-row">
            <button type="button" className="btn go small" disabled={busy} onClick={() => void startEnroll()}>
              {busy ? "Starting…" : "Set up two-step sign-in"}
            </button>
          </div>
        ) : null}

        {enrollData ? (
          <div style={{ display: "grid", gap: "10px" }}>
            <div style={{ background: "#ffffff", padding: "10px", borderRadius: "12px", width: "fit-content" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={enrollData.qrCode}
                alt="Authenticator QR code"
                width={176}
                height={176}
                style={{ display: "block" }}
              />
            </div>
            <div className="in">
              <span>Setup key (shown once)</span>
              <code style={{ fontSize: "12px", wordBreak: "break-all", userSelect: "all" }}>
                {enrollData.secret}
              </code>
            </div>
          </div>
        ) : null}

        {mode === "challenge" || enrollData ? (
          <form onSubmit={handleVerify} style={{ display: "grid", gap: "10px" }}>
            <label className="in">
              <span>Enter your 6-digit code</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                required
              />
            </label>
            <div className="join-row">
              <button type="submit" className="btn go small" disabled={busy || code.length !== 6}>
                {busy ? "Verifying…" : "Verify"}
              </button>
              {enrollData ? (
                <button
                  type="button"
                  className="link-btn"
                  disabled={busy}
                  onClick={() => {
                    setEnrollData(null);
                    setCode("");
                    setErr("");
                  }}
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        ) : null}

        {err ? (
          <p className="plan-msg" role="alert" style={{ margin: 0, color: "var(--bad, #dc2626)" }}>
            {err}
          </p>
        ) : null}
      </section>
    </div>
  );
}
