import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkAdminMfaAccess, decideAdminMfaGate } from "../src/lib/admin-mfa.ts";

describe("Admin MFA gate decision (088)", () => {
  it("allows when requireMfa is false regardless of aal level or factor presence", () => {
    for (const currentLevel of [null, "aal1", "aal2"]) {
      for (const hasVerifiedFactor of [false, true]) {
        const res = decideAdminMfaGate({ requireMfa: false, currentLevel, hasVerifiedFactor });
        assert.equal(res.status, "allow");
      }
    }
  });

  it("allows when requireMfa is true and session is aal2", () => {
    for (const hasVerifiedFactor of [false, true]) {
      const res = decideAdminMfaGate({ requireMfa: true, currentLevel: "aal2", hasVerifiedFactor });
      assert.equal(res.status, "allow");
      assert.equal(res.currentLevel, "aal2");
    }
  });

  it("challenges with 6-digit code when requireMfa is true, session is not aal2, and factor exists", () => {
    for (const currentLevel of [null, "aal1"]) {
      const res = decideAdminMfaGate({ requireMfa: true, currentLevel, hasVerifiedFactor: true });
      assert.equal(res.status, "challenge");
      assert.equal(res.hasVerifiedFactor, true);
    }
  });

  it("requires TOTP setup when requireMfa is true, session is not aal2, and no verified factor exists", () => {
    for (const currentLevel of [null, "aal1"]) {
      const res = decideAdminMfaGate({ requireMfa: true, currentLevel, hasVerifiedFactor: false });
      assert.equal(res.status, "setup");
      assert.equal(res.hasVerifiedFactor, false);
    }
  });

  it("checkAdminMfaAccess rejects non-admins and gates aal1 admins when require_mfa is true", async () => {
    const nonAdmin = await checkAdminMfaAccess({
      rpc: async () => ({ data: false, error: null }),
      auth: {
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2" }, error: null }),
          listFactors: async () => ({ data: { totp: [] }, error: null }),
        },
      },
    });
    assert.equal(nonAdmin.ok, false);
    if (!nonAdmin.ok) assert.equal(nonAdmin.status, 403);

    const aal1Admin = await checkAdminMfaAccess({
      // After 088, is_admin() is false for this aal1 session; is_admin_account() is still true.
      rpc: async (fn) => ({ data: fn === "is_admin_account" || fn === "admin_mfa_required", error: null }),
      auth: {
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1" }, error: null }),
          listFactors: async () => ({ data: { totp: [{ id: "fac-1", status: "verified" }] }, error: null }),
        },
      },
    });
    assert.equal(aal1Admin.ok, false);
    if (!aal1Admin.ok) {
      assert.equal(aal1Admin.status, 403);
      assert.equal(aal1Admin.gate?.status, "challenge");
    }

    const aal2Admin = await checkAdminMfaAccess({
      rpc: async (fn) => ({ data: ["is_admin", "is_admin_account", "admin_mfa_required"].includes(fn), error: null }),
      auth: {
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2" }, error: null }),
          listFactors: async () => ({ data: { totp: [{ id: "fac-1", status: "verified" }] }, error: null }),
        },
      },
    });
    assert.equal(aal2Admin.ok, true);
  });

  it("migration 088 stays off by default, guards set_admin_mfa_required with aal2, and documents kill switch", () => {
    const sql = readFileSync(new URL("../supabase/migrations/088_admin_mfa.sql", import.meta.url), "utf8");
    assert.match(sql, /require_mfa\s+boolean\s+not\s+null\s+default\s+false/i);
    assert.match(sql, /auth\.jwt\(\)\s*->>\s*'aal'/);
    assert.match(sql, /update public\.admin_security set require_mfa = false/i);
    // is_admin() is redefined so direct admin RPC calls also need aal2 while two-step is on.
    const body = sql.match(/create or replace function public\.is_admin\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/i);
    assert.ok(body, "088 must redefine public.is_admin()");
    assert.match(body[1], /admins where user_id = auth\.uid\(\)/);
    assert.match(body[1], /require_mfa/);
    assert.match(body[1], /'aal2'/);
    // The rollback restores the 009 body.
    const rb = readFileSync(new URL("../supabase/migrations/088_admin_mfa_rollback.sql", import.meta.url), "utf8");
    assert.match(rb, /create or replace function public\.is_admin\(\)[\s\S]*select exists \(select 1 from admins where user_id = auth\.uid\(\)\);/i);
  });

  it("isAdminAccount falls back to is_admin before 088 and fails closed on other errors", async () => {
    const { isAdminAccount } = await import("../src/lib/admin-mfa.ts");
    const pre088 = await isAdminAccount({
      rpc: async (fn) =>
        fn === "is_admin_account"
          ? { data: null, error: { message: "Could not find the function public.is_admin_account without parameters in the schema cache" } }
          : { data: fn === "is_admin", error: null },
    });
    assert.deepEqual(pre088, { admin: true, error: false });
    const broken = await isAdminAccount({ rpc: async () => ({ data: true, error: { message: "connection reset" } }) });
    assert.deepEqual(broken, { admin: false, error: true });
  });
});
