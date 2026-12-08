import test from "node:test";
import assert from "node:assert/strict";
import { needsPlan, shouldOpenPlan } from "../src/lib/plan-gate.ts";

const owner = { active: false, role: "owner" };
test("a team with no active plan needs one", () => {
  assert.equal(needsPlan(owner, false), true);
  assert.equal(needsPlan({ active: true, role: "owner" }, false), false);
  assert.equal(needsPlan(null, false), false);
});
test("a team locked by Kestrel shows the lock, not the plan page", () => {
  assert.equal(needsPlan(owner, true), false);
  assert.equal(shouldOpenPlan(owner, true, "home", false), false);
});
test("a new owner lands on Choose a plan", () => {
  assert.equal(shouldOpenPlan(owner, false, "home", false), true);
});
test("an address that asks for a page wins", () => {
  assert.equal(shouldOpenPlan(owner, false, "home", true), false);
  assert.equal(shouldOpenPlan(owner, false, "all", false), false);
});
test("a member who joined by link is not sent to the plan page", () => {
  assert.equal(shouldOpenPlan({ active: false, role: "researcher" }, false, "home", false), false);
  assert.equal(shouldOpenPlan({ active: true, role: "researcher" }, false, "home", false), false);
});
