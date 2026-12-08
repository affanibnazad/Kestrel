import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "../src/lib/safe-next.ts";

// After Log in, where to go: an App page, or the Kestrel MCP sign-in approval page (hosted MCP, 8 Dec 2026). Nothing else.
describe("safeNext", () => {
  it("keeps an App page", () => assert.equal(safeNext("/app?view=mcp"), "/app?view=mcp"));
  it("keeps the MCP approval page", () => assert.equal(safeNext("/oauth/consent?authorization_id=ab12-cd34_EF"), "/oauth/consent?authorization_id=ab12-cd34_EF"));
  it("drops another site", () => assert.equal(safeNext("https://evil.example/oauth/consent?authorization_id=abcdef12"), "/app"));
  it("drops a protocol-relative address", () => assert.equal(safeNext("//evil.example/x"), "/app"));
  it("drops extra parameters on the approval page", () => assert.equal(safeNext("/oauth/consent?authorization_id=abcdef12&x=1"), "/app"));
  it("drops empty", () => assert.equal(safeNext(""), "/app"));
});
