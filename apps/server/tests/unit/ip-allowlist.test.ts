import assert from "node:assert/strict";
import test from "node:test";
import { isValidOrgApiIpOrCidr } from "@repo/contracts";
import {
  createKeyRateLimiter,
  isIpAllowed,
  isValidIpOrCidr,
} from "../../src/lib/ip-allowlist.js";

test("isValidIpOrCidr accepts valid IPv4, IPv6, and CIDR notations", () => {
  const valid = [
    "127.0.0.1",
    "203.0.113.42",
    "0.0.0.0/0",
    "10.0.0.0/8",
    "192.168.1.0/24",
    "203.0.113.42/32",
    "::1",
    "::",
    "2001:db8::1",
    "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
    "2001:db8::/32",
    "fe80::/10",
    "::1/128",
    "::/0",
    "::ffff:192.0.2.128",
    "::ffff:192.0.2.0/120",
  ];
  for (const entry of valid) {
    assert.equal(isValidIpOrCidr(entry), true, `expected valid: ${entry}`);
    assert.equal(
      isValidOrgApiIpOrCidr(entry),
      true,
      `expected contract valid: ${entry}`,
    );
  }
});

test("isValidIpOrCidr rejects malformed IPs and out-of-range CIDRs", () => {
  const invalid = [
    "",
    "   ",
    "unknown",
    "256.0.0.1",
    "192.168.1",
    "192.168.1.1.1",
    "01.2.3.4",
    "192.168.1.0/33",
    "192.168.1.0/-1",
    "192.168.1.0/08",
    "192.168.1.0/24/1",
    "2001::db8::1",
    "2001:db8::/129",
    "2001:db8::zzzz",
    "2001:db8:1:2:3:4:5:6:7",
    "192.168.1.1 10.0.0.1",
    "https://example.com",
  ];
  for (const entry of invalid) {
    assert.equal(isValidIpOrCidr(entry), false, `expected invalid: ${entry}`);
    assert.equal(
      isValidOrgApiIpOrCidr(entry),
      false,
      `expected contract invalid: ${entry}`,
    );
  }
});

test("isIpAllowed allows all requests when allowlist is empty", () => {
  assert.equal(isIpAllowed("203.0.113.10", []), true);
  assert.equal(isIpAllowed(null, []), true);
  assert.equal(isIpAllowed(undefined, []), true);
  assert.equal(isIpAllowed("unknown", []), true);
});

test("isIpAllowed fails closed when allowlist is non-empty and client IP is missing or invalid", () => {
  const rules = ["203.0.113.0/24"];
  assert.equal(isIpAllowed(null, rules), false);
  assert.equal(isIpAllowed(undefined, rules), false);
  assert.equal(isIpAllowed("", rules), false);
  assert.equal(isIpAllowed("unknown", rules), false);
  assert.equal(isIpAllowed("not-an-ip", rules), false);
});

test("isIpAllowed matches IPv4 exact addresses, CIDRs, and strips ::ffff: mapped prefixes", () => {
  assert.equal(isIpAllowed("203.0.113.10", ["203.0.113.10"]), true);
  assert.equal(isIpAllowed("203.0.113.11", ["203.0.113.10"]), false);

  assert.equal(isIpAllowed("203.0.113.1", ["203.0.113.0/24"]), true);
  assert.equal(isIpAllowed("203.0.113.254", ["203.0.113.0/24"]), true);
  assert.equal(isIpAllowed("203.0.114.1", ["203.0.113.0/24"]), false);

  // ::ffff: IPv4-mapped IPv6 client IP matches IPv4 rules cleanly
  assert.equal(isIpAllowed("::ffff:203.0.113.42", ["203.0.113.0/24"]), true);
  assert.equal(isIpAllowed("::FFFF:203.0.113.42", ["203.0.113.42"]), true);
  assert.equal(isIpAllowed("::ffff:198.51.100.1", ["203.0.113.0/24"]), false);

  // IPv4 client also matches explicit IPv4-mapped IPv6 CIDR rule
  assert.equal(isIpAllowed("192.0.2.55", ["::ffff:192.0.2.0/120"]), true);
  assert.equal(isIpAllowed("192.0.3.55", ["::ffff:192.0.2.0/120"]), false);
});

test("isIpAllowed matches IPv6 exact addresses and CIDRs", () => {
  assert.equal(isIpAllowed("2001:db8::1", ["2001:0db8::1"]), true);
  assert.equal(isIpAllowed("2001:db8:abcd::42", ["2001:db8::/32"]), true);
  assert.equal(isIpAllowed("2001:db9::1", ["2001:db8::/32"]), false);
  assert.equal(isIpAllowed("::1", ["::1/128"]), true);
  assert.equal(isIpAllowed("::2", ["::1/128"]), false);

  // Mixed allowlist
  const mixed = ["198.51.100.0/24", "2001:db8:1::/48"];
  assert.equal(isIpAllowed("198.51.100.77", mixed), true);
  assert.equal(isIpAllowed("2001:db8:1:ffff::9", mixed), true);
  assert.equal(isIpAllowed("2001:db8:2::9", mixed), false);
});

test("createKeyRateLimiter enforces sliding window per key and resets as window expires", () => {
  let clock = 1_700_000_000_000;
  const limiter = createKeyRateLimiter({
    windowMs: 60_000,
    now: () => clock,
  });

  const r1 = limiter.check("key_a", 2);
  assert.equal(r1.allowed, true);
  assert.equal(r1.limit, 2);
  assert.equal(r1.remaining, 1);

  clock += 10_000;
  const r2 = limiter.check("key_a", 2);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  // Exceeded for key_a
  clock += 5_000;
  const r3 = limiter.check("key_a", 2);
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.equal(r3.retryAfterSeconds, 45);

  // key_b has its own independent bucket
  const b1 = limiter.check("key_b", 2);
  assert.equal(b1.allowed, true);
  assert.equal(b1.remaining, 1);

  // Sliding past the first request frees 1 slot for key_a
  clock += 45_001;
  const r4 = limiter.check("key_a", 2);
  assert.equal(r4.allowed, true);
  assert.equal(r4.remaining, 0);
});
