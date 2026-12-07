import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Extension 2.10.2: website reading never reaches a private network address, even through a redirect
// (extension/core/lib.js, real code). The browser normalises hosts first, so these use new URL(...).hostname / .href.
const require = createRequire(import.meta.url);
const L = require("../extension/core/lib.js");
const host = (u) => new URL(u).hostname;
const blocked = (u) => L.PRIVATE_URL_RES.some((re) => new RegExp(re).test(new URL(u).href));

const PRIVATE = ["http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://[::ffff:127.0.0.1]/", "http://[::1]:8080/",
  "http://[fe80::1]/", "http://[fd00::5]/", "http://10.1.2.3/", "http://172.16.0.1/", "http://172.31.255.1/", "http://192.168.1.1/admin",
  "http://169.254.169.254/latest/meta-data", "http://100.64.0.1/", "http://0.0.0.0/", "http://224.0.0.1/", "http://localhost:3000/",
  "http://localhost./", "http://router.local/", "http://nas.internal/", "http://box.home.arpa/"];
const PUBLIC = ["https://example.com/", "https://10.example.com/", "https://fcbank.com/", "https://172.32.0.1/", "https://100.63.1.1/",
  "https://8.8.8.8/", "https://localhost-tools.com/", "https://my.local.example.com/"];

describe("isPrivateHost", () => {
  for (const u of PRIVATE) it(`private: ${u}`, () => assert.equal(L.isPrivateHost(host(u)), true));
  for (const u of PUBLIC) it(`public: ${u}`, () => assert.equal(L.isPrivateHost(host(u)), false));
  it("public IPv6 is allowed by the host check", () => assert.equal(L.isPrivateHost(host("http://[2606:4700::1111]/")), false));
});

describe("browser block patterns (PRIVATE_URL_RES)", () => {
  for (const u of PRIVATE) it(`blocks ${u}`, () => assert.equal(blocked(u), true));
  for (const u of PUBLIC) it(`lets through ${u}`, () => assert.equal(blocked(u), false));
  it("every pattern is small enough for Chrome (well under 2 KB of source)", () => {
    for (const re of L.PRIVATE_URL_RES) assert.ok(re.length < 200, re);
  });
});
