import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Service Matching Step 6: the real needsApproval() rule and the real source files, no mocks.
import { needsApproval } from "@/lib/leads";

describe("needsApproval", () => {
  it("a Good lead that is not approved waits for approval", () => {
    assert.equal(needsApproval({ status: "new", verdict: "Good", outreach_approved: false }), true);
    assert.equal(needsApproval({ status: "kept", verdict: "Good" }), true);
  });
  it("approved, removed, Maybe, No and unscored leads do not wait", () => {
    assert.equal(needsApproval({ status: "new", verdict: "Good", outreach_approved: true }), false);
    assert.equal(needsApproval({ status: "removed", verdict: "Good", outreach_approved: false }), false);
    assert.equal(needsApproval({ status: "new", verdict: "Maybe", outreach_approved: false }), false);
    assert.equal(needsApproval({ status: "new", verdict: "No", outreach_approved: false }), false);
    assert.equal(needsApproval({ status: "new", verdict: null, outreach_approved: false }), false);
  });
});

describe("one rule for every approval count", () => {
  const shell = readFileSync("src/app/app/shell.tsx", "utf8");
  const brain = readFileSync("src/app/app/lead-brain/LeadBrainView.tsx", "utf8");
  const review = readFileSync("src/app/app/review.tsx", "utf8");

  it("Leads has a To approve tab that uses needsApproval", () => {
    assert.match(shell, /\["approve", "To approve", "okcircle"\]/);
    assert.match(shell, /approve: needsApproval/);
  });
  it("the Lead Brain badge uses needsApproval", () => {
    assert.match(shell, /count: leads\.filter\(needsApproval\)\.length/);
  });
  it("Lead Brain's You approve step uses needsApproval and links to the tab", () => {
    assert.match(brain, /needsApproval\(lead\)\) at = "approve"/);
    assert.match(brain, /onOpenApprove/);
    assert.match(shell, /onOpenApprove=\{\(\) => pick\("approve"\)\}/);
  });
  it("Review one by one opens in approve mode on the To approve tab", () => {
    assert.match(shell, /mode=\{view === "approve" \? "approve" : "fit"\}/);
    assert.match(review, /\["Approve", "1"\], \["Reject", "2"\]/);
    assert.match(review, /v === "Reject" \? \{ verdict: "No", outreach_approved: false/);
  });
});
