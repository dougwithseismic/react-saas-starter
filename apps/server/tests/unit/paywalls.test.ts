import assert from "node:assert/strict";
import test from "node:test";
import {
  type AccessViewer,
  defaultOverlaySettings,
  effectiveAccess,
  everyoneViewer,
  foldersOver,
  hasLockedBlocks,
  isPopupKind,
  isUnlockRule,
  lockContent,
  lockedBlockProducts,
  lockedPageNode,
  lockOffersQuerySchema,
  type PageContent,
  pageContentSchema,
  passes,
  planOfSubscriptions,
  plansFor,
  popupKinds,
  readAccessRule,
  readPageAccess,
  rulePlanWords,
  ruleSentence,
  viewerFor,
  whyLockedText,
} from "@repo/contracts";
import type Stripe from "stripe";
import { fixedWindow } from "../../src/middleware/rate-limit.js";
import {
  courseAddressPattern,
  courseSlugAt,
  monthlyAmount,
  paywallConversion,
  paywallSaleConversion,
} from "../../src/modules/paywalls/attribution.js";
import { productInLockMessage } from "../../src/modules/paywalls/product-locks.js";
import { withoutPaywallParams } from "../../src/modules/paywalls/service.js";
import { sealTrees } from "../../src/modules/paywalls/site.js";

// Members-only content's rules (PRD 94).
const signedOut = everyoneViewer;
const free: AccessViewer = { signedIn: true, plans: ["free"], staff: false };
const pro: AccessViewer = { signedIn: true, plans: ["pro"], staff: false };
const team: AccessViewer = { signedIn: true, plans: ["team"], staff: false };
const admin: AccessViewer = { signedIn: true, plans: [], staff: true };

test("each rule opens for the plans it names, and admins always pass", () => {
  const rules = {
    signedIn: { signedIn: true } as const,
    paid: { paid: true } as const,
    team: { plans: ["team" as const] },
    api: { feature: "apiAccess" as const },
    audit: { feature: "auditLog" as const },
  };
  const table: [AccessViewer, Record<keyof typeof rules, boolean>][] = [
    [
      signedOut,
      { signedIn: false, paid: false, team: false, api: false, audit: false },
    ],
    [
      free,
      { signedIn: true, paid: false, team: false, api: false, audit: false },
    ],
    [pro, { signedIn: true, paid: true, team: false, api: true, audit: false }],
    [team, { signedIn: true, paid: true, team: true, api: true, audit: true }],
    [admin, { signedIn: true, paid: true, team: true, api: true, audit: true }],
  ];
  for (const [viewer, expected] of table)
    for (const [name, rule] of Object.entries(rules))
      assert.equal(
        passes(rule, viewer),
        expected[name as keyof typeof rules],
        `${JSON.stringify(viewer)} ${name}`,
      );
  // No rule is everyone.
  assert.equal(passes(null, signedOut), true);
  assert.deepEqual(plansFor({ feature: "apiAccess" }), ["pro", "team"]);
  assert.deepEqual(plansFor({ signedIn: true }), ["free"]);
});

test("a bought-product rule opens for anyone who owns one of its products, whatever their plan", () => {
  const rule = { products: ["guide", "kit"] };
  assert.equal(passes(rule, signedOut), false);
  assert.equal(passes(rule, team), false);
  assert.equal(passes(rule, { ...free, products: ["kit"] }), true);
  assert.equal(passes(rule, { ...pro, products: ["other"] }), false);
  // Owning it but signed out (a stale list) never opens it.
  assert.equal(passes(rule, { ...signedOut, products: ["kit"] }), false);
  assert.equal(passes(rule, admin), true);
  assert.deepEqual(plansFor(rule), []);
  assert.equal(readAccessRule({ products: [] }), null);
  assert.deepEqual(readAccessRule(rule), rule);
  assert.equal(
    ruleSentence({ products: ["guide"] }),
    "For people who bought the product.",
  );
  assert.equal(ruleSentence(rule), "For people who bought any of 2 products.");
  assert.equal(rulePlanWords(rule), "a one-off purchase");
  // "Unlock this page" is a rule naming the page's own product alone.
  assert.equal(isUnlockRule({ products: ["guide"] }, "guide"), true);
  assert.equal(isUnlockRule(rule, "guide"), false);
  assert.equal(isUnlockRule({ products: ["guide"] }, null), false);
  assert.equal(isUnlockRule({ paid: true }, "guide"), false);
  assert.equal(isUnlockRule(null, "guide"), false);
  // The offers' query: deduplicated, empties dropped, 20 at most.
  assert.deepEqual(
    lockOffersQuerySchema.parse({ products: "a,,b,a" }).products,
    ["a", "b"],
  );
  const many = Array.from({ length: 30 }, (_, index) => `p${index}`);
  assert.equal(
    lockOffersQuerySchema.parse({ products: many.join(",") }).products.length,
    20,
  );
});

test("a person in several organisations passes on any of their plans", () => {
  const both: AccessViewer = {
    signedIn: true,
    plans: ["free", "team"],
    staff: false,
  };
  assert.equal(passes({ plans: ["team"] }, both), true);
  assert.equal(passes({ feature: "auditLog" }, both), true);
  assert.equal(
    passes({ plans: ["pro"] }, { ...both, plans: ["free", "free"] }),
    false,
  );
});

test("a plan counts while it's active, trialing or past due, not once canceled", () => {
  assert.equal(
    planOfSubscriptions([{ plan: "pro", status: "trialing" }]),
    "pro",
  );
  assert.equal(planOfSubscriptions([{ plan: "pro", status: "active" }]), "pro");
  assert.equal(
    planOfSubscriptions([{ plan: "team", status: "past_due" }]),
    "team",
  );
  assert.equal(
    planOfSubscriptions([{ plan: "pro", status: "canceled" }]),
    "free",
  );
  assert.equal(
    planOfSubscriptions([{ plan: "pro", status: "unpaid" }]),
    "free",
  );
  assert.equal(
    planOfSubscriptions([
      { plan: "pro", status: "canceled" },
      { plan: "team", status: "active" },
    ]),
    "team",
  );
  assert.equal(planOfSubscriptions([]), "free");
});

test("Viewing as gives each choice its viewer", () => {
  assert.equal(passes({ paid: true }, viewerFor("everyone")), false);
  assert.equal(passes({ signedIn: true }, viewerFor("signedIn")), true);
  assert.equal(passes({ paid: true }, viewerFor("signedIn")), false);
  assert.equal(passes({ plans: ["team"] }, viewerFor("pro")), false);
  assert.equal(passes({ plans: ["team"] }, viewerFor("team")), true);
  assert.equal(passes({ plans: ["team"] }, viewerFor("access")), true);
});

test("a broken rule or setting stays locked", () => {
  assert.equal(readAccessRule({ plans: [] }), null);
  assert.equal(readAccessRule({ plans: ["gold"] }), null);
  assert.deepEqual(readPageAccess({ rule: { what: true } }), {
    rule: { paid: true },
    paywall: null,
    visible: 0,
  });
  assert.equal(readPageAccess(null), null);
  assert.deepEqual(readPageAccess({ rule: null }), {
    rule: null,
    paywall: null,
    visible: 1,
  });
});

test("a page follows the deepest folder that sets access, unless it sets its own", () => {
  const folders = new Map([
    ["guides", { rule: { paid: true as const }, paywall: null, visible: 1 }],
    [
      "guides/team",
      { rule: { plans: ["team" as const] }, paywall: "pw-1", visible: 0 },
    ],
    ["guides/free", { rule: null, paywall: null, visible: 1 }],
  ]);
  const at = (slug: string, access: unknown = null) =>
    effectiveAccess({ access, over: foldersOver(slug) }, folders);
  assert.deepEqual(at("guides/start")?.rule, { paid: true });
  assert.deepEqual(at("guides/start")?.from, {
    scope: "folder",
    folder: "guides",
  });
  assert.deepEqual(at("guides/team/reports")?.rule, { plans: ["team"] });
  // A folder set to Everyone opens what's under it.
  assert.equal(at("guides/free/intro"), null);
  // The page's own setting wins, Everyone included.
  assert.equal(
    at("guides/start", { rule: null, paywall: null, visible: 1 }),
    null,
  );
  assert.deepEqual(
    at("blog/post", { rule: { signedIn: true }, paywall: null, visible: 2 })
      ?.from,
    { scope: "page" },
  );
  assert.equal(at("blog/post"), null);
});

type TreeNode = {
  type: { resolvedName: string };
  isCanvas?: boolean;
  props: Record<string, unknown>;
  nodes: string[];
  parent: string | null;
};
const tree = (): Record<string, TreeNode> => ({
  ROOT: {
    type: { resolvedName: "Page" },
    isCanvas: true,
    props: {},
    nodes: ["intro", "box", "more"],
    parent: null,
  },
  intro: {
    type: { resolvedName: "Text" },
    props: { text: "Free intro" },
    nodes: [],
    parent: "ROOT",
  },
  box: {
    type: { resolvedName: "Locked" },
    isCanvas: true,
    props: { rule: { plans: ["team"] }, paywall: "pw-1", otherwise: "paywall" },
    nodes: ["secret"],
    parent: "ROOT",
  },
  secret: {
    type: { resolvedName: "Text" },
    props: { text: "Team-only numbers" },
    nodes: [],
    parent: "box",
  },
  more: {
    type: { resolvedName: "Text" },
    props: { text: "The rest of the page" },
    nodes: [],
    parent: "ROOT",
  },
});

test("a Locked block's children are cut out for anyone who doesn't pass", () => {
  const content = tree();
  assert.equal(hasLockedBlocks(content), true);
  const out = lockContent(content, pro);
  const text = JSON.stringify(out.content);
  assert.ok(!text.includes("Team-only numbers"));
  assert.ok(text.includes("Free intro"));
  assert.equal(out.content.box?.props.sealed, true);
  assert.deepEqual(out.content.box?.nodes, []);
  assert.deepEqual(out.sealed, [
    {
      node: "box",
      rule: { plans: ["team"] },
      paywall: "pw-1",
      page: false,
      opensAt: null,
    },
  ]);
  // The tree it was given is untouched, and passing changes nothing.
  assert.ok(JSON.stringify(content).includes("Team-only numbers"));
  assert.equal(lockContent(content, team).content, content);
  assert.equal(lockContent(content, admin).sealed.length, 0);
});

test("a block set to hide goes, children and all", () => {
  const content = tree();
  if (content.box) content.box.props.otherwise = "hide";
  const out = lockContent(content, signedOut);
  assert.equal(out.content.box, undefined);
  assert.deepEqual(out.content.ROOT?.nodes, ["intro", "more"]);
  assert.equal(out.sealed.length, 0);
  assert.ok(!JSON.stringify(out.content).includes("Team-only"));
});

test("a locked page keeps its first sections and seals the rest", () => {
  const content = tree();
  const out = lockContent(content, signedOut, {
    rule: { paid: true },
    paywall: null,
    visible: 1,
  });
  assert.deepEqual(out.content.ROOT?.nodes, ["intro", lockedPageNode]);
  const text = JSON.stringify(out.content);
  assert.ok(!text.includes("The rest of the page"));
  assert.ok(!text.includes("Team-only numbers"));
  assert.equal(out.content[lockedPageNode]?.props.page, true);
  assert.deepEqual(out.sealed, [
    {
      node: lockedPageNode,
      rule: { paid: true },
      paywall: null,
      page: true,
      opensAt: null,
    },
  ]);
  // None shown: just the paywall.
  const none = lockContent(content, signedOut, {
    rule: { paid: true },
    paywall: null,
    visible: 0,
  });
  assert.deepEqual(none.content.ROOT?.nodes, [lockedPageNode]);
  // A Pro member passes the page but not the Team block inside it.
  const asPro = lockContent(content, pro, {
    rule: { paid: true },
    paywall: null,
    visible: 1,
  });
  assert.deepEqual(asPro.content.ROOT?.nodes, ["intro", "box", "more"]);
  assert.equal(asPro.sealed.length, 1);
});

test("the copy says who it's for", () => {
  assert.equal(rulePlanWords({ plans: ["pro", "team"] }), "Pro or Team");
  assert.equal(rulePlanWords({ signedIn: true }), "a free account");
  assert.match(ruleSentence({ feature: "auditLog" }), /Audit log: Team/);
  assert.match(whyLockedText({ plans: ["team"] }), /Upgrade to Team/);
  assert.equal(ruleSentence(null), "Everyone can read it.");
});

test("a conversion counts its price by the month, for every seat", () => {
  const price = (interval: "month" | "year" | "week", count = 1) => ({
    unit_amount: 1200,
    recurring: { interval, interval_count: count } as never,
  });
  assert.equal(monthlyAmount(price("month"), 1), 1200);
  assert.equal(monthlyAmount(price("year"), 1), 100);
  assert.equal(monthlyAmount(price("month"), 3), 3600);
  assert.equal(monthlyAmount(price("month", 3), 1), 400);
  assert.equal(monthlyAmount(price("week"), null), 5200);
  assert.equal(monthlyAmount({ unit_amount: 1200, recurring: null }, 1), 0);
  assert.equal(monthlyAmount(null, 1), 0);
});

test("a page can hold Locked blocks with a rule; an overlay can't hold any", () => {
  const issues = (content: unknown) => {
    const parsed = pageContentSchema.safeParse(content);
    return parsed.success
      ? []
      : parsed.error.issues.map((each) => each.message);
  };
  assert.deepEqual(issues(tree()), []);
  const ruleless = tree();
  if (ruleless.box) ruleless.box.props.rule = null;
  assert.match(issues(ruleless).join(" "), /needs a rule/);
  // An overlay goes to every visitor whole, so nothing would cut it out.
  for (const kind of ["modal", "paywall"] as const) {
    const overlay = tree();
    if (overlay.ROOT)
      overlay.ROOT.props = { overlay: defaultOverlaySettings(kind) };
    assert.match(issues(overlay).join(" "), /can't hold a Locked block/);
  }
});

test("only what the page reaches from its root is kept once something's sealed", () => {
  const content = tree();
  // Names a sealed block as its parent without being listed in it: the
  // walk from ROOT never reaches it, so it mustn't ride along.
  content.stray = {
    type: { resolvedName: "Text" },
    props: { text: "Orphaned team text" },
    nodes: [],
    parent: "box",
  };
  // Listed nowhere, with no parent at all.
  content.loose = {
    type: { resolvedName: "Text" },
    props: { text: "Loose team text" },
    nodes: [],
  } as never;
  const out = lockContent(content, pro);
  const text = JSON.stringify(out.content);
  assert.ok(!text.includes("Orphaned team text"));
  assert.ok(!text.includes("Loose team text"));
  assert.ok(text.includes("Free intro"));
  assert.deepEqual(Object.keys(out.content).sort(), [
    "ROOT",
    "box",
    "intro",
    "more",
  ]);
});

test("only the popup kinds open by themselves; a paywall waits for a lock", () => {
  assert.equal(isPopupKind("paywall"), false);
  assert.equal(isPopupKind("modal"), true);
  assert.equal(isPopupKind(undefined), false);
  assert.ok(!popupKinds.includes("paywall" as never));
  assert.ok(popupKinds.includes("banner"));
});

test("checkout comes back to a page of the site, without the paywall's params", () => {
  assert.equal(
    withoutPaywallParams("/guide?paywall=done&paywall-plan=pro&ref=x#top"),
    "/guide?ref=x",
  );
  assert.equal(withoutPaywallParams("/guide"), "/guide");
  // A dot segment can't turn it into another site's address.
  assert.equal(withoutPaywallParams("/.//evil.com"), null);
  assert.equal(withoutPaywallParams("//evil.com/x"), null);
  assert.equal(withoutPaywallParams("https://evil.com/x"), null);
});

test("a paywall's conversion: its plan's item, a trial at no MRR, discounts off", () => {
  const prices = {
    pro: { month: ["price_pro"], year: [] },
    team: { month: ["price_team", "price_seat"], year: [] },
  };
  const price = (id: string, unit: number) =>
    ({
      id,
      unit_amount: unit,
      currency: "usd",
      recurring: { interval: "month", interval_count: 1 },
    }) as unknown as Stripe.Price;
  const subscription = (
    status: Stripe.Subscription.Status,
    extra: Partial<Stripe.Subscription> = {},
  ) =>
    ({
      status,
      currency: "usd",
      metadata: {
        organizationId: "org-1",
        userId: "user-1",
        plan: "pro",
        paywall: "pw-1",
        paywallPath: "/guide",
      },
      items: {
        data: [
          { price: price("price_addon", 500), quantity: 1 },
          { price: price("price_pro", 2000), quantity: 1 },
        ],
      },
      ...extra,
    }) as unknown as Stripe.Subscription;
  const paid = paywallConversion(subscription("active"), prices);
  // The plan's item, not the first one on the subscription.
  assert.equal(paid?.properties.amount, 2000);
  assert.equal(paid?.properties.trial, false);
  assert.equal(paid?.properties.path, "/guide");
  // Not on a course: none named (PRD 135).
  assert.equal("course" in (paid?.properties ?? {}), false);
  // On a course: its id, and the subscription it started.
  const fromCourse = paywallConversion(
    subscription("active", {
      id: "sub_course",
      metadata: {
        organizationId: "org-1",
        userId: "user-1",
        plan: "pro",
        paywall: "pw-1",
        paywallPath: "/fr/courses/intro/lesson-two",
        paywallCourse: "course-1",
      },
    }),
    prices,
  );
  assert.equal(fromCourse?.properties.course, "course-1");
  assert.equal(fromCourse?.properties.subscription, "sub_course");
  // A trial counts, with no revenue until it's paid for.
  const trial = paywallConversion(subscription("trialing"), prices);
  assert.equal(trial?.properties.trial, true);
  assert.equal(trial?.properties.amount, 0);
  // Not started yet, or not from a paywall: nothing.
  assert.equal(paywallConversion(subscription("incomplete"), prices), null);
  assert.equal(
    paywallConversion(
      subscription("active", { metadata: { organizationId: "org-1" } }),
      prices,
    ),
    null,
  );
  // A coupon that keeps applying comes off; one for the first invoice doesn't.
  const coupon = (duration: string, off: Partial<Stripe.Coupon>) =>
    ({ source: { coupon: { duration, ...off } } }) as never;
  assert.equal(
    paywallConversion(
      subscription("active", {
        discounts: [coupon("forever", { percent_off: 25 })],
      }),
      prices,
    )?.properties.amount,
    1500,
  );
  assert.equal(
    paywallConversion(
      subscription("active", {
        discounts: [coupon("repeating", { amount_off: 500, currency: "usd" })],
      }),
      prices,
    )?.properties.amount,
    1500,
  );
  assert.equal(
    paywallConversion(
      subscription("active", {
        discounts: [coupon("once", { percent_off: 50 })],
      }),
      prices,
    )?.properties.amount,
    2000,
  );
});

test("a checkout's course is found from its page or a lesson's, in any language", () => {
  assert.equal(courseSlugAt("/courses/intro"), "intro");
  assert.equal(courseSlugAt("/courses/intro/"), "intro");
  assert.equal(courseSlugAt("/courses/intro/lesson-two"), "intro");
  assert.equal(courseSlugAt("/fr/courses/intro"), "intro");
  assert.equal(courseSlugAt("/pt-br/courses/Intro/lesson-two?x=1#y"), "intro");
  // Not a course's page: the list, a reserved address, a deeper page,
  // another folder, or a prefix that isn't one of the site's languages.
  assert.equal(courseSlugAt("/courses"), null);
  assert.equal(courseSlugAt("/courses/list"), null);
  assert.equal(courseSlugAt("/courses/intro/lesson-two/more"), null);
  assert.equal(courseSlugAt("/guides/intro"), null);
  assert.equal(courseSlugAt("/zz/courses/intro"), null);
  // How an older conversion is matched, by its address: under the
  // course's slugs, its current one and its former, in any language.
  const pattern = new RegExp(courseAddressPattern(["intro", "old.intro"]), "i");
  for (const path of [
    "/courses/intro",
    "/courses/intro/",
    "/courses/intro/lesson-two",
    "/fr/courses/intro",
    "/es-419/courses/old.intro/lesson-two",
  ])
    assert.ok(pattern.test(path), path);
  for (const path of [
    "/courses/intro-two",
    "/courses/oldxintro",
    "/courses/intro/lesson-two/more",
    "/blog/courses/intro",
    "/zz/courses/intro",
  ])
    assert.ok(!pattern.test(path), path);
});

test("a fixed window counts each key and starts afresh when it ends", () => {
  let at = 0;
  const window = fixedWindow({ limit: 2, windowMs: 60_000, now: () => at });
  assert.deepEqual(window.take("a"), { ok: true });
  assert.deepEqual(window.take("a"), { ok: true });
  assert.deepEqual(window.take("b"), { ok: true });
  at = 15_000;
  assert.deepEqual(window.take("a"), { ok: false, retryAfter: 45 });
  at = 60_000;
  assert.deepEqual(window.take("a"), { ok: true });
});

test("the page, header and footer are sealed together, the page's own lock on the page only", () => {
  const tree = (
    lockId: string,
    rule: Record<string, unknown>,
    otherwise = "paywall",
  ) =>
    ({
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: ["intro", lockId],
      },
      intro: {
        type: { resolvedName: "Text" },
        props: { text: "open" },
        nodes: [],
        parent: "ROOT",
      },
      [lockId]: {
        type: { resolvedName: "Locked" },
        isCanvas: true,
        props: { rule, otherwise, paywall: null },
        nodes: [],
        parent: "ROOT",
      },
    }) as unknown as PageContent;
  const visitor = { signedIn: false, plans: [], staff: false };
  const { contents, sealed, hidden } = sealTrees(
    visitor,
    { rule: { signedIn: true }, paywall: null, visible: 1 },
    [
      tree("body", { paid: true }),
      tree("top", { signedIn: true }),
      tree("bottom", { paid: true }, "hide"),
    ],
  );
  // The page's lock cuts the page after its first section; the header
  // keeps its own block, sealed; the footer's hides.
  assert.deepEqual(
    sealed.map((lock) => lock.node),
    [lockedPageNode, "top"],
  );
  assert.deepEqual(hidden, ["bottom"]);
  assert.deepEqual(contents[0]?.ROOT?.nodes, ["intro", lockedPageNode]);
  assert.deepEqual(contents[1]?.ROOT?.nodes, ["intro", "top"]);
  assert.deepEqual(contents[2]?.ROOT?.nodes, ["intro"]);
  // A member passes all of it.
  const member = sealTrees(
    { signedIn: true, plans: ["pro"], staff: false },
    { rule: { signedIn: true }, paywall: null, visible: 1 },
    [tree("body", { paid: true }), tree("top", { signedIn: true })],
  );
  assert.deepEqual([member.sealed, member.hidden], [[], []]);
});

test("a paywall's store sale: its products' lines, after the order's discount", () => {
  const order = (attribution: { paywall?: unknown } | null, discount = 0) => ({
    id: "ord_1",
    currency: "GBP",
    subtotal: 3000,
    discount,
    attribution,
  });
  const sale = {
    paywall: "pw_1",
    path: "/guide",
    device: "phone",
    source: "search",
    products: ["prod_guide", "prod_course"],
  };
  const lines = [
    {
      productId: "prod_guide",
      unitPrice: 1000,
      quantity: 1,
      bundleLineId: null,
    },
    // The rest of the cart isn't the paywall's.
    { productId: "prod_mug", unitPrice: 1500, quantity: 1, bundleLineId: null },
    {
      productId: "prod_course",
      unitPrice: 250,
      quantity: 2,
      bundleLineId: null,
    },
    // A bundle's item is inside its line, at 0.
    { productId: "prod_guide", unitPrice: 0, quantity: 1, bundleLineId: "l1" },
  ];
  assert.deepEqual(paywallSaleConversion(order({ paywall: sale }), lines), {
    paywall: "pw_1",
    plan: "product",
    path: "/guide",
    device: "phone",
    source: "search",
    order: "ord_1",
    currency: "gbp",
    sale: 1500,
  });
  // A tenth off the order: a tenth off its products.
  assert.equal(
    paywallSaleConversion(order({ paywall: sale }, 300), lines)?.sale,
    1350,
  );
  // Started on a course's page (PRD 135): the course the order kept.
  assert.equal(
    paywallSaleConversion(
      order({ paywall: { ...sale, course: "course-1" } }),
      lines,
    )?.course,
    "course-1",
  );
  // The plain message counts as "default"; no device or source, none sent.
  const plain = paywallSaleConversion(
    order({ paywall: { path: "/guide", products: ["prod_guide"] } }),
    lines,
  );
  assert.equal(plain?.paywall, "default");
  assert.equal("device" in (plain ?? {}), false);
  // No paywall, a stored shape this build can't read, or none of its
  // products bought: no conversion.
  assert.equal(paywallSaleConversion(order(null), lines), null);
  assert.equal(paywallSaleConversion(order({}), lines), null);
  assert.equal(
    paywallSaleConversion(
      order({ paywall: { path: "//x", products: [] } }),
      lines,
    ),
    null,
  );
  assert.equal(
    paywallSaleConversion(
      order({ paywall: { ...sale, products: ["prod_other"] } }),
      lines,
    ),
    null,
  );
});

test("the products Locked blocks name, and why a named one isn't deleted", () => {
  const tree = {
    ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["a", "b"] },
    a: {
      type: { resolvedName: "Locked" },
      props: { rule: { products: ["p1", "p2"] } },
      nodes: [],
    },
    b: {
      type: { resolvedName: "Locked" },
      props: { rule: { plans: ["pro"] } },
      nodes: [],
    },
    // Not a lock: the id in a Text's words names nothing.
    c: { type: { resolvedName: "Text" }, props: { text: "p3" }, nodes: [] },
  };
  assert.deepEqual(lockedBlockProducts({ title: "x", content: tree }).sort(), [
    "p1",
    "p2",
  ]);
  assert.deepEqual(lockedBlockProducts(null), []);
  assert.equal(
    productInLockMessage(["the page /guide"]),
    "The page /guide opens for its buyers, so deleting it would lock them out. Take it off that lock first, or archive it: archived, its buyers keep what they bought.",
  );
  assert.match(
    productInLockMessage(["the page /a", "the folder /b/"]),
    /^The page \/a and the folder \/b\/ open for its buyers.*those locks/,
  );
  assert.match(
    productInLockMessage(["one", "two", "three", "four", "five"]),
    /^One, two, three and 2 more open/,
  );
});
