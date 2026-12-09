import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { consentTrust } from "../src/lib/consent-trust.ts";

// Kestrel MCP approval page: any app can register itself with any name, so the page trusts where the sign-in goes
// back to, not the name. This computer (Claude Code, Codex) and Claude's own sites are allowed; anything else is refused.
describe("consentTrust", () => {
  it("allows this computer (127.0.0.1)", () => assert.deepEqual(consentTrust("http://127.0.0.1:53999/cb"), { allowed: true, where: "this computer" }));
  it("allows localhost", () => assert.equal(consentTrust("http://localhost:3118/callback").allowed, true));
  it("allows [::1]", () => assert.equal(consentTrust("http://[::1]:5000/cb").allowed, true));
  it("allows claude.ai over https", () => assert.deepEqual(consentTrust("https://claude.ai/api/mcp/auth_callback"), { allowed: true, where: "claude.ai" }));
  it("allows the Claude desktop app", () => assert.deepEqual(consentTrust("claude://claude.ai/mcp-auth-callback/sdk"), { allowed: true, where: "the Claude app on this computer" }));
  it("refuses a claude:// link to another host", () => assert.equal(consentTrust("claude://evil.example/mcp-auth-callback/sdk").allowed, false));
  it("refuses a claude:// link to another path", () => assert.equal(consentTrust("claude://claude.ai/other").allowed, false));
  it("refuses another app's own link", () => assert.equal(consentTrust("evil://claude.ai/mcp-auth-callback/sdk").allowed, false));
  it("refuses another website", () => assert.deepEqual(consentTrust("https://evil.example/cb"), { allowed: false, where: "evil.example" }));
  it("refuses a look-alike", () => assert.equal(consentTrust("https://claude.ai.evil.example/cb").allowed, false));
  it("refuses claude.ai over http", () => assert.equal(consentTrust("http://claude.ai/cb").allowed, false));
  it("refuses nonsense", () => assert.equal(consentTrust("not a url").allowed, false));
});
