import assert from "node:assert/strict";
import test from "node:test";
import { nextPayoutDate, parseCampaignTag } from "@repo/contracts";
import {
  emailSignal,
  mailbox,
  sharedAddress,
} from "../../src/modules/affiliates/flags.js";
import {
  readReferral,
  referralCode,
  referralCookieValue,
} from "../../src/modules/affiliates/referrals.js";
import {
  countSeries,
  dayWindow,
  moneySeries,
  share,
} from "../../src/modules/affiliates/stats.js";

test("campaign tags are short slugs; anything else is dropped", () => {
  assert.equal(parseCampaignTag("newsletter"), "newsletter");
  assert.equal(parseCampaignTag(" Spring-2027 "), "spring-2027");
  assert.equal(parseCampaignTag("a".repeat(32)), "a".repeat(32));
  for (const bad of [
    "",
    "a".repeat(33),
    "two words",
    "émoji",
    "a.b",
    "a_b",
    "x/y",
    undefined,
    null,
    42,
  ])
    assert.equal(parseCampaignTag(bad), null, String(bad));
});

test("the referral cookie carries the code and the tag", () => {
  assert.equal(
    referralCookieValue({ code: "ada-1f2e3d", tag: null }),
    "ada-1f2e3d",
  );
  assert.equal(
    referralCookieValue({ code: "ada-1f2e3d", tag: "newsletter" }),
    "ada-1f2e3d.newsletter",
  );
  assert.deepEqual(readReferral("affiliate_ref=ada-1f2e3d.newsletter"), {
    code: "ada-1f2e3d",
    tag: "newsletter",
  });
  // Cookies from before tags still read.
  assert.deepEqual(readReferral("a=1; affiliate_ref=ada-1f2e3d"), {
    code: "ada-1f2e3d",
    tag: null,
  });
  // A bad tag loses the tag, not the referral.
  assert.deepEqual(readReferral("affiliate_ref=ada-1f2e3d.BAD%20TAG"), {
    code: "ada-1f2e3d",
    tag: null,
  });
  assert.equal(readReferral("affiliate_ref=x"), null);
  assert.equal(readReferral(undefined), null);
  assert.equal(
    referralCode("affiliate_ref=ada-1f2e3d.newsletter"),
    "ada-1f2e3d",
  );
});

test("email signals: the same mailbox, or a shared private domain", () => {
  assert.deepEqual(mailbox("Ada.Lovelace+promo@GoogleMail.com"), {
    name: "adalovelace",
    domain: "gmail.com",
  });
  assert.equal(
    emailSignal("ada@acme.io", "ADA+trial@acme.io"),
    "The customer's email is the affiliate's own mailbox",
  );
  assert.equal(
    emailSignal("a.da@gmail.com", "ada+x@googlemail.com"),
    "The customer's email is the affiliate's own mailbox",
  );
  assert.equal(
    emailSignal("ada@acme.io", "bo@acme.io"),
    "The customer's email shares the affiliate's domain, acme.io",
  );
  // Public mailbox providers say nothing on their own.
  assert.equal(emailSignal("ada@gmail.com", "bo@gmail.com"), null);
  assert.equal(emailSignal("ada@outlook.com", "bo@outlook.com"), null);
  assert.equal(emailSignal("ada@acme.io", "ada@other.io"), null);
  assert.equal(emailSignal("not-an-email", "bo@acme.io"), null);
});

test("dashboard series fill every day and add up", () => {
  const days = dayWindow(new Date("2026-03-02T23:59:00Z"), 3);
  assert.deepEqual(days, ["2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.deepEqual(
    countSeries(days, [
      { day: "2026-03-02", total: 4 },
      { day: "2026-02-28", total: 1 },
    ]),
    { total: 5, values: [1, 0, 4] },
  );
  assert.deepEqual(
    moneySeries(days, [
      { day: "2026-03-01", currency: "eur", total: 100 },
      { day: "2026-03-02", currency: "usd", total: 700 },
      { day: "2026-03-02", currency: "eur", total: 50 },
      { day: "2026-01-01", currency: "usd", total: 999 },
    ]),
    [
      { currency: "usd", total: 700, values: [0, 0, 700] },
      { currency: "eur", total: 150, values: [0, 100, 50] },
    ],
  );
  assert.equal(share(1, 4), 0.25);
  assert.equal(share(3, 2), 1);
  assert.equal(share(1, 0), null);
});

test("the next payout is the first of next month, UTC", () => {
  assert.equal(
    nextPayoutDate(new Date("2026-11-28T10:00:00Z")),
    "2026-12-01T00:00:00.000Z",
  );
  assert.equal(
    nextPayoutDate(new Date("2026-12-31T23:59:59Z")),
    "2027-01-01T00:00:00.000Z",
  );
});

test("addresses many people share don't count as the same person", () => {
  for (const ip of [
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "10.1.2.3",
    "172.20.0.5",
    "192.168.1.9",
    "169.254.0.1",
    "100.64.0.1",
    "fd12::1",
    "fe80::1",
  ])
    assert.equal(sharedAddress(ip), true, ip);
  for (const ip of ["198.51.100.20", "8.8.8.8", "172.32.0.1", "2001:db8::1"])
    assert.equal(sharedAddress(ip), false, ip);
});
