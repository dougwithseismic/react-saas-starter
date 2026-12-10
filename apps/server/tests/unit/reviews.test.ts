import assert from "node:assert/strict";
import test from "node:test";
import {
  courseSiteStructuredData,
  defaultReviewSettings,
  headFor,
  headHtml,
  memberFor,
  memberLongEnough,
  type PageReviews,
  type PublicCourse,
  type PublicProduct,
  type PublicReview,
  productStructuredData,
  type ReviewFacts,
  reviewAskDue,
  reviewEligibility,
  reviewerName,
  reviewInputSchema,
  reviewSettingsInputSchema,
  reviewStructuredData,
  reviewSummaryOf,
  reviewSummaryOfCounts,
  reviewsBlockLimit,
  reviewsBlockOf,
  reviewsBlockShows,
  reviewsBlocksIn,
  reviewsBlockTarget,
  storeStructuredData,
  tidyReviewBody,
  verifiedReason,
} from "@repo/contracts";
import {
  readReviewRequestsToken,
  reviewRequestsToken,
  reviewWritePath,
} from "../../src/modules/reviews/mail.js";

/*
 * Verified reviews (PRD 129, part A), the parts that need no database: who
 * may review from what the store, courses and community recorded, the
 * average (hidden and unverified reviews never count), the days exactly at
 * the edge, the names pages show, and structured data that writes no
 * rating for zero reviews and can't be broken out of by a review's words.
 */

const day = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-07T12:00:00.000Z");
const ago = (days: number, ms = 0) => new Date(now.getTime() - days * day - ms);
const person = { readOnly: false, emailVerified: true };
const settings = defaultReviewSettings;

test("only a buyer, a student who finished or a long-enough member may review, once", () => {
  const can = (facts: ReviewFacts) => reviewEligibility(facts, settings, now);
  // A product: a paid order that still holds it.
  assert.deepEqual(
    can({ kind: "product", person, reviewed: false, bought: true }),
    { ok: true, verified: { by: "purchase", days: null } },
  );
  // A refunded order no longer holds it: `bought` is false.
  assert.deepEqual(
    can({ kind: "product", person, reviewed: false, bought: false }),
    { ok: false, why: "not-buyer" },
  );
  assert.deepEqual(can({ kind: "product", person, reviewed: false }), {
    ok: false,
    why: "not-buyer",
  });
  // A course: finished.
  assert.deepEqual(
    can({ kind: "course", person, reviewed: false, finished: true }),
    { ok: true, verified: { by: "completion", days: null } },
  );
  assert.deepEqual(
    can({ kind: "course", person, reviewed: false, finished: false }),
    { ok: false, why: "not-finished" },
  );
  // Buying a product says nothing about a course, or the other way round.
  assert.equal(
    can({ kind: "course", person, reviewed: false, bought: true }).ok,
    false,
  );
  assert.equal(
    can({ kind: "product", person, reviewed: false, finished: true }).ok,
    false,
  );
  // One per person per thing.
  assert.deepEqual(
    can({ kind: "product", person, reviewed: true, bought: true }),
    { ok: false, why: "reviewed" },
  );
  assert.deepEqual(
    can({ kind: "course", person, reviewed: true, finished: true }),
    { ok: false, why: "reviewed" },
  );
  // Signed out, read-only, or an unconfirmed email.
  assert.deepEqual(
    can({ kind: "product", person: null, reviewed: false, bought: true }),
    { ok: false, why: "signed-out" },
  );
  assert.deepEqual(
    can({
      kind: "product",
      person: { readOnly: true, emailVerified: true },
      reviewed: false,
      bought: true,
    }),
    { ok: false, why: "read-only" },
  );
  assert.deepEqual(
    can({
      kind: "product",
      person: { readOnly: false, emailVerified: false },
      reviewed: false,
      bought: true,
    }),
    { ok: false, why: "unconfirmed" },
  );
});

test("a member reviews the community after exactly the days set, not a second sooner", () => {
  const member = (since: Date | null, open = true) =>
    reviewEligibility(
      { kind: "community", person, reviewed: false, member: { open, since } },
      settings,
      now,
    );
  // 30 days by default: to the millisecond.
  assert.deepEqual(member(ago(30)), {
    ok: true,
    verified: { by: "membership", days: 30 },
  });
  assert.deepEqual(member(ago(30, -1)), { ok: false, why: "member-too-new" });
  assert.deepEqual(member(ago(29)), { ok: false, why: "member-too-new" });
  assert.deepEqual(member(ago(400)), {
    ok: true,
    verified: { by: "membership", days: 400 },
  });
  // Never there, or not let in (banned, or no space opens for them).
  assert.deepEqual(member(null), { ok: false, why: "member-too-new" });
  assert.deepEqual(member(ago(400), false), { ok: false, why: "not-member" });
  assert.deepEqual(
    reviewEligibility(
      { kind: "community", person, reviewed: false },
      settings,
      now,
    ),
    { ok: false, why: "not-member" },
  );
  // The owner's own number.
  assert.equal(memberLongEnough(ago(7), { memberDays: 7 }, now), true);
  assert.equal(memberLongEnough(ago(7, -1), { memberDays: 7 }, now), false);
  assert.equal(memberLongEnough(null, { memberDays: 1 }, now), false);
});

test("an order's ask is due exactly N days after it was paid", () => {
  const due = (paidAt: Date, askAfterDays = 7) =>
    reviewAskDue(paidAt, { askAfterDays }, now);
  assert.equal(due(ago(7)), true);
  assert.equal(due(ago(7, -1)), false);
  assert.equal(due(ago(6)), false);
  assert.equal(due(ago(90)), true);
  assert.equal(due(now, 0), true);
  // The settings an admin can save.
  assert.equal(reviewSettingsInputSchema.safeParse({}).success, true);
  assert.equal(
    reviewSettingsInputSchema.safeParse({ askAfterDays: 0, memberDays: 1 })
      .success,
    true,
  );
  for (const bad of [
    { askAfterDays: -1 },
    { askAfterDays: 366 },
    { memberDays: 0 },
    { memberDays: 1.5 },
    { askByEmail: 1 },
    { extra: true },
  ])
    assert.equal(reviewSettingsInputSchema.safeParse(bad).success, false);
});

test("the average counts only reviews that are verified and not hidden", () => {
  const review = (rating: number, hidden = false, verified = true) => ({
    rating,
    hidden,
    verified,
  });
  assert.deepEqual(reviewSummaryOf([]), {
    count: 0,
    average: null,
    stars: [0, 0, 0, 0, 0],
  });
  assert.deepEqual(reviewSummaryOf([review(5), review(4), review(4)]), {
    count: 3,
    average: 4.3,
    stars: [0, 0, 0, 2, 1],
  });
  // A hidden one-star and a refunded five-star change nothing.
  assert.deepEqual(
    reviewSummaryOf([
      review(5),
      review(4),
      review(4),
      review(1, true),
      review(5, false, false),
    ]),
    { count: 3, average: 4.3, stars: [0, 0, 0, 2, 1] },
  );
  // Only hidden or unverified ones: no rating at all, not a zero.
  assert.equal(reviewSummaryOf([review(1, true)]).average, null);
  assert.equal(reviewSummaryOf([review(5, false, false)]).count, 0);
  // A rating that isn't 1 to 5 never counts.
  assert.equal(reviewSummaryOf([review(0), review(6), review(2.5)]).count, 0);
  // Rounded to one decimal.
  assert.equal(reviewSummaryOfCounts({ 5: 2, 4: 1 }).average, 4.7);
  assert.equal(reviewSummaryOfCounts({ 1: 1, 2: 1 }).average, 1.5);
  assert.equal(reviewSummaryOfCounts({ 3: -4 }).count, 0);
});

test("pages name a reviewer by first name and initial, and say why they're verified", () => {
  assert.equal(reviewerName("Sam Rivera"), "Sam R.");
  assert.equal(reviewerName("  Ana María  de la Cruz "), "Ana C.");
  assert.equal(reviewerName("Cher"), "Cher");
  assert.equal(reviewerName("sam.rivera@example.com"), "S.");
  assert.equal(reviewerName(""), "A member");
  // A name is text like any other: the page and the head escape it.
  assert.equal(reviewerName("Sam <b>R</b>"), "Sam B.");
  assert.equal(verifiedReason({ by: "purchase" }), "Bought this");
  assert.equal(verifiedReason({ by: "completion" }), "Finished the course");
  assert.equal(
    verifiedReason({ by: "membership", days: 95 }),
    "Member for 3 months",
  );
  assert.equal(memberFor(1), "1 day");
  assert.equal(memberFor(29), "29 days");
  assert.equal(memberFor(30), "1 month");
  assert.equal(memberFor(364), "12 months");
  assert.equal(memberFor(365), "1 year");
  assert.equal(memberFor(800), "2 years");
});

test("a review is a whole rating and a few plain words", () => {
  const parse = (input: unknown) => reviewInputSchema.safeParse(input);
  assert.deepEqual(parse({ rating: 4, body: "  Good value.  " }).data, {
    rating: 4,
    body: "Good value.",
  });
  for (const bad of [
    { rating: 0, body: "Fine words" },
    { rating: 6, body: "Fine words" },
    { rating: 3.5, body: "Fine words" },
    { rating: "5", body: "Fine words" },
    { rating: 5, body: "" },
    { rating: 5, body: " a " },
    { rating: 5, body: "x".repeat(2001) },
    { rating: 5, body: "Fine words", hidden: false },
    { rating: 5, body: "Fine words", verifiedBy: "purchase" },
  ])
    assert.equal(parse(bad).success, false, JSON.stringify(bad).slice(0, 60));
  assert.equal(
    tidyReviewBody("One\r\n\r\n\r\n\r\nTwo\u0000\u0007 \n"),
    "One\n\nTwo",
  );
  // Markup is kept as the text it is; nothing reads it as markup.
  assert.equal(
    parse({ rating: 5, body: "<b>bold</b> [x](javascript:1)" }).data?.body,
    "<b>bold</b> [x](javascript:1)",
  );
});

const hostile =
  '</script><script>alert("x")</script><img src=x onerror=alert(1)> & "quoted"';
const review = (over: Partial<PublicReview> = {}): PublicReview => ({
  id: "r1",
  rating: 5,
  body: "Does what it says.",
  author: "Sam R.",
  verified: { by: "purchase", days: null, reason: "Bought this" },
  createdAt: "2026-12-01T10:00:00.000Z",
  ...over,
});
const reviewed: PageReviews = {
  summary: { count: 2, average: 4.5, stars: [0, 0, 0, 1, 1] },
  reviews: [
    review(),
    review({ id: "r2", rating: 4, body: hostile, author: hostile }),
  ],
};
const tee = {
  id: "p1",
  slug: "linen-tee",
  title: "Linen tee",
  description: "Soft linen.",
  media: [],
  price: 2500,
  variants: [],
  categories: [],
  seoDescription: "",
} as unknown as PublicProduct;
const basics = {
  id: "c1",
  slug: "pricing-basics",
  title: "Pricing basics",
  summary: "Price with confidence.",
  seoDescription: "",
  access: { free: true, email: false },
  totals: { minutes: 30 },
  teachers: [],
  modules: [],
  cover: null,
  outcomes: [],
} as unknown as PublicCourse;

test("structured data writes no rating for zero reviews", () => {
  assert.deepEqual(reviewStructuredData(undefined), {});
  assert.deepEqual(reviewStructuredData(null), {});
  assert.deepEqual(
    reviewStructuredData({
      summary: { count: 0, average: null, stars: [0, 0, 0, 0, 0] },
      reviews: [],
    }),
    {},
  );
  const product = productStructuredData({
    origin: "https://shop.example",
    product: tee,
    currency: "GBP",
  });
  assert.equal("aggregateRating" in product, false);
  assert.equal("review" in product, false);
  const [bare] = storeStructuredData({
    origin: "https://shop.example",
    store: {
      kind: "product",
      currency: "GBP",
      pricesIncludeTax: true,
      product: tee,
    },
  });
  assert.equal("aggregateRating" in (bare ?? {}), false);
  const [course] = courseSiteStructuredData({
    origin: "https://shop.example",
    siteName: "Shop",
    site: { kind: "course", course: basics },
  });
  assert.equal("aggregateRating" in (course ?? {}), false);
  // Hidden or refunded reviews leave a summary of none: still no rating.
  const [none] = storeStructuredData({
    origin: "https://shop.example",
    store: {
      kind: "product",
      currency: "GBP",
      pricesIncludeTax: true,
      product: tee,
      reviews: {
        summary: reviewSummaryOf([
          { rating: 5, hidden: true, verified: true },
          { rating: 5, hidden: false, verified: false },
        ]),
        reviews: [],
      },
    },
  });
  assert.equal("aggregateRating" in (none ?? {}), false);
});

test("structured data carries the real count and average, and escapes a review's words", () => {
  const [product] = storeStructuredData({
    origin: "https://shop.example",
    store: {
      kind: "product",
      currency: "GBP",
      pricesIncludeTax: true,
      product: tee,
      reviews: reviewed,
    },
  }) as Record<string, unknown>[];
  assert.deepEqual(product?.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: "4.5",
    reviewCount: 2,
    bestRating: 5,
    worstRating: 1,
  });
  const listed = product?.review as Record<string, unknown>[];
  assert.equal(listed.length, 2);
  assert.deepEqual(listed[0], {
    "@type": "Review",
    author: { "@type": "Person", name: "Sam R." },
    datePublished: "2026-12-01",
    reviewBody: "Does what it says.",
    reviewRating: {
      "@type": "Rating",
      ratingValue: 5,
      bestRating: 5,
      worstRating: 1,
    },
  });
  const [course] = courseSiteStructuredData({
    origin: "https://shop.example",
    siteName: "Shop",
    site: { kind: "course", course: basics, reviews: reviewed },
  }) as Record<string, unknown>[];
  const courseRating = course?.aggregateRating as
    | Record<string, unknown>
    | undefined;
  assert.equal(courseRating?.reviewCount, 2);
  // At most five reviews go in, whatever the page carries.
  const many = reviewStructuredData({
    summary: { count: 9, average: 5, stars: [0, 0, 0, 0, 9] },
    reviews: Array.from({ length: 9 }, (_, n) => review({ id: `r${n}` })),
  });
  assert.equal((many.review as unknown[]).length, 5);

  // In the page's head, hostile words can't close the script or open one.
  const html = headHtml(
    headFor({
      origin: "https://shop.example",
      path: "/products/linen-tee",
      title: "Linen tee",
      description: "Soft linen.",
      structuredData: [product ?? {}],
    }),
  );
  const scripts = html.match(/<script type="application\/ld\+json"[^>]*>/g);
  assert.equal(scripts?.length, 1);
  assert.equal(
    html.split("</script>").length - 1,
    1,
    "one script, closed once",
  );
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!html.includes("<img"));
  const json = html.slice(
    html.indexOf(">", html.indexOf("application/ld+json")) + 1,
    html.lastIndexOf("</script>"),
  );
  assert.ok(!json.includes("<"), "no tag can start inside the data");
  // And it still reads back as what was written.
  const read = JSON.parse(json) as { review: { reviewBody: string }[] };
  assert.equal(read.review[1]?.reviewBody, hostile);
});

test("a Reviews block names what it shows, and an email link whose it is", () => {
  assert.equal(reviewsBlockTarget("current"), null);
  assert.deepEqual(reviewsBlockTarget("community"), {
    kind: "community",
    id: "community",
  });
  assert.deepEqual(reviewsBlockTarget("product:p1"), {
    kind: "product",
    id: "p1",
  });
  assert.deepEqual(reviewsBlockTarget("course:c:1"), {
    kind: "course",
    id: "c:1",
  });
  for (const bad of ["", "product:", "user:u1", ":x", 7, null, undefined])
    assert.equal(reviewsBlockTarget(bad), null);
  assert.equal(reviewsBlockOf({ kind: "course", id: "c1" }), "course:c1");
  assert.equal(reviewsBlockOf({ kind: "community", id: "x" }), "community");
  assert.equal(reviewsBlockLimit("12"), 12);
  assert.equal(reviewsBlockLimit(0), 1);
  assert.equal(reviewsBlockLimit(900), 50);
  assert.equal(reviewsBlockLimit("many"), 6);
  assert.deepEqual(
    reviewsBlocksIn({
      ROOT: { type: { resolvedName: "Root" }, props: {} },
      a: { type: { resolvedName: "Reviews" }, props: { of: "community" } },
      b: { type: { resolvedName: "Heading" }, props: { of: "x" } },
    }),
    [{ of: "community" }],
  );
  assert.deepEqual(reviewsBlocksIn(null), []);
  // Whether a page shows a thing's reviews, for its structured data: a
  // block of `current` (or one with no `of`, or one naming nothing, as the
  // block reads it) on its own page, or one naming it, in any part.
  const block = (props: Record<string, unknown>) => ({
    ROOT: { type: { resolvedName: "Root" }, props: {} },
    a: { type: { resolvedName: "Reviews" }, props },
  });
  const product = { kind: "product", id: "p1" } as const;
  assert.equal(reviewsBlockShows([block({ of: "current" })], product), true);
  assert.equal(reviewsBlockShows([block({})], product), true);
  assert.equal(reviewsBlockShows([block({ of: "nonsense" })], product), true);
  assert.equal(reviewsBlockShows([block({ of: "product:p1" })], product), true);
  assert.equal(
    reviewsBlockShows([null, undefined, block({ of: "current" })], product),
    true,
    "in the footer",
  );
  assert.equal(
    reviewsBlockShows([block({ of: "product:p2" })], product),
    false,
  );
  assert.equal(reviewsBlockShows([block({ of: "course:p1" })], product), false);
  assert.equal(reviewsBlockShows([block({ of: "community" })], product), false);
  assert.equal(
    reviewsBlockShows(
      [{ a: { type: { resolvedName: "MembersReviews" }, props: {} } }],
      product,
    ),
    false,
  );
  assert.equal(reviewsBlockShows([], product), false);
  // A product's Reviews (PRD 156) that picked a product gives its id, so a
  // course sold in the store is read as its course; one that picked the
  // page's own product shows the page's, even when that's a course.
  const pieceOf = (props: Record<string, unknown>) => ({
    a: { type: { resolvedName: "ProductReviews" }, props },
  });
  assert.deepEqual(reviewsBlocksIn(pieceOf({ product: "p9", limit: 3 })), [
    { of: "product:p9", product: "p9", limit: 3 },
  ]);
  assert.deepEqual(reviewsBlocksIn(pieceOf({})), [{ of: "current" }]);
  assert.deepEqual(
    reviewsBlocksIn(block({ of: "current", product: "p9" })),
    [{ of: "current" }],
    "a Reviews block never names a product by `product`",
  );
  const course = { kind: "course", id: "c1" } as const;
  assert.equal(reviewsBlockShows([pieceOf({ product: "p1" })], course), false);
  assert.equal(
    reviewsBlockShows([pieceOf({ product: "p1" })], course, "p1"),
    true,
  );

  const secret = "test-secret-with-at-least-thirty-two-characters";
  const token = reviewRequestsToken(secret, "user_1");
  assert.equal(readReviewRequestsToken(secret, token), "user_1");
  assert.equal(readReviewRequestsToken("another-secret", token), null);
  assert.equal(readReviewRequestsToken(secret, "user_1"), null);
  assert.equal(readReviewRequestsToken(secret, "user_1."), null);
  assert.equal(
    readReviewRequestsToken(secret, `user_2.${token.split(".")[1]}`),
    null,
  );
  assert.equal(
    reviewWritePath({ kind: "product", id: "p 1" }),
    "/account/reviews?of=product%3Ap%201",
  );
  assert.equal(reviewWritePath(), "/account/reviews");
});
