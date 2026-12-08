import test from "node:test";
import assert from "node:assert/strict";
import { signatureParts } from "../src/lib/billing/paddle.ts";

// Paddle-Signature header parsing (database 20261207b checks the HMAC itself).
test("splits a Paddle-Signature header", () => {
  const h1 = "eb4d0dc8853be92b7f063b9f3ba5233eb920a09459b6e6b2c26705b4364db151";
  assert.deepEqual(signatureParts(`ts=1671552777;h1=${h1}`), { ts: "1671552777", h1 });
  assert.deepEqual(signatureParts(`ts=1671552777; h1=${h1.toUpperCase()}`), { ts: "1671552777", h1 });
});

test("missing parts come back empty", () => {
  assert.deepEqual(signatureParts(""), { ts: "", h1: "" });
  assert.deepEqual(signatureParts("h1=abc"), { ts: "", h1: "abc" });
});
