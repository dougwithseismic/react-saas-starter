import assert from "node:assert/strict";
import test from "node:test";
import {
  consentAllows,
  marketingAllows,
  siteConsentInputSchema,
} from "@repo/contracts";
import { composePage, composeShell } from "../../src/modules/seo/renderer.js";

test("only opt-in waits, and only for a visitor who's asked", () => {
  assert.equal(consentAllows("off", null, true), true);
  assert.equal(consentAllows("off", "no", true), true);
  assert.equal(consentAllows("notice", null, true), true);
  assert.equal(consentAllows("notice", "seen", true), true);
  // A no stands even when the site goes back to a notice.
  assert.equal(consentAllows("notice", "no", true), false);
  // Dismissing a notice is never a yes, if the site later asks first.
  assert.equal(consentAllows("opt-in", "seen", true), false);
  assert.equal(consentAllows("opt-in", "seen", false), true);
  assert.equal(consentAllows("opt-in", "yes", true), true);
  assert.equal(consentAllows("opt-in", "no", false), false);
  assert.equal(consentAllows("opt-in", null, true), false);
  // Not known yet: wait.
  assert.equal(consentAllows("opt-in", null, null), false);
  assert.equal(consentAllows("opt-in", null, false), true);
});

test("marketing (Meta) needs the banner to ask, and a yes", () => {
  // Off, or only a notice: nobody said yes, whatever the cookie holds.
  assert.equal(marketingAllows("off", null, false), false);
  assert.equal(marketingAllows("off", "yes", true), false);
  assert.equal(marketingAllows("notice", null, true), false);
  assert.equal(marketingAllows("notice", "seen", true), false);
  assert.equal(marketingAllows("notice", "yes", true), false);
  // Opt-in: a yes, or a region the banner doesn't ask.
  assert.equal(marketingAllows("opt-in", "yes", true), true);
  assert.equal(marketingAllows("opt-in", "no", true), false);
  assert.equal(marketingAllows("opt-in", "no", false), false);
  assert.equal(marketingAllows("opt-in", "seen", true), false);
  assert.equal(marketingAllows("opt-in", null, true), false);
  assert.equal(marketingAllows("opt-in", null, null), false);
  assert.equal(marketingAllows("opt-in", null, false), true);
});

test("the policy link is a site path or an https address", () => {
  const input = { mode: "opt-in", regional: false, text: "" } as const;
  for (const policyUrl of ["", "/privacy", "https://example.com/cookies"])
    assert.ok(
      siteConsentInputSchema.safeParse({ ...input, policyUrl }).success,
    );
  for (const policyUrl of [
    "javascript:alert(1)",
    "//evil.example",
    "http://example.com",
    "privacy",
  ])
    assert.ok(
      !siteConsentInputSchema.safeParse({ ...input, policyUrl }).success,
    );
});

test("with opt-in, pages carry the mode and hold back custom code", () => {
  const template = {
    html: '<!doctype html><html><head><title>App</title></head><body><div id="root"></div></body></html>',
    css: [],
  };
  const result = {
    status: 200,
    html: "<main></main>",
    head: { meta: [{ title: "Home" }], links: [] },
    css: "",
    state: {},
    holdMain: false,
    pageHead: "<script>page()</script>",
  };
  const code = {
    headCode: "<script>site()</script>",
    bodyEndCode: "<div id=chat></div>",
  };
  const held = composePage(template, result, {
    ...code,
    consent: { mode: "opt-in", regional: true },
  });
  assert.ok(
    held.includes('<meta name="site-consent" content="opt-in regional">'),
  );
  assert.ok(!held.includes("site()"));
  assert.ok(!held.includes("page()"));
  assert.ok(!held.includes("chat"));
  const notice = composePage(template, result, {
    ...code,
    consent: { mode: "notice", regional: false },
  });
  assert.ok(notice.includes('<meta name="site-consent" content="notice">'));
  assert.ok(notice.includes("site()") && notice.includes("page()"));
  const off = composePage(template, result, {
    ...code,
    consent: { mode: "off", regional: false },
  });
  // Off is said too, so a page without the tag reads as not known.
  assert.ok(off.includes('<meta name="site-consent" content="off">'));
  assert.ok(off.includes("site()") && off.includes("chat"));
  assert.ok(!composePage(template, result, code).includes("site-consent"));
  assert.ok(
    composeShell(template, false, {
      ...code,
      consent: { mode: "opt-in", regional: false },
    }).includes('<meta name="site-consent" content="opt-in">'),
  );
});
