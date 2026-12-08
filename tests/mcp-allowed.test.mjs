import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mcpAllowed } from "../src/lib/plans.ts";

// Kestrel MCP on every plan, including the free trial (Affan, 8 Dec 2026). An ended trial or plan is blocked.
describe("mcpAllowed", () => {
  it("lets an active trial use MCP", () => assert.equal(mcpAllowed({ plan: "trial", active: true }), true));
  it("blocks an ended trial", () => assert.equal(mcpAllowed({ plan: "trial", active: false }), false));
  it("lets a paid plan use MCP", () => assert.equal(mcpAllowed({ plan: "pro", active: true }), true));
  it("blocks no account", () => assert.equal(mcpAllowed(null), false));
});
