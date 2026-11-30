// Pure gate decision + server verification helper for Kestrel admin TOTP MFA (migration 088).

export type AdminMfaStatus = "allow" | "challenge" | "setup";

export type AdminMfaGateState = {
  status: AdminMfaStatus;
  requireMfa: boolean;
  currentLevel: "aal1" | "aal2" | null;
  hasVerifiedFactor: boolean;
};

export function decideAdminMfaGate(input: {
  requireMfa: boolean;
  currentLevel: string | null | undefined;
  hasVerifiedFactor: boolean;
}): AdminMfaGateState {
  const level =
    input.currentLevel === "aal2"
      ? "aal2"
      : input.currentLevel === "aal1"
        ? "aal1"
        : null;

  if (!input.requireMfa || level === "aal2") {
    return {
      status: "allow",
      requireMfa: Boolean(input.requireMfa),
      currentLevel: level,
      hasVerifiedFactor: Boolean(input.hasVerifiedFactor),
    };
  }

  return {
    status: input.hasVerifiedFactor ? "challenge" : "setup",
    requireMfa: true,
    currentLevel: level,
    hasVerifiedFactor: Boolean(input.hasVerifiedFactor),
  };
}

type MfaFactorLite = { id: string; status?: string | null; factor_type?: string | null };

type AdminCheckClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
  auth: {
    mfa: {
      getAuthenticatorAssuranceLevel: () => PromiseLike<{
        data: { currentLevel: string | null } | null;
        error: { message?: string } | null;
      }>;
      listFactors: () => PromiseLike<{
        data: { totp?: MfaFactorLite[]; all?: MfaFactorLite[] } | null;
        error: { message?: string } | null;
      }>;
    };
  };
};

export type AdminMfaAccessResult =
  | { ok: true; gate: AdminMfaGateState }
  | { ok: false; status: 403 | 500; error: string; gate: AdminMfaGateState | null };

export async function checkAdminMfaAccess(sb: AdminCheckClient): Promise<AdminMfaAccessResult> {
  const { data: adminFlag, error: adminErr } = await sb.rpc("is_admin");
  if (adminErr) {
    return { ok: false, status: 500, error: "Could not verify admin access.", gate: null };
  }
  if (adminFlag !== true) {
    return { ok: false, status: 403, error: "Not allowed.", gate: null };
  }

  const { data: reqData, error: reqErr } = await sb.rpc("admin_mfa_required");
  if (reqErr) {
    // Migration 088 may not be applied yet: MFA requirement defaults to OFF.
    if (/admin_mfa_required|schema cache|PGRST202|does not exist/i.test(reqErr.message || "")) {
      return {
        ok: true,
        gate: decideAdminMfaGate({ requireMfa: false, currentLevel: null, hasVerifiedFactor: false }),
      };
    }
    return { ok: false, status: 500, error: "Could not check two-step requirement.", gate: null };
  }

  const requireMfa = reqData === true;
  if (!requireMfa) {
    return {
      ok: true,
      gate: decideAdminMfaGate({ requireMfa: false, currentLevel: null, hasVerifiedFactor: false }),
    };
  }

  const [aalRes, factorsRes] = await Promise.all([
    sb.auth.mfa.getAuthenticatorAssuranceLevel(),
    sb.auth.mfa.listFactors(),
  ]);

  if (aalRes.error || factorsRes.error) {
    return {
      ok: false,
      status: 403,
      error: "Two-step sign-in verification required.",
      gate: decideAdminMfaGate({ requireMfa: true, currentLevel: "aal1", hasVerifiedFactor: false }),
    };
  }

  const verifiedTotp = (factorsRes.data?.totp ?? []).filter((f) => f.status === "verified");
  const gate = decideAdminMfaGate({
    requireMfa: true,
    currentLevel: aalRes.data?.currentLevel ?? null,
    hasVerifiedFactor: verifiedTotp.length > 0,
  });

  if (gate.status !== "allow") {
    return {
      ok: false,
      status: 403,
      error:
        gate.status === "setup"
          ? "Set up two-step sign-in before using admin controls."
          : "Enter your 6-digit two-step code before using admin controls.",
      gate,
    };
  }

  return { ok: true, gate };
}
