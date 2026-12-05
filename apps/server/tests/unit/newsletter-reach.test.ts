/*
 * Translated posts and recommendations (PRD 100, part C2), without a
 * database: a post in a language keeps a sealed paid part sealed, falls
 * back to the original field by field, and marks fields whose original
 * changed; a translation's fields are checked by key, length and link;
 * recommendations take https addresses only and show their host.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  localisedPostPath,
  outdatedPostKeys,
  type PublicPost,
  postTextFields,
  postTextLimit,
  postTranslationIssue,
  recommendationHost,
  recommendationHref,
  recommendationInputSchema,
  translatePost,
  translatePostCard,
} from "@repo/contracts";

const post: PublicPost = {
  id: "post_1",
  slug: "annual-plans",
  title: "Annual plans",
  subtitle: "What a third chose",
  cover: null,
  authors: [],
  topics: [],
  publishedAt: "2026-12-01T09:00:00.000Z",
  paid: true,
  readingMinutes: 3,
  body: "We put an annual plan on the page.",
  paidBody: null,
  sealed: { rule: { signedIn: true }, paywall: "" },
  updatedAt: "2026-12-01T09:00:00.000Z",
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

const french = {
  title: "Les forfaits annuels",
  body: "Nous avons ajouté un forfait annuel.",
  paidBody: "Chiffres réservés : 34 %.",
  subtitle: "   ",
};

test("a sealed post stays sealed in every language", () => {
  const sealed = translatePost(post, french, "fr");
  assert.equal(sealed.paidBody, null);
  assert.equal(sealed.title, "Les forfaits annuels");
  assert.equal(sealed.path, "/fr/newsletter/annual-plans");
  // A blank translation falls back to the original.
  assert.equal(sealed.subtitle, "What a third chose");
  // A reader who passed the lock reads the translated paid part.
  const opened = translatePost(
    { ...post, paidBody: "Members-only numbers: 34%.", sealed: null },
    french,
    "fr",
  );
  assert.equal(opened.paidBody, "Chiffres réservés : 34 %.");
  // An opened post without a translated paid part keeps the original's.
  assert.equal(
    translatePost(
      { ...post, paidBody: "Members-only numbers.", sealed: null },
      { title: "Titre" },
      "fr",
    ).paidBody,
    "Members-only numbers.",
  );
});

test("an archive card in a language has its translated title and address", () => {
  const card = translatePostCard(
    {
      slug: post.slug,
      title: post.title,
      subtitle: post.subtitle,
      cover: null,
      authors: [],
      topics: [],
      publishedAt: post.publishedAt,
      paid: true,
      readingMinutes: 3,
    },
    french,
    "fr",
  );
  assert.equal(card.title, "Les forfaits annuels");
  assert.equal(card.subtitle, "What a third chose");
  assert.equal(card.path, localisedPostPath("fr", post.slug));
  assert.equal(localisedPostPath(null, post.slug), "/newsletter/annual-plans");
});

test("fields whose original changed since translating are outdated", () => {
  const fields = postTextFields({
    title: "Annual plans",
    subtitle: "",
    body: "A new opening.",
    paidBody: "",
    seoTitle: "",
    seoDescription: "",
  });
  assert.deepEqual(
    fields.map((field) => field.key),
    ["title", "body"],
  );
  assert.deepEqual(
    outdatedPostKeys(
      { title: "Annual plans", body: "The old opening.", seoTitle: "x" },
      fields,
    ),
    ["body"],
  );
});

test("a translation's fields are checked by key, length and link", () => {
  assert.match(postTranslationIssue("cover", "x") ?? "", /isn't one/);
  assert.match(
    postTranslationIssue("title", "x".repeat(postTextLimit("title") + 1)) ?? "",
    /longer than/,
  );
  assert.ok(postTranslationIssue("body", "[Voir](javascript:alert(1))"));
  assert.equal(postTranslationIssue("body", "[Voir](/pricing)"), null);
  // Only the Markdown fields carry links.
  assert.equal(postTranslationIssue("title", "javascript:alert(1)"), null);
});

test("recommendations take an https address and show its host", () => {
  assert.equal(
    recommendationInputSchema.safeParse({
      name: "Plain",
      url: "http://plain.example.com",
    }).success,
    false,
  );
  assert.equal(
    recommendationInputSchema.safeParse({
      name: "Script",
      url: "javascript:alert(1)",
    }).success,
    false,
  );
  const parsed = recommendationInputSchema.parse({
    name: "  Margin Notes  ",
    url: "https://www.margin.example.com/subscribe",
  });
  assert.deepEqual(parsed, {
    name: "Margin Notes",
    url: "https://www.margin.example.com/subscribe",
    description: "",
    image: "",
  });
  assert.equal(recommendationHost(parsed.url), "margin.example.com");
  assert.equal(recommendationHost("not a url"), "");
  assert.equal(
    recommendationHref("a/b"),
    "/api/newsletter/recommendations/a%2Fb/go",
  );
});
