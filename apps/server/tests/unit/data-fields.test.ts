import assert from "node:assert/strict";
import test from "node:test";
import {
  authorFields,
  authorFieldValue,
  boundField,
  categoryFields,
  categoryFieldValue,
  closestField,
  dataSources,
  emptyFieldsIn,
  eventFields,
  eventFieldValue,
  fieldTokensIn,
  hiddenNote,
  newsletterPageData,
  type PageProduct,
  type PublicCategory,
  type PublicEvent,
  type PublicPost,
  type PublicProduct,
  postFields,
  postFieldValue,
  productFields,
  productFieldValue,
  resolveFieldTokens,
  storePageData,
  usesProductReviewFields,
} from "@repo/contracts";

const event: PublicEvent = {
  id: "e1",
  slug: "founders-evening",
  title: "Founders' *evening*",
  summary: "Talks, then drinks.",
  cover: { src: "/site/talk.webp", alt: "A talk" },
  startsAt: "2026-12-17T18:00:00.000Z",
  endsAt: "2026-12-17T21:00:00.000Z",
  timeZone: "Europe/London",
  status: "upcoming",
  place: "in_person",
  where: "The Old Library",
  category: "Meetup",
  tags: ["founders", "london"],
  full: false,
  href: "/events/founders-evening",
  audience: "anyone",
  description: "Three **short** talks.\n\nBring a question.",
  doorsOpenAt: null,
  venue: {
    name: "The Old Library",
    address: "12 High Street, London",
    mapUrl: "",
    directions: "",
    accessibility: "Step-free entrance.",
  },
  online: null,
  hosts: [{ name: "Sam Rivera", line: "Host", photo: null }],
  agenda: [],
  faqs: [],
  refundPolicy: "",
  capacity: 60,
  going: 24,
  placesLeft: 36,
  registration: { open: true, reason: null },
  tickets: null,
  replay: null,
  repeats: null,
  calendar: {
    ics: "/api/events/founders-evening.ics",
    google: "https://calendar.google.com/x",
    outlook: "#",
  },
  updatedAt: "2026-12-10T00:00:00.000Z",
};
const data = { event };

test("every event field has a value, and the registry has no duplicate keys", () => {
  const keys = eventFields.map((field) => field.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(dataSources.event.fields, eventFields);
  for (const field of eventFields)
    assert.equal(
      typeof eventFieldValue(event, field.key),
      "string",
      `${field.key} has no value`,
    );
  assert.equal(eventFieldValue(event, "nope"), undefined);
});

test("event fields fill in, escaped where the words are Markdown", () => {
  assert.equal(
    resolveFieldTokens("Join {event.title} in {event.venue}", data),
    "Join Founders' *evening* in The Old Library",
  );
  // A formatted Text escapes the title so it doesn't turn italic.
  assert.equal(
    resolveFieldTokens("{event.title}", data, "inline"),
    "Founders' \\*evening\\*",
  );
  // In an Article, other values are words: no HTML, strike-through or
  // block at a line's start.
  assert.equal(
    resolveFieldTokens(
      "{event.title}",
      { event: { ...event, title: "<Code/> ~x~ | # one\n1. two\n- three" } },
      "markdown",
    ),
    "\\<Code/\\> \\~x\\~ \\| \\# one\n1\\. two\n\\- three",
  );
  // The description keeps its Markdown only in an Article.
  assert.equal(
    resolveFieldTokens("{event.description}", data, "markdown"),
    event.description,
  );
  assert.ok(
    !resolveFieldTokens("{event.description}", data, "plain").includes("**"),
  );
  assert.equal(resolveFieldTokens("{event.place}", data), "{event.place}");
  assert.equal(resolveFieldTokens("{event.title}", undefined), "{event.title}");
  assert.equal(resolveFieldTokens("{event.title}", {}), "{event.title}");
});

test("links and pictures are bound when the whole value is one field", () => {
  assert.equal(boundField("{event.register}")?.field?.kind, "link");
  assert.equal(boundField(" {event.cover} ")?.key, "cover");
  assert.equal(boundField("/events/{event.slug}"), undefined);
  assert.equal(boundField(undefined), undefined);
  assert.equal(boundField("{event.nope}")?.field, undefined);
  assert.equal(eventFieldValue(event, "register"), "#register");
  assert.equal(eventFieldValue(event, "cover"), "/site/talk.webp");
  assert.equal(eventFieldValue(event, "hostPhoto"), "");
});

test("a layer that uses an empty field says why it's hidden", () => {
  const empty = emptyFieldsIn("Doors {event.doors} · {event.title}", data);
  assert.deepEqual(
    empty.map((field) => field.key),
    ["doors"],
  );
  assert.match(hiddenNote(empty), /^Hidden on the site: this event has no /);
  assert.deepEqual(emptyFieldsIn("{event.doors}", undefined), []);
  assert.deepEqual(
    fieldTokensIn("{event.title} and {event.nope}").map((use) => [
      use.key,
      !!use.field,
    ]),
    [
      ["title", true],
      ["nope", false],
    ],
  );
});

test("an unknown field suggests the one meant", () => {
  assert.equal(closestField("event", "name")?.key, "title");
  assert.equal(closestField("event", "location")?.key, "where");
  assert.equal(closestField("event", "titel")?.key, "title");
  assert.equal(closestField("event", "tit")?.key, "title");
  assert.equal(closestField("event", "image")?.key, "cover");
  assert.equal(closestField("event", "zzzzzz"), undefined);
  assert.equal(closestField("event", ""), undefined);
});

/* Products and categories (PRD 156, part A1) ------------------------------ */

const variant = (
  id: string,
  options: string[],
  extra: Partial<PublicProduct["variants"][number]> = {},
): PublicProduct["variants"][number] => ({
  id,
  options,
  sku: "",
  price: null,
  compareAtPrice: null,
  image: null,
  available: true,
  inStock: true,
  left: null,
  ...extra,
});

const product: PublicProduct = {
  id: "p1",
  slug: "canvas-tote",
  title: "Canvas *tote*",
  description: "Heavy **canvas**, lined.\n\nFits a laptop.",
  kind: "physical",
  status: "active",
  media: [
    { src: "/site/desk.webp", alt: "A tote on a desk" },
    { src: "/site/lounge.webp", alt: "" },
  ],
  price: 2000,
  compareAtPrice: null,
  options: [{ name: "Size", values: ["S", "L"] }],
  variants: [
    variant("v1", ["S"], { compareAtPrice: 2800 }),
    variant("v2", ["L"], { price: 2600, left: 3 }),
  ],
  tags: ["bags", "canvas"],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [{ id: "c1", slug: "bags", title: "Bags", parent: null }],
  instalments: { payments: 2, price: 1000 },
  updatedAt: "2026-12-10T00:00:00.000Z",
};

const page: PageProduct = {
  product,
  currency: "GBP",
  pricesIncludeTax: true,
  checkout: true,
  reviews: {
    summary: { count: 12, average: 4.583, stars: [0, 0, 1, 3, 8] },
    reviews: [],
  },
};

test("every product and category field has a value, with no duplicate keys", () => {
  for (const fields of [productFields, categoryFields]) {
    const keys = fields.map((field) => field.key);
    assert.equal(new Set(keys).size, keys.length);
  }
  assert.equal(dataSources.product.fields, productFields);
  assert.equal(dataSources.category.fields, categoryFields);
  for (const field of productFields)
    assert.equal(
      typeof productFieldValue(page, field.key),
      "string",
      field.key,
    );
  for (const field of categoryFields)
    assert.equal(
      typeof categoryFieldValue({ category: null }, field.key),
      "string",
      field.key,
    );
  assert.equal(productFieldValue(page, "nope"), undefined);
});

test("a product's fields read as its page shows them", () => {
  const data = { product: page };
  assert.equal(
    resolveFieldTokens(
      "{product.title}: {product.price}, was {product.compareAt}",
      data,
    ),
    "Canvas *tote*: From £20.00, was £28.00",
  );
  assert.equal(
    resolveFieldTokens("{product.title}", data, "inline"),
    "Canvas \\*tote\\*",
  );
  const value = (key: string) => productFieldValue(page, key);
  assert.equal(value("saving"), "Save £8.00");
  assert.equal(value("onSale"), "Sale");
  assert.equal(value("tax"), "Tax included.");
  assert.equal(
    value("instalments"),
    "or 2 monthly payments of £10.00 (£20.00 in all)",
  );
  // One option has no count: there are plenty.
  assert.equal(value("stock"), "In stock");
  assert.equal(value("soldOut"), "");
  assert.equal(value("rating"), "4.6 from 12 reviews");
  assert.equal(value("stars"), "4.6");
  assert.equal(value("reviewCount"), "12 reviews");
  assert.equal(value("summary"), "Heavy canvas, lined.");
  assert.equal(value("category"), "Bags");
  assert.equal(value("categoryUrl"), "/shop/bags");
  assert.equal(value("url"), "/products/canvas-tote");
  assert.equal(value("image"), "/site/desk.webp");
  assert.equal(value("imageAlt"), "A tote on a desk");
  assert.equal(value("image2"), "/site/lounge.webp");
  assert.equal(value("buy"), "#buy");
  assert.equal(value("addToCart"), "#add-to-cart");
  assert.equal(value("buyNow"), "#buy-now");
  assert.equal(boundField("{product.image2}")?.field?.kind, "image");
});

test("a product without a sale, stock or reviews leaves those fields empty", () => {
  const plain: PageProduct = {
    product: {
      ...product,
      seoDescription: "A tote for every day.",
      variants: [
        variant("v1", ["S"], { left: 2 }),
        variant("v2", ["L"], { left: 1 }),
      ],
      media: [],
      categories: [],
      instalments: null,
    },
    currency: "GBP",
    pricesIncludeTax: false,
    checkout: false,
  };
  const value = (key: string) => productFieldValue(plain, key);
  assert.equal(value("price"), "£20.00");
  assert.equal(value("compareAt"), "");
  assert.equal(value("onSale"), "");
  assert.equal(value("stock"), "3 left");
  assert.equal(value("tax"), "Tax is added at checkout.");
  assert.equal(value("summary"), "A tote for every day.");
  assert.equal(value("rating"), "");
  assert.equal(value("image"), "");
  // Checkout is off and there's no preview: nothing to buy through.
  assert.equal(value("buyNow"), "");
  const soldOut: PageProduct = {
    ...page,
    product: {
      ...product,
      variants: [variant("v1", ["S"], { inStock: false })],
    },
  };
  assert.equal(productFieldValue(soldOut, "stock"), "Sold out");
  assert.equal(productFieldValue(soldOut, "soldOut"), "Sold out");
  assert.equal(productFieldValue(soldOut, "addToCart"), "");
  // A download doesn't say it's in stock.
  const download: PageProduct = {
    ...page,
    product: { ...product, kind: "digital", variants: [variant("v1", [])] },
  };
  assert.equal(productFieldValue(download, "stock"), "");
  const empty = emptyFieldsIn("{product.compareAt} {product.title}", {
    product: plain,
  });
  assert.deepEqual(
    empty.map((field) => field.key),
    ["compareAt"],
  );
  assert.equal(
    hiddenNote(empty),
    "Hidden on the site: this product isn't on sale.",
  );
  assert.equal(
    hiddenNote(["has no reviews"], "product"),
    "Hidden on the site: this product has no reviews.",
  );
});

test("a category's fields, and /shop's", () => {
  const category: PublicCategory = {
    id: "c2",
    slug: "totes",
    title: "Totes",
    description: "Bags you *carry*.",
    image: "/site/desk.webp",
    parentId: "c1",
    count: 1,
    seoTitle: "",
    seoDescription: "",
    sort: "newest",
    parent: { slug: "bags", title: "Bags" },
    children: [],
  };
  const data = { category: { category } };
  assert.equal(
    resolveFieldTokens(
      "{category.title} ({category.count}) in {category.parent}",
      data,
    ),
    "Totes (1 product) in Bags",
  );
  assert.equal(categoryFieldValue({ category }, "url"), "/shop/totes");
  assert.equal(categoryFieldValue({ category }, "parentUrl"), "/shop/bags");
  assert.equal(
    resolveFieldTokens("{category.description}", data, "plain"),
    "Bags you carry.",
  );
  const shop = { category: { category: null } };
  assert.equal(resolveFieldTokens("{category.title}", shop), "Shop");
  assert.equal(categoryFieldValue({ category: null }, "url"), "/shop");
  assert.deepEqual(
    emptyFieldsIn("{category.description}", shop).map((field) => field.key),
    ["description"],
  );
  // A page with no category leaves its fields as typed.
  assert.equal(
    resolveFieldTokens("{category.title}", { product: page }),
    "{category.title}",
  );
});

test("a store page's data, and pages whose fields need reviews", () => {
  assert.deepEqual(storePageData(undefined), {});
  const store = { kind: "product" as const, pricesIncludeTax: true, ...page };
  assert.equal(storePageData(store).product, store);
  const shop = {
    kind: "category" as const,
    currency: "GBP",
    pricesIncludeTax: true,
    category: null,
  };
  assert.equal(storePageData(shop).category, shop);
  assert.ok(
    usesProductReviewFields({ a: { props: { text: "{product.rating}" } } }),
  );
  assert.ok(
    !usesProductReviewFields({ a: { props: { text: "{product.title}" } } }),
  );
});

test("an unknown product or category field suggests the one meant", () => {
  assert.equal(closestField("product", "name")?.key, "title");
  assert.equal(closestField("product", "photo")?.key, "image");
  assert.equal(closestField("product", "was")?.key, "compareAt");
  assert.equal(closestField("product", "cart")?.key, "addToCart");
  assert.equal(closestField("product", "prise")?.key, "price");
  assert.equal(closestField("category", "products")?.key, "count");
  // Tokens of every source are found, digits and all.
  assert.deepEqual(
    fieldTokensIn("{event.title} {product.image2} {category.url}").map(
      (use) => use.source,
    ),
    ["event", "product", "category"],
  );
});

// --- Posts and their authors (PRD 156, part B) ------------------------------

const post: PublicPost = {
  id: "p1",
  slug: "annual-plans",
  title: "What an *annual* plan taught us",
  subtitle: "Three pricing pages, one winner.",
  cover: { src: "/site/post-a.webp", alt: "Two people at a table" },
  authors: [
    {
      slug: "robin",
      name: "Robin Hale",
      role: "Founder",
      photoUrl: "/site/robin.webp",
      bio: "Writes about pricing.",
    },
    { slug: "maya", name: "Maya Osei", role: "", photoUrl: "" },
  ],
  topics: [
    { slug: "pricing", name: "Pricing" },
    { slug: "growth", name: "Growth" },
  ],
  publishedAt: "2026-11-24T09:00:00.000Z",
  paid: true,
  readingMinutes: 4,
  body: "A month ago we put an annual plan on the **pricing** page.",
  paidBody: "THE PAID PART: the sheet itself.",
  sealed: null,
  updatedAt: "2026-11-24T09:00:00.000Z",
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

test("every post and author field has a value, with no duplicate keys", () => {
  for (const fields of [postFields, authorFields]) {
    const keys = fields.map((field) => field.key);
    assert.equal(new Set(keys).size, keys.length);
  }
  assert.equal(dataSources.post.fields, postFields);
  assert.equal(dataSources.author.fields, authorFields);
  for (const field of postFields)
    assert.equal(typeof postFieldValue(post, field.key), "string", field.key);
  for (const field of authorFields)
    assert.equal(
      typeof authorFieldValue({ author: null }, field.key),
      "string",
      field.key,
    );
  assert.equal(postFieldValue(post, "nope"), undefined);
});

test("a post's fields read as its page shows them, its first author's too", () => {
  const data = newsletterPageData({ kind: "post", post, preview: false });
  const value = (key: string) => postFieldValue(post, key);
  assert.equal(value("date"), "24 Nov 2026");
  assert.equal(value("readingTime"), "4 min read");
  assert.equal(value("authors"), "Robin Hale and Maya Osei");
  assert.equal(value("topics"), "Pricing, Growth");
  assert.equal(value("topic"), "Pricing");
  assert.equal(value("topicUrl"), "/newsletter?topic=pricing");
  // In the post's language.
  assert.equal(
    postFieldValue(
      { ...post, path: "/fr/newsletter/annual-plans" },
      "topicUrl",
    ),
    "/fr/newsletter?topic=pricing",
  );
  assert.equal(value("url"), "/newsletter/annual-plans");
  assert.equal(value("paid"), "Paid");
  assert.equal(value("access"), "Paid");
  assert.equal(value("cover"), "/site/post-a.webp");
  assert.equal(
    resolveFieldTokens("{post.title} by {author.name}", data, "inline"),
    "What an \\*annual\\* plan taught us by Robin Hale",
  );
  assert.equal(
    resolveFieldTokens("{author.role}: {author.bio}", data, "plain"),
    "Founder: Writes about pricing.",
  );
  assert.equal(
    resolveFieldTokens("{author.url}", data, "plain"),
    "/authors/robin",
  );
  assert.equal(boundField("{post.cover}")?.field?.kind, "image");
  assert.equal(boundField("{author.photo}")?.field?.kind, "image");
  assert.deepEqual(newsletterPageData({ kind: "archive" } as never), {});
  assert.deepEqual(newsletterPageData(undefined), {});
});

test("no post field carries the paid part", () => {
  const data = newsletterPageData({ kind: "post", post, preview: false });
  for (const field of postFields)
    assert.doesNotMatch(
      postFieldValue(post, field.key) ?? "",
      /PAID PART/,
      field.key,
    );
  // The excerpt is the body's first words, as plain words.
  assert.equal(
    resolveFieldTokens("{post.excerpt}", data, "plain"),
    "A month ago we put an annual plan on the pricing page.",
  );
});

test("a post without a subtitle, cover, topics or authors leaves them out", () => {
  const bare: PublicPost = {
    ...post,
    subtitle: "",
    cover: null,
    topics: [],
    authors: [],
    paid: false,
    episodeSeconds: 2700,
  };
  const data = newsletterPageData({ kind: "post", post: bare, preview: false });
  assert.deepEqual(
    emptyFieldsIn(
      "{post.subtitle} {post.cover} {post.topic} {post.topicUrl} {author.name} {post.paid}",
      data,
    ).map((field) => field.key),
    ["subtitle", "cover", "topic", "topicUrl", "name", "paid"],
  );
  assert.equal(postFieldValue(bare, "access"), "Free");
  assert.equal(postFieldValue(bare, "readingTime"), "Episode, 45 min");
  assert.equal(
    hiddenNote(emptyFieldsIn("{author.name}", data)),
    "Hidden on the site: this author is missing (the post has no authors).",
  );
});

test("an unknown post or author field suggests the one meant", () => {
  assert.equal(closestField("post", "tags")?.key, "topics");
  assert.equal(closestField("post", "summary")?.key, "excerpt");
  assert.equal(closestField("author", "avatar")?.key, "photo");
  assert.deepEqual(
    fieldTokensIn("{post.title} {author.name}").map((use) => use.source),
    ["post", "author"],
  );
});
