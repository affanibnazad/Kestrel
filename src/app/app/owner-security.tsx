"use client";

import { useCallback, useEffect, useState } from "react";
import { askConfirm } from "@/components/dialog";
import { supabaseBrowser } from "@/lib/supabase/client";

type EnrollBox = {
  factorId: string;
  qrCode: string;
  secret: string;
};

type FactorInfo = {
  id: string;
  friendlyName: string | null;
  status: string;
};

export default function OwnerSecurity({
  demo,
  toast,
}: {
  demo?: boolean;
  toast: (t: string) => void;
}) {
  const [loading, setLoading] = useState(() => !demo);
  const [missing088, setMissing088] = useState(false);
  const [requireMfa, setRequireMfa] = useState(false);
  const [currentLevel, setCurrentLevel] = useState<string>("aal1");
  const [factors, setFactors] = useState<FactorInfo[]>([]);
  const [enrollBox, setEnrollBox] = useState<EnrollBox | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const reload = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (demo) return;
    let active = true;
    void (async () => {
      try {
        const sb = supabaseBrowser();
        const [reqRes, aalRes, facRes] = await Promise.all([
          sb.rpc("admin_mfa_required"),
          sb.auth.mfa.getAuthenticatorAssuranceLevel(),
          sb.auth.mfa.listFactors(),
        ]);
        if (!active) return;

        if (reqRes.error) {
          if (/admin_mfa_required|schema cache|PGRST202/i.test(reqRes.error.message)) {
            setMissing088(true);
            setRequireMfa(false);
          } else {
            setErr(reqRes.error.message);
          }
        } else {
          setMissing088(false);
          setRequireMfa(reqRes.data === true);
        }

        setCurrentLevel(aalRes.data?.currentLevel || "aal1");
        const verified = (facRes.data?.totp ?? [])
          .filter((f) => f.status === "verified")
          .map((f) => ({
            id: f.id,
            friendlyName: f.friendly_name ?? null,
            status: f.status,
          }));
        setFactors(verified);
      } catch {
        if (!active) return;
        setErr("Could not load two-step sign-in status.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [demo, refreshKey]);

  async function startEnroll() {
    if (demo || busy) return;
    setBusy(true);
    setErr("");
    try {
      const sb = supabaseBrowser();
      const { data: existing } = await sb.auth.mfa.listFactors();
      const unverified = (existing?.all ?? []).filter(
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
        setErr(error?.message || "Could not create authenticator enrollment.");
        return;
      }
      setEnrollBox({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setCode("");
    } catch {
      setErr("Could not create authenticator enrollment.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    if (demo || busy) return;
    const trimmed = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(trimmed)) {
      setErr("Enter a 6-digit authenticator code.");
      return;
    }

    const factorId = enrollBox?.factorId || factors[0]?.id || "";
    if (!factorId) {
      setErr("Set up an authenticator app first.");
      return;
    }

    setBusy(true);
    setErr("");
    try {
      const { error } = await supabaseBrowser().auth.mfa.challengeAndVerify({
        factorId,
        code: trimmed,
      });
      if (error) {
        setErr(error.message || "Code did not match.");
        return;
      }
      setEnrollBox(null);
      setCode("");
      toast("Authenticator verified. Session upgraded to aal2.");
      reload();
    } catch {
      setErr("Verification failed.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleRequire() {
    if (demo || busy || missing088) return;
    const next = !requireMfa;
    if (!next) {
      const ok = await askConfirm(
        "Turn off the two-step sign-in requirement for Kestrel admins?",
        { ok: "Turn off" }
      );
      if (!ok) return;
    }

    setBusy(true);
    setErr("");
    try {
      const { data, error } = await supabaseBrowser().rpc("set_admin_mfa_required", {
        on_flag: next,
      });
      if (error) {
        setErr(error.message);
        return;
      }
      setRequireMfa(data === true);
      toast(data === true ? "Two-step sign-in is now required for admins." : "Two-step sign-in is now off.");
    } catch {
      setErr("Could not update two-step sign-in setting.");
    } finally {
      setBusy(false);
    }
  }

  if (demo) {
    return <p className="plan-msg">Two-step sign-in requires a live admin session.</p>;
  }
  if (loading) {
    return <p className="sub">Loading two-step sign-in status…</p>;
  }

  const hasFactor = factors.length > 0;
  const isAal2 = currentLevel === "aal2";

  return (
    <div style={{ display: "grid", gap: "16px", marginTop: "12px", maxWidth: 640 }}>
      {missing088 ? (
        <p className="plan-msg" role="alert" style={{ margin: 0 }}>
          Two-step sign-in requires database update 088.
        </p>
      ) : null}

      <section className="join-card" style={{ display: "grid", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <div>
            <b>Two-step sign-in</b>
            <p className="sub" style={{ margin: "4px 0 0" }}>
              Session assurance: <b>{currentLevel}</b> · Enrolled apps: <b>{factors.length}</b> · Policy:{" "}
              <b>{requireMfa ? "Required (ON)" : "Optional (OFF)"}</b>
            </p>
          </div>
          <button
            type="button"
            className={`btn small ${requireMfa ? "glass" : "go"}`}
            disabled={busy || missing088 || (!requireMfa && !isAal2)}
            onClick={() => void toggleRequire()}
            title={!requireMfa && !isAal2 ? "Verify a 6-digit code in this session first." : undefined}
          >
            {requireMfa ? "Turn off requirement" : "Require for admins"}
          </button>
        </div>

        {!requireMfa && !isAal2 && !missing088 ? (
          <p className="plan-msg" style={{ margin: 0 }}>
            Verify your 6-digit authenticator code first to turn on two-step sign-in (prevents lockouts).
          </p>
        ) : null}

        {!hasFactor && !enrollBox ? (
          <div className="join-row">
            <button type="button" className="btn small go" disabled={busy} onClick={() => void startEnroll()}>
              {busy ? "Preparing…" : "Set up authenticator app"}
            </button>
          </div>
        ) : null}

        {enrollBox ? (
          <div style={{ display: "grid", gap: "10px" }}>
            <p className="sub" style={{ margin: 0 }}>
              Scan this QR code in Google Authenticator, 1Password, or Apple Passwords, then verify below.
            </p>
            <div style={{ background: "#ffffff", padding: "10px", borderRadius: "12px", width: "fit-content" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={enrollBox.qrCode}
                alt="Two-step authenticator QR code"
                width={176}
                height={176}
                style={{ display: "block" }}
              />
            </div>
            <div className="in">
              <span>Setup key (shown once)</span>
              <code style={{ fontSize: "12px", wordBreak: "break-all", userSelect: "all" }}>
                {enrollBox.secret}
              </code>
            </div>
          </div>
        ) : null}

        {enrollBox || (hasFactor && !isAal2) ? (
          <form onSubmit={verifyCode} style={{ display: "grid", gap: "10px", maxWidth: 280 }}>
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
              <button type="submit" className="btn small go" disabled={busy || code.length !== 6}>
                {busy ? "Verifying…" : enrollBox ? "Verify & save" : "Verify session"}
              </button>
              {enrollBox ? (
                <button
                  type="button"
                  className="link-btn"
                  disabled={busy}
                  onClick={() => {
                    setEnrollBox(null);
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

        {hasFactor && isAal2 && !enrollBox ? (
          <div className="join-row">
            <span className="sub">This session is verified (aal2).</span>
            <button type="button" className="btn small glass" disabled={busy} onClick={() => void startEnroll()}>
              Add another authenticator
            </button>
          </div>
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
