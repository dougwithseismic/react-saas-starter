/*
 * Overlay targeting (PRD 88, part B): one verdict for the live runtime, the
 * editor's checker, the preview bar and the server. Every condition, either
 * way round; groups; facts only the server knows; how often; quiet time;
 * priority; and the plain-English explanations.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  isExplicitOverlayTrigger,
  isPhoneExitIntent,
  isTimeZone,
  type OverlayCondition,
  type OverlayFacts,
  type OverlaySettings,
  overlayAudienceSchema,
  overlayClock,
  overlayCombine,
  overlayConditionSchema,
  overlayConditionSentence,
  overlayFactsFor,
  overlayPick,
  overlayPriorityOrder,
  overlayReadsProduct,
  overlayRuleOnPage,
  overlayServerNeeds,
  overlaySettingsSchema,
  overlayShareNumber,
  overlayShowsOn,
  overlaySourceOf,
  overlayStarterOwnForm,
  overlayUpgradeSettings,
  overlayVerdict,
  overlayWhoSummary,
  siteVisitorSchema,
  withStarterForm,
} from "@repo/contracts";

const day = 86_400_000;
// Monday 30 November 2026, noon UTC.
const now = Date.UTC(2026, 10, 30, 12, 0);
const site = { quiet: "off", minutes: 10, timeZone: "UTC" } as const;
const ruled = (conditions: unknown[], match = "all", more: object = {}) =>
  overlaySettingsSchema.parse({ audience: { match, conditions }, ...more });
const facts = (more: Partial<OverlayFacts> = {}) =>
  overlayFactsFor("/pricing", now, more);
const verdict = (
  settings: OverlaySettings,
  input: OverlayFacts,
  more: Partial<Parameters<typeof overlayVerdict>[2]> = {},
) => overlayVerdict(settings, input, { overlayId: "o1", site, ...more });

/** A seed whose share number is below, or at or above, 50 for o1. */
const seedFor = (inside: boolean) => {
  for (let index = 0; ; index += 1) {
    const seed = `seed-${index}`;
    if (overlayShareNumber(seed, "o1") < 50 === inside) return seed;
  }
};

// Each condition, with facts that pass it and facts that don't.
const cases: [string, unknown, Partial<OverlayFacts>, Partial<OverlayFacts>][] =
  [
    [
      "page is",
      { type: "page", op: "is", values: ["/pricing"] },
      { path: "/pricing" },
      { path: "/about" },
    ],
    [
      "page in a folder (is /blog/*)",
      { type: "page", op: "is", values: ["/blog/*"] },
      { path: "/blog/launch" },
      { path: "/blogger" },
    ],
    [
      "page folder",
      { type: "page", op: "folder", values: ["/blog"] },
      { path: "/blog" },
      { path: "/blogger" },
    ],
    [
      "page starts",
      { type: "page", op: "starts", values: ["/blog"] },
      { path: "/blogger" },
      { path: "/about" },
    ],
    [
      "page contains",
      { type: "page", op: "contains", values: ["SALE"] },
      { path: "/winter-sale" },
      { path: "/pricing" },
    ],
    [
      "language",
      { type: "language", values: ["fr"] },
      { language: "fr" },
      { language: null },
    ],
    [
      "device",
      { type: "device", values: ["phone", "tablet"] },
      { device: "tablet" },
      { device: "desktop" },
    ],
    [
      "country",
      { type: "country", values: ["DE"] },
      { country: "DE" },
      { country: "FR" },
    ],
    [
      "source",
      { type: "source", values: ["search"] },
      { referrer: "www.google.com" },
      { referrer: null },
    ],
    [
      "referrer",
      { type: "referrer", value: "www.example.com" },
      { referrer: "blog.example.com" },
      { referrer: "example.org" },
    ],
    [
      "referrer, part of an address",
      { type: "referrer", value: "Google" },
      { referrer: "www.google.co.uk" },
      { referrer: "duckduckgo.com" },
    ],
    [
      "utm",
      { type: "utm", key: "campaign", op: "contains", value: "Launch" },
      { utm: { campaign: "launch-week" } },
      { utm: { source: "launch" } },
    ],
    [
      "query present",
      { type: "query", key: "ref", op: "present" },
      { query: { ref: "" } },
      { query: {} },
    ],
    [
      "query is",
      { type: "query", key: "ref", op: "is", value: "partner" },
      { query: { ref: "partner" } },
      { query: { ref: "other" } },
    ],
    [
      "new visitor",
      { type: "visitor", value: "new" },
      { visit: 1 },
      { visit: 2 },
    ],
    [
      "returning visitor",
      { type: "visitor", value: "returning" },
      { visit: 2 },
      { visit: 1 },
    ],
    ["visit number", { type: "visits", min: 3 }, { visit: 3 }, { visit: 2 }],
    [
      "pages this visit",
      { type: "pages", min: 3 },
      { pagesThisVisit: 4 },
      { pagesThisVisit: 2 },
    ],
    [
      "time on site",
      { type: "time", min: 60 },
      { secondsOnSite: 60 },
      { secondsOnSite: 59.5 },
    ],
    [
      "signed in",
      { type: "signedIn" },
      { signedIn: true },
      { signedIn: false },
    ],
    [
      "plan",
      { type: "plan", values: ["pro", "team"] },
      { plan: "team" },
      { plan: null },
    ],
    ["trial", { type: "trial" }, { trial: true }, { trial: false }],
    // The store (PRD 95, part C).
    [
      "items in the cart",
      { type: "cart", min: 2 },
      { cartCount: 2 },
      { cartCount: 1 },
    ],
    ["has ordered", { type: "ordered" }, { ordered: true }, { ordered: false }],
    [
      "product sold out",
      { type: "soldOut" },
      { soldOut: true },
      { soldOut: false },
    ],
    [
      "free delivery reaches them",
      { type: "freeDelivery" },
      { freeDelivery: { amount: 5000, currency: "GBP" } },
      { freeDelivery: null },
    ],
    [
      "sent a form",
      { type: "form", formId: "f1" },
      { formsSent: ["f2", "f1"] },
      { formsSent: ["f2"] },
    ],
    [
      "closed an overlay",
      { type: "overlay", overlayId: "o2", did: "closed" },
      { overlays: { o2: { seen: true, closed: true } } },
      { overlays: { o2: { seen: true } } },
    ],
    [
      "acted on an overlay",
      { type: "overlay", overlayId: "o2", did: "acted" },
      { overlays: { o2: { acted: true } } },
      { overlays: {} },
    ],
    [
      "variant",
      { type: "variant", experimentId: "t1", key: "b" },
      { variants: { t1: "b" } },
      { variants: { t1: "a" } },
    ],
    [
      "dates",
      { type: "dates", from: "2026-11-01", to: "2026-11-30" },
      { now },
      { now: now + day },
    ],
    [
      "dates, from only",
      { type: "dates", from: "2026-12-01" },
      { now: now + day },
      { now },
    ],
    [
      "weekdays",
      { type: "days", values: ["mon", "tue"] },
      { now },
      { now: now - day },
    ],
    [
      "hours",
      { type: "hours", from: 9, to: 17 },
      { now },
      { now: now + 6 * 3_600_000 },
    ],
    [
      "hours over midnight",
      { type: "hours", from: 22, to: 6 },
      { now: now + 11 * 3_600_000 },
      { now },
    ],
    [
      "share of visitors",
      { type: "share", percent: 50 },
      { seed: seedFor(true) },
      { seed: seedFor(false) },
    ],
    ["consent", { type: "consent" }, { consent: true }, { consent: false }],
  ];

test("every condition matches its facts, and turned round the other way", () => {
  for (const [name, condition, yes, no] of cases) {
    const plain = ruled([condition]);
    const turned = ruled([{ ...(condition as object), not: true }]);
    const opts = { skipHistory: true };
    assert.equal(verdict(plain, facts(yes), opts).verdict, "yes", name);
    assert.equal(verdict(plain, facts(no), opts).verdict, "no", name);
    assert.equal(verdict(turned, facts(yes), opts).verdict, "no", name);
    assert.equal(verdict(turned, facts(no), opts).verdict, "yes", name);
    // Each reason says what it asks and what's true here.
    const [reason] = verdict(plain, facts(no), opts).reasons;
    assert.ok(reason?.rule && reason.why, name);
    assert.equal(reason?.part, "rule");
  }
});

test("every condition type is covered, and a new one starts valid or asks", () => {
  const covered = new Set(
    cases.map(([, condition]) => (condition as OverlayCondition).type),
  );
  const types = overlayConditionSchema.options.map(
    (option) => option.shape.type.value,
  );
  assert.deepEqual(
    types.filter((type) => !covered.has(type)),
    [],
  );
});

test("the server's facts: maybe until asked, then decided; no country never matches", () => {
  const settings = ruled([
    { type: "signedIn", not: true },
    { type: "plan", values: ["pro"] },
  ]);
  assert.deepEqual(overlayServerNeeds(settings), ["signedIn", "plan"]);
  assert.deepEqual(
    overlayServerNeeds(ruled([{ type: "device", values: ["phone"] }])),
    [],
  );
  const unknown = verdict(settings, facts(), { skipHistory: true });
  assert.equal(unknown.verdict, "maybe");
  assert.equal(unknown.show, false);
  assert.deepEqual(unknown.needs, ["signedIn", "plan"]);
  assert.equal(
    unknown.summary,
    "Maybe: it depends on whether they're signed in and their plan, which the server tells the page when it opens.",
  );
  // A browser-only fact that fails decides it without the server.
  const decided = verdict(
    ruled([{ type: "signedIn" }, { type: "device", values: ["phone"] }]),
    facts(),
    { skipHistory: true },
  );
  assert.equal(decided.verdict, "no");
  assert.deepEqual(decided.needs, []);
  // Asked: decided.
  assert.equal(
    verdict(settings, facts({ signedIn: false, plan: "pro" }), {
      skipHistory: true,
    }).verdict,
    "yes",
  );
  // Without a country header no visitor's country is known, so a country
  // condition never matches, turned round or not; why depends on whether
  // the site reads one at all.
  const why = (more: Partial<OverlayFacts>, not = false) => {
    const result = verdict(
      ruled([{ type: "country", values: ["DE"], not }]),
      facts({ country: null, ...more }),
      { skipHistory: true },
    );
    assert.equal(result.verdict, "no");
    return result.reasons[0]?.why ?? "";
  };
  for (const not of [false, true]) {
    assert.equal(
      why({ countryHeader: false }, not),
      "The site reads no country header (Site settings → Countries), so no visitor's country is known and this never matches.",
    );
    assert.equal(
      why({ countryHeader: true }, not),
      "The site's country header didn't come with this visit, so their country isn't known and this doesn't match.",
    );
    assert.equal(
      why({}, not),
      "Their country isn't known, so this doesn't match.",
    );
  }
  const visitor = siteVisitorSchema.parse({
    country: null,
    countryHeader: false,
    signedIn: false,
    plan: null,
    trial: false,
  });
  assert.equal(visitor.countryHeader, false);
});

test("all, any, and groups one level deep", () => {
  assert.equal(overlayCombine("all", []), true);
  assert.equal(overlayCombine("all", [true, null]), null);
  assert.equal(overlayCombine("all", [false, null]), false);
  assert.equal(overlayCombine("any", [false, null]), null);
  assert.equal(overlayCombine("any", [true, null]), true);
  assert.equal(overlayCombine("any", [false, false]), false);

  // Returning visitors from email or a launch campaign.
  const settings = ruled([
    { id: "back", type: "visitor", value: "returning" },
    {
      id: "campaign",
      type: "group",
      match: "any",
      conditions: [
        { id: "email", type: "source", values: ["email"] },
        {
          id: "tag",
          type: "utm",
          key: "campaign",
          op: "contains",
          value: "launch",
        },
      ],
    },
  ]);
  const opts = { skipHistory: true };
  const tagged = verdict(
    settings,
    facts({ visit: 2, utm: { campaign: "launch-week" } }),
    opts,
  );
  assert.equal(tagged.verdict, "yes");
  assert.deepEqual(
    tagged.reasons.map((reason) => [
      reason.conditionId,
      reason.ok,
      reason.depth,
    ]),
    [
      ["back", true, 0],
      ["campaign", true, 0],
      ["email", false, 1],
      ["tag", true, 1],
    ],
  );
  assert.equal(tagged.reasons[1]?.rule, "Any of these");
  assert.equal(tagged.reasons[1]?.why, "At least one is true.");
  const neither = verdict(settings, facts({ visit: 2 }), opts);
  assert.equal(neither.verdict, "no");
  assert.equal(
    neither.summary,
    "No: “Any of these” isn't true here. None of them is true.",
  );
  // Any at the top: one is enough.
  const any = ruled(
    [
      { type: "device", values: ["phone"] },
      { type: "visits", min: 5 },
    ],
    "any",
  );
  assert.equal(verdict(any, facts({ device: "phone" }), opts).verdict, "yes");
  const none = verdict(any, facts(), opts);
  assert.equal(none.summary, "No: none of its rule's conditions is true here.");
  // Groups are one level deep, and the limits hold.
  assert.equal(
    overlayAudienceSchema.safeParse({
      conditions: [
        {
          type: "group",
          conditions: [{ type: "group", conditions: [{ type: "consent" }] }],
        },
      ],
    }).success,
    false,
  );
  assert.equal(
    overlayAudienceSchema.safeParse({
      conditions: [{ type: "group", conditions: [] }],
    }).success,
    false,
  );
});

test("conditions refuse what can't match", () => {
  const bad = (condition: object) =>
    overlayConditionSchema.safeParse(condition).success === false;
  assert.ok(bad({ type: "page", op: "is", values: [] }));
  assert.ok(bad({ type: "page", op: "is", values: ["pricing"] }));
  assert.ok(bad({ type: "page", op: "folder", values: ["/blog/*"] }));
  assert.ok(bad({ type: "dates", from: null, to: null }));
  assert.ok(bad({ type: "dates", from: "2026-12-02", to: "2026-12-01" }));
  assert.ok(bad({ type: "hours", from: 9, to: 9 }));
  assert.ok(bad({ type: "share", percent: 100 }));
  assert.ok(bad({ type: "country", values: ["XX"] }));
  assert.ok(bad({ type: "query", key: "a b" }));
  assert.ok(bad({ type: "form", formId: "" }));
  assert.ok(!bad({ type: "page", op: "contains", values: ["sale"] }));
});

test("pages and countries from before part B read as the rule", () => {
  const legacy = overlaySettingsSchema.parse({
    pages: {
      show: "only",
      include: ["/pricing", "/blog/*"],
      exclude: ["/blog/old"],
    },
    triggers: { countries: ["DE", "AT"], exitIntent: true },
    audience: {
      match: "any",
      conditions: [{ type: "visits", min: 2 }, { type: "consent" }],
    },
  });
  const upgraded = overlayUpgradeSettings(legacy);
  assert.deepEqual(upgraded.pages, { show: "all", include: [], exclude: [] });
  assert.deepEqual(upgraded.triggers.countries, []);
  assert.equal(upgraded.audience.match, "all");
  assert.deepEqual(
    upgraded.audience.conditions.map((item) => [
      item.type,
      "not" in item && item.not,
    ]),
    [
      ["page", false],
      ["page", true],
      ["country", false],
      ["group", false],
    ],
  );
  // Settings without them stay as they are.
  const plain = ruled([{ type: "consent" }]);
  assert.equal(overlayUpgradeSettings(plain), plain);
  // The verdict reads the old fields the same way.
  const opts = { skipHistory: true };
  assert.equal(
    verdict(legacy, facts({ path: "/blog/old", country: "DE", visit: 3 }), opts)
      .verdict,
    "no",
  );
  assert.equal(
    verdict(legacy, facts({ path: "/blog/new", country: "AT", visit: 3 }), opts)
      .verdict,
    "yes",
  );
});

/**
 * An overlay saved by part A and never opened since, as it sits in the
 * database: a corner at the bottom right on every page, opened at half
 * the page, at most every 14 days. No rule, none of part B's triggers.
 */
const savedByPartA = {
  kind: "corner",
  position: "bottom-right",
  width: 360,
  phone: "same",
  backdrop: { color: "#111111", opacity: 50, blur: 0 },
  entrance: { type: "slide", duration: 0.3, easing: "ease-out" },
  closeButton: true,
  closeOnEscape: true,
  closeOnBackdrop: true,
  closeLook: { style: "icon", placement: "inside", color: null },
  banner: { scroll: "stays", push: false },
  pages: { show: "all", include: [], exclude: [] },
  triggers: { exitIntent: false, delay: null, scroll: 50, countries: [] },
  frequency: { cap: "days", days: 14 },
  afterSubmit: "success",
  closeAfter: 2,
  redirectTo: null,
};

test("an overlay from part A with no rule is for everyone, as before", () => {
  const settings = overlaySettingsSchema.parse(savedByPartA);
  assert.deepEqual(settings.audience, { match: "all", conditions: [] });
  assert.equal(overlayUpgradeSettings(settings), settings);
  assert.equal(settings.triggers.scroll, 50);
  assert.equal(settings.triggers.load, false);
  assert.equal(settings.triggers.idle, null);
  assert.deepEqual(settings.frequency, {
    cap: "days",
    days: 14,
    closes: null,
    closeWait: null,
    // A sent form stopped it before part B too.
    stopWhen: "sent",
  });
  assert.equal(overlayWhoSummary(settings), "Everyone, on every page");
  // Nothing to ask the server, on any page, for anyone.
  assert.deepEqual(overlayServerNeeds(settings), []);
  // (Not the pricing page, which a popup leaves be: overlays.test.ts.)
  for (const path of ["/", "/about", "/blog/a-post"])
    assert.equal(overlayShowsOn(settings, path.slice(1) || "home"), true);
  for (const device of ["desktop", "tablet", "phone"] as const)
    assert.equal(
      verdict(settings, facts({ device, visit: 1 })).verdict,
      "yes",
      device,
    );
  // Its 14 days still hold once it has opened by itself.
  const after = verdict(
    settings,
    facts({
      history: {
        at: now - 3 * day,
        thisVisit: false,
        done: false,
        acted: false,
        closes: 0,
        closedAt: null,
      },
    }),
  );
  assert.equal(after.verdict, "no");
  assert.ok(after.reasons.some((reason) => reason.part === "often"));
});

test("a page carries an overlay unless its rule's pages rule it out", () => {
  const audience = (conditions: unknown[], match = "all") =>
    overlayAudienceSchema.parse({ match, conditions });
  const blogOnly = audience([
    { type: "page", op: "folder", values: ["/blog"] },
    { type: "signedIn" },
  ]);
  assert.equal(overlayRuleOnPage(blogOnly, "/pricing"), false);
  assert.equal(overlayRuleOnPage(blogOnly, "/blog/a"), null);
  assert.equal(
    overlayRuleOnPage(audience([{ type: "page", values: ["/"] }]), "/"),
    true,
  );
  // Any: a page that fails still may pass the other condition.
  assert.equal(
    overlayRuleOnPage(
      audience(
        [{ type: "page", values: ["/pricing"] }, { type: "consent" }],
        "any",
      ),
      "/about",
    ),
    null,
  );
  // On the server, by slug: parts and the not-found page never carry one.
  const settings = ruled(
    [{ type: "page", op: "is", values: ["/pricing"], not: true }],
    "all",
    { triggers: { load: true } },
  );
  assert.equal(overlayShowsOn(settings, "pricing"), false);
  assert.equal(overlayShowsOn(settings, "about"), true);
  assert.equal(overlayShowsOn(settings, "site-header"), false);
  assert.equal(overlayShowsOn(settings, "not-found"), false);
});

test("phones, how often and the explanations", () => {
  const settings = ruled([], "all", {
    phone: "hidden",
    frequency: {
      cap: "days",
      days: 7,
      closes: 2,
      closeWait: 3,
      stopWhen: "acted",
    },
  });
  const fresh = verdict(settings, facts());
  assert.equal(fresh.verdict, "yes");
  assert.equal(
    fresh.summary,
    "Yes: it's for everyone, so its triggers would open it.",
  );
  assert.deepEqual(
    fresh.reasons.map((reason) => reason.rule),
    [
      "Stops once they act on it",
      "At most once every 7 days",
      "Stops after 2 closes",
      "Waits 3 days after they close it",
    ],
  );
  const phone = verdict(settings, facts({ device: "phone" }));
  assert.equal(phone.summary, "No: hidden on phones. They're on a phone.");
  const history = (more: Partial<OverlayFacts["history"]>) =>
    facts({
      history: { ...facts().history, ...more },
    });
  assert.equal(
    verdict(settings, history({ acted: true })).summary,
    "No: stops once they act on it. They've followed a link in it.",
  );
  assert.equal(
    verdict(settings, history({ at: now - 2 * day })).summary,
    "No: at most once every 7 days. It last opened by itself 2 days ago.",
  );
  assert.equal(
    verdict(settings, history({ closes: 2, closedAt: now - 10 * day })).summary,
    "No: stops after 2 closes. They've closed it 2 times.",
  );
  assert.equal(
    verdict(settings, history({ closes: 1, closedAt: now - 2 * 3_600_000 }))
      .summary,
    "No: waits 3 days after they close it. They closed it 2 hours ago.",
  );
  assert.equal(
    verdict(settings, history({ closes: 1, closedAt: now - 4 * day })).verdict,
    "yes",
  );
  // The checker can leave history out.
  const checked = verdict(settings, history({ acted: true }), {
    skipHistory: true,
  });
  assert.equal(checked.verdict, "yes");
  assert.deepEqual(checked.reasons, []);
  // Sent stops it by default.
  assert.equal(verdict(ruled([]), history({ done: true })).verdict, "no");
});

test("quiet time: one per visit, or one every few minutes", () => {
  const settings = ruled([]);
  const perVisit = { ...site, quiet: "visit" } as const;
  assert.equal(verdict(settings, facts(), { site: perVisit }).verdict, "yes");
  const quiet = verdict(
    settings,
    facts({ quiet: { lastAt: now - 60_000, thisVisit: true } }),
    { site: perVisit },
  );
  assert.equal(quiet.verdict, "no");
  assert.equal(
    quiet.summary,
    "No: quiet time: one overlay opens by itself per visit. Another overlay already opened by itself in this visit.",
  );
  // The last to open by itself was this one: it says so.
  assert.equal(
    verdict(
      settings,
      facts({ quiet: { lastAt: now - 60_000, thisVisit: true, lastId: "o1" } }),
      { site: perVisit },
    ).summary,
    "No: quiet time: one overlay opens by itself per visit. It already opened by itself in this visit.",
  );
  // Quiet time per visit has no time to wait for.
  assert.equal(quiet.quietUntil, null);
  const minutes = { ...site, quiet: "minutes", minutes: 15 } as const;
  assert.equal(
    verdict(
      settings,
      facts({ quiet: { lastAt: now - 5 * 60_000, thisVisit: true } }),
      {
        site: minutes,
      },
    ).summary,
    "No: quiet time: one overlay opens by itself every 15 minutes. The last one opened by itself 5 minutes ago.",
  );
  // Held back only by the minutes: it can ask again once they're up, not
  // a whole gap later.
  const held = verdict(
    settings,
    facts({
      quiet: { lastAt: now - 5 * 60_000, thisVisit: true, lastId: "o1" },
    }),
    { site: minutes },
  );
  assert.equal(
    held.summary,
    "No: quiet time: one overlay opens by itself every 15 minutes. It last opened by itself 5 minutes ago.",
  );
  assert.equal(held.quietUntil, now + 10 * 60_000);
  // A rule that fails inside "any" doesn't stop it while another part
  // passes: still only quiet time, so it still waits.
  const anyRule = ruled(
    [
      { type: "device", values: ["phone"] },
      { type: "page", op: "is", values: ["/pricing"] },
    ],
    "any",
  );
  const quietOnly = verdict(
    anyRule,
    facts({ quiet: { lastAt: now - 5 * 60_000, thisVisit: true } }),
    { site: minutes },
  );
  assert.equal(quietOnly.verdict, "no");
  assert.equal(quietOnly.quietUntil, now + 10 * 60_000);
  // A rule that says no, or how often, isn't waited out.
  assert.equal(
    verdict(
      ruled([{ type: "device", values: ["phone"] }]),
      facts({ quiet: { lastAt: now - 5 * 60_000, thisVisit: true } }),
      { site: minutes },
    ).quietUntil,
    null,
  );
  assert.equal(
    verdict(
      ruled([], "all", { frequency: { cap: "once" } }),
      facts({
        history: { ...facts().history, at: now - day },
        quiet: { lastAt: now - 5 * 60_000, thisVisit: true },
      }),
      { site: minutes },
    ).quietUntil,
    null,
  );
  assert.equal(
    verdict(
      settings,
      facts({ quiet: { lastAt: now - 16 * 60_000, thisVisit: true } }),
      {
        site: minutes,
      },
    ).verdict,
    "yes",
  );
  // Links, the address and the developer call always open theirs.
  for (const trigger of [
    "click",
    "address",
    "api",
    "anchor",
    "preview",
  ] as const)
    assert.ok(isExplicitOverlayTrigger(trigger));
  for (const trigger of [
    "load",
    "exit",
    "delay",
    "scroll",
    "idle",
    "form",
  ] as const)
    assert.ok(!isExplicitOverlayTrigger(trigger));
});

test("priority: the ordered ones first, then the rest; the first allowed wins", () => {
  const items = [
    { id: "a", created: 1 },
    { id: "b", created: 2 },
    { id: "c", created: 3 },
    { id: "d", created: 4 },
  ];
  assert.deepEqual(
    overlayPriorityOrder(
      items,
      ["c", "a", "gone"],
      (x, y) => x.created - y.created,
    ).map((item) => item.id),
    ["c", "a", "b", "d"],
  );
  const candidates = [
    { name: "low", priority: 3 },
    { name: "top", priority: 0 },
    { name: "mid", priority: 1 },
  ];
  assert.equal(overlayPick(candidates, () => true)?.name, "top");
  assert.equal(
    overlayPick(candidates, (candidate) => candidate.name !== "top")?.name,
    "mid",
  );
  assert.equal(
    overlayPick(candidates, () => false),
    null,
  );
});

test("sources, the site's clock, shares and the phone's exit intent", () => {
  assert.equal(overlaySourceOf(null), "direct");
  assert.equal(overlaySourceOf("www.google.com"), "search");
  assert.equal(overlaySourceOf("t.co"), "social");
  assert.equal(overlaySourceOf("news.example.com"), "referral");
  assert.equal(overlaySourceOf("mail.google.com"), "email");
  assert.equal(overlaySourceOf("www.google.com", { medium: "Email" }), "email");
  assert.equal(overlaySourceOf(null, { medium: "paid-social" }), "social");

  // 23:30 UTC on Monday is half past midnight on Tuesday in Berlin.
  const late = Date.UTC(2026, 10, 30, 23, 30);
  assert.deepEqual(overlayClock(late, "UTC"), {
    date: "2026-11-30",
    weekday: "mon",
    hour: 23,
    minute: 30,
  });
  assert.deepEqual(overlayClock(late, "Europe/Berlin"), {
    date: "2026-12-01",
    weekday: "tue",
    hour: 0,
    minute: 30,
  });
  // An unknown zone reads as UTC.
  assert.equal(overlayClock(late, "Mars/Olympus").hour, 23);
  assert.ok(isTimeZone("Europe/Berlin"));
  assert.ok(!isTimeZone("Mars/Olympus"));
  // A weekday rule follows the site's zone.
  const tuesday = ruled([{ type: "days", values: ["tue"] }]);
  assert.equal(
    verdict(tuesday, facts({ now: late }), {
      skipHistory: true,
      site: { ...site, timeZone: "Europe/Berlin" },
    }).verdict,
    "yes",
  );
  assert.equal(
    verdict(tuesday, facts({ now: late }), { skipHistory: true }).verdict,
    "no",
  );

  // A browser keeps its number; overlays get different ones; about half
  // of browsers are in a 50% share.
  assert.equal(overlayShareNumber("x", "o1"), overlayShareNumber("x", "o1"));
  const seeds = Array.from({ length: 2000 }, (_, index) => `browser-${index}`);
  const inside = seeds.filter((seed) => overlayShareNumber(seed, "o1") < 50);
  assert.ok(inside.length > 900 && inside.length < 1100, `${inside.length}`);
  const differs = seeds.filter(
    (seed) => overlayShareNumber(seed, "o1") !== overlayShareNumber(seed, "o2"),
  );
  assert.ok(differs.length > 1800);

  // A quick flick back up after a third of the page.
  const flick = { deepest: 40, from: 2000, to: 1700, ms: 300, viewport: 800 };
  assert.ok(isPhoneExitIntent(flick));
  assert.ok(!isPhoneExitIntent({ ...flick, deepest: 20 }));
  assert.ok(!isPhoneExitIntent({ ...flick, ms: 900 }));
  assert.ok(!isPhoneExitIntent({ ...flick, to: 1900 }));
});

test("rules read as plain sentences", () => {
  const sentence = (condition: object, names = {}) =>
    overlayConditionSentence(overlayConditionSchema.parse(condition), names);
  assert.equal(
    sentence({ type: "page", values: ["/pricing", "/blog/*"] }),
    "The page is /pricing or anywhere in /blog",
  );
  assert.equal(
    sentence({ type: "page", op: "starts", values: ["/docs"], not: true }),
    "The address doesn't start with /docs",
  );
  assert.equal(
    sentence({ type: "device", values: ["phone", "tablet"], not: true }),
    "They're not on a phone or a tablet",
  );
  assert.equal(
    sentence({ type: "country", values: ["DE", "AT"] }),
    "They're in Germany or Austria",
  );
  assert.equal(
    sentence({ type: "source", values: ["email"] }),
    "They came from email",
  );
  assert.equal(
    sentence({ type: "referrer", value: "google" }),
    "The referrer contains “google”",
  );
  assert.equal(
    sentence({ type: "referrer", value: "google", not: true }),
    "The referrer doesn't contain “google”",
  );
  assert.equal(
    sentence({ type: "visits", min: 3, not: true }),
    "It's one of their first 2 visits",
  );
  assert.equal(
    sentence({ type: "visits", min: 2, not: true }),
    "It's their first visit",
  );
  assert.equal(
    sentence({ type: "visits", min: 2 }),
    "It's their 2nd visit or later",
  );
  assert.equal(
    sentence(
      { type: "form", formId: "f1", not: true },
      { forms: { f1: "Newsletter" } },
    ),
    "They haven't sent “Newsletter”",
  );
  assert.equal(
    sentence(
      { type: "overlay", overlayId: "o2", did: "closed" },
      { overlays: { o2: "Spring sale" } },
    ),
    "They have closed “Spring sale”",
  );
  assert.equal(
    sentence({ type: "dates", from: "2026-12-01", to: "2026-12-24" }),
    "It's from 1 Dec 2026 to 24 Dec 2026",
  );
  assert.equal(
    sentence({ type: "hours", from: 22, to: 6 }),
    "It's between 22:00 and 06:00",
  );
  assert.equal(
    sentence({ type: "share", percent: 20 }),
    "They're in a 20% share of visitors",
  );
  // The Overlay tab's summary line.
  assert.equal(
    overlayWhoSummary(
      ruled([
        { type: "visitor", value: "returning" },
        { type: "form", formId: "f1", not: true },
      ]),
      { forms: { f1: "Newsletter" } },
    ),
    "They're returning and they haven't sent “Newsletter”",
  );
  assert.equal(
    overlayWhoSummary(
      ruled([
        { type: "consent" },
        { type: "signedIn" },
        { type: "trial" },
        { type: "visits", min: 2 },
      ]),
    ),
    "They've accepted cookies, and they're signed in, and 2 more",
  );
  assert.equal(
    overlayWhoSummary(ruled([], "all", { phone: "hidden" })),
    "Everyone, on every page, not on phones",
  );
  // A failed condition explains itself in the verdict's summary.
  assert.equal(
    verdict(
      ruled([{ type: "page", values: ["/pricing"] }]),
      facts({ path: "/about" }),
      { skipHistory: true },
    ).summary,
    "No: “The page is /pricing” isn't true here. This page is /about.",
  );
});

test("sent a form in the last N days, or more than N days ago (PRD 95, part B)", () => {
  const opts = { skipHistory: true };
  const within = ruled([
    { type: "form", formId: "f1", when: "within", days: 90 },
  ]);
  const before = ruled([
    { type: "form", formId: "f1", when: "before", days: 90 },
  ]);
  // "Until they answer, then again after 90 days": hidden for 30 days on.
  const unanswered = ruled([
    { type: "form", formId: "f1", not: true, when: "within", days: 90 },
  ]);
  const sentAgo = (days: number) =>
    facts({ formsSent: ["f1"], formsSentAt: { f1: now - days * day } });
  assert.equal(verdict(within, sentAgo(30), opts).verdict, "yes");
  assert.equal(verdict(within, sentAgo(100), opts).verdict, "no");
  assert.equal(verdict(before, sentAgo(30), opts).verdict, "no");
  assert.equal(verdict(before, sentAgo(100), opts).verdict, "yes");
  assert.equal(verdict(unanswered, sentAgo(30), opts).verdict, "no");
  assert.equal(verdict(unanswered, sentAgo(100), opts).verdict, "yes");
  // Never sent: never within, never before, so asked.
  assert.equal(verdict(within, facts(), opts).verdict, "no");
  assert.equal(verdict(before, facts(), opts).verdict, "no");
  assert.equal(verdict(unanswered, facts(), opts).verdict, "yes");
  // A send with no time counts as just now.
  assert.equal(
    verdict(unanswered, facts({ formsSent: ["f1"] }), opts).verdict,
    "no",
  );
  // The reason says how long ago.
  assert.equal(
    verdict(within, sentAgo(100), opts).reasons[0]?.why,
    "They sent it 100 days ago.",
  );
  assert.equal(
    verdict(before, sentAgo(0), opts).reasons[0]?.why,
    "They sent it just now.",
  );
  const sentence = (condition: object) =>
    overlayConditionSentence(overlayConditionSchema.parse(condition), {
      forms: { f1: "NPS" },
    });
  assert.equal(
    sentence({ type: "form", formId: "f1", when: "within", days: 90 }),
    "They have sent “NPS” in the last 90 days",
  );
  assert.equal(
    sentence({
      type: "form",
      formId: "f1",
      when: "within",
      days: 1,
      not: true,
    }),
    "They haven't sent “NPS” in the last 1 day",
  );
  assert.equal(
    sentence({ type: "form", formId: "f1", when: "before", days: 30 }),
    "They sent “NPS” more than 30 days ago",
  );
  assert.equal(
    sentence({
      type: "form",
      formId: "f1",
      when: "before",
      days: 30,
      not: true,
    }),
    "They haven't sent “NPS”, or did in the last 30 days",
  );
  // Days stay within a year.
  assert.ok(
    !overlayConditionSchema.safeParse({
      type: "form",
      formId: "f1",
      when: "within",
      days: 366,
    }).success,
  );
});

test("a starter's rule names the form made with it", () => {
  const own = {
    type: "form",
    formId: overlayStarterOwnForm,
    not: true,
    when: "within",
    days: 90,
  } as const;
  const audience = ruled([
    { type: "group", match: "any", conditions: [{ type: "signedIn" }, own] },
    own,
    { type: "visits", min: 2 },
  ]).audience;
  const named = withStarterForm(audience, "form-9");
  assert.deepEqual(
    named.conditions.map((item) =>
      item.type === "group"
        ? item.conditions.map((each) =>
            each.type === "form" ? each.formId : each.type,
          )
        : item.type === "form"
          ? item.formId
          : item.type,
    ),
    [["signedIn", "form-9"], "form-9", "visits"],
  );
  // No form: those conditions go, and a group left empty with them.
  const alone = ruled([
    { type: "group", match: "any", conditions: [own] },
    own,
    { type: "visits", min: 2 },
  ]).audience;
  assert.deepEqual(
    withStarterForm(alone, null).conditions.map((item) => item.type),
    ["visits"],
  );
});

test("the store's facts: the server's and the product's are maybe until known", () => {
  const settings = ruled([
    { type: "ordered", not: true },
    { type: "freeDelivery" },
  ]);
  // Whether they've ordered and free delivery come from the server.
  assert.deepEqual(overlayServerNeeds(settings), ["ordered", "freeDelivery"]);
  const unknown = verdict(settings, facts(), { skipHistory: true });
  assert.equal(unknown.verdict, "maybe");
  assert.deepEqual(unknown.needs, ["ordered", "freeDelivery"]);
  const known = verdict(
    settings,
    facts({ ordered: false, freeDelivery: { amount: 5000, currency: "GBP" } }),
    { skipHistory: true },
  );
  assert.equal(known.verdict, "yes");
  assert.match(known.reasons[1]?.why ?? "", /Orders over £50\.00 ship free/);
  // The cart is the browser's: an empty one isn't "at least 1".
  assert.equal(
    verdict(ruled([{ type: "cart", min: 1 }]), facts(), { skipHistory: true })
      .verdict,
    "no",
  );
  // A product's stock is loaded by the page, never asked of the server.
  const stock = ruled([{ type: "soldOut" }]);
  assert.equal(overlayReadsProduct(stock), true);
  assert.equal(overlayReadsProduct(settings), false);
  assert.deepEqual(overlayServerNeeds(stock), []);
  const loading = verdict(stock, facts(), { skipHistory: true });
  assert.equal(loading.verdict, "maybe");
  assert.deepEqual(loading.needs, []);
  // Off a product page it's not sold out, so "isn't sold out" holds there.
  const elsewhere = facts({ soldOut: null });
  assert.equal(verdict(stock, elsewhere, { skipHistory: true }).verdict, "no");
  assert.equal(
    verdict(ruled([{ type: "soldOut", not: true }]), elsewhere, {
      skipHistory: true,
    }).verdict,
    "yes",
  );
});
