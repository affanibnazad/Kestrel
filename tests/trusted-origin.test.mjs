import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { trustedOrigin } from "../src/lib/trusted-origin.ts";

// The hosted MCP sends the person's sign-in token to Kestrel's own routes and names its own address in discovery.
// That address never comes from the request's Host header: only Kestrel's site, an origin set in KESTREL_APP_ORIGIN
// (staging), or localhost while developing.
describe("trustedOrigin", () => {
  it("keeps kestrelleads.com", () => assert.equal(trustedOrigin("https://kestrelleads.com/api/mcp", {}), "https://kestrelleads.com"));
  it("replaces any other host with kestrelleads.com", () => assert.equal(trustedOrigin("https://evil.example/api/mcp", {}), "https://kestrelleads.com"));
  it("keeps the configured origin", () => assert.equal(trustedOrigin("https://staging.example.app/api/mcp", { KESTREL_APP_ORIGIN: "https://staging.example.app" }), "https://staging.example.app"));
  it("keeps localhost while developing", () => assert.equal(trustedOrigin("http://localhost:3000/api/mcp", { NODE_ENV: "development" }), "http://localhost:3000"));
  it("refuses localhost in production", () => assert.equal(trustedOrigin("http://localhost:3000/api/mcp", { NODE_ENV: "production" }), "https://kestrelleads.com"));
});
