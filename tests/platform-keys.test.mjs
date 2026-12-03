import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildKeysEnvStatusBody,
  getMailConfig,
  mailEnvFallbackFlags,
  redactKeyText,
  testStoredResendKey,
} from "@/lib/platform-mail";

const TEST_SECRET = "1234567890123456789012345678901234";

describe("Platform keys & mail config (Job 5)", () => {
  it("getMailConfig uses DB key and inbox when present in platform_mail_config", async () => {
    const sb = {
      rpc: async (fn, args) => {
        assert.equal(fn, "platform_mail_config");
        assert.equal(args?.server_secret, TEST_SECRET);
        return { data: { resend_key: "re_db_stored_key_1234567890", contact_inbox: "db-inbox@kestrelleads.com" }, error: null };
      },
    };
    const cfg = await getMailConfig({
      sb,
      serverSecret: TEST_SECRET,
      env: { RESEND_API_KEY: "re_env_fallback_9999999999", CONTACT_INBOX: "env-inbox@kestrelleads.com" },
    });
    assert.equal(cfg.resendKey, "re_db_stored_key_1234567890");
    assert.equal(cfg.contactInbox, "db-inbox@kestrelleads.com");
    assert.equal(cfg.source, "db");
  });

  it("getMailConfig falls back to env when DB is empty or errors", async () => {
    const emptySb = {
      rpc: async () => ({ data: { resend_key: null, contact_inbox: null }, error: null }),
    };
    const cfgEmpty = await getMailConfig({
      sb: emptySb,
      serverSecret: TEST_SECRET,
      env: { RESEND_API_KEY: "re_env_key_12345678901234", CONTACT_INBOX: "support@kestrelleads.com" },
    });
    assert.equal(cfgEmpty.resendKey, "re_env_key_12345678901234");
    assert.equal(cfgEmpty.contactInbox, "support@kestrelleads.com");
    assert.equal(cfgEmpty.source, "env");

    const errorSb = {
      rpc: async () => ({ data: null, error: { message: "function platform_mail_config does not exist" } }),
    };
    const cfgErr = await getMailConfig({
      sb: errorSb,
      serverSecret: TEST_SECRET,
      env: { RESEND_API_KEY: "re_env_key_12345678901234", CONTACT_INBOX: "support@kestrelleads.com" },
    });
    assert.equal(cfgErr.resendKey, "re_env_key_12345678901234");
    assert.equal(cfgErr.contactInbox, "support@kestrelleads.com");
    assert.equal(cfgErr.source, "env");
  });

  it("getMailConfig returns empty strings when both DB and env are empty", async () => {
    const emptySb = {
      rpc: async () => ({ data: { resend_key: null, contact_inbox: null }, error: null }),
    };
    const cfg = await getMailConfig({ sb: emptySb, serverSecret: TEST_SECRET, env: {} });
    assert.equal(cfg.resendKey, "");
    assert.equal(cfg.contactInbox, "");
    assert.equal(cfg.source, "none");
  });

  it("no /api/owner/keys/* response body ever contains the stored Resend key or env secrets", async () => {
    const secretKey = "re_super_secret_value_abcdef123456";
    const recorded = [];
    const sbOk = {
      rpc: async (fn, args) => {
        if (fn === "platform_mail_config") return { data: { resend_key: secretKey, contact_inbox: null }, error: null };
        if (fn === "record_resend_check") { recorded.push(args); return { data: null, error: null }; }
        return { data: null, error: null };
      },
    };

    // 1. Success response
    const resOk = await testStoredResendKey({
      sb: sbOk,
      serverSecret: TEST_SECRET,
      fetchFn: async () => new Response(JSON.stringify({ data: [{ id: "d1", name: "kestrelleads.com" }] }), { status: 200 }),
    });
    assert.equal(resOk.status, 200);
    assert.equal(resOk.body.ok, true);
    assert.ok(!JSON.stringify(resOk.body).includes(secretKey), "success body must never leak key");

    // 2. Network error echoing the key in Error message -> must be redacted from response and audit
    const resErr = await testStoredResendKey({
      sb: sbOk,
      serverSecret: TEST_SECRET,
      fetchFn: async () => {
        throw new Error(`Request failed with Bearer ${secretKey} and ${secretKey}`);
      },
    });
    assert.equal(resErr.status, 200);
    assert.equal(resErr.body.ok, false);
    assert.ok(!JSON.stringify(resErr.body).includes(secretKey), "error response must redact stored key");
    assert.ok(!JSON.stringify(recorded).includes(secretKey), "audit record must redact stored key");

    // 3. Status route returns only booleans, never secret strings
    const statusBody = buildKeysEnvStatusBody({
      RESEND_API_KEY: secretKey,
      CONTACT_INBOX: "hello@kestrelleads.com",
      MAIL_SERVER_SECRET: TEST_SECRET,
      VERIFIER_URL: "https://check.example.com",
      VERIFIER_SECRET: "verifier-secret-value-1234567890",
    });
    assert.deepEqual(statusBody, { envFallback: { resend: true, contactInbox: true, verifier: true } });
    assert.ok(!JSON.stringify(statusBody).includes(secretKey));
    assert.ok(!JSON.stringify(statusBody).includes(TEST_SECRET));
    assert.deepEqual(mailEnvFallbackFlags({}), { resend: false, contactInbox: false, verifier: false });
    assert.equal(redactKeyText(`bad Bearer ${secretKey}`, [secretKey]), "bad Bearer [redacted]");
  });
});
