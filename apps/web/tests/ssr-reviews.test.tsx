// @vitest-environment node
/*
 * Verified reviews in the server render (PRD 129). A product's page, as the
 * template lays it out, carries its reviews in the HTML (each with its
 * reviewer's first name and why it's verified) and its rating in the
 * head's structured data. A review's words are text: markup in them is
 * escaped on the page and can't end the head's script. With no reviews
 * the block draws nothing and no rating is written.
 */
import {
  headHtml,
  type PageReviews,
  type PublicProduct,
  type PublicReview,
  type ReviewList,
  type SiteBlockName,
  type SiteStore,
  siteTemplate,
  starterPageContent,
  storePageSlugs,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-12-01T10:00:00.000Z";
const hostile =
  '</script><script>alert("x")</script><img src=x onerror=alert(1)> & "quoted"';

const review = (over: Partial<PublicReview> = {}): PublicReview => ({
  id: "r1",
  rating: 5,
  body: "Soft, and it kept its shape after a wash.",
  author: "Sam R.",
  verified: { by: "purchase", days: null, reason: "Bought this" },
  createdAt: "2026-11-28T09:00:00.000Z",
  ...over,
});
const two: PageReviews = {
  summary: { count: 2, average: 4.5, stars: [0, 0, 0, 1, 1] },
  reviews: [
    review(),
    review({ id: "r2", rating: 4, body: hostile, author: "Mo <b>X</b>" }),
  ],
};
const none: ReviewList = {
  target: { kind: "product", id: "p1", title: "Linen tee", path: null },
  summary: { count: 0, average: null, stars: [0, 0, 0, 0, 0] },
  reviews: [],
};

const product: PublicProduct = {
  id: "p1",
  slug: "linen-tee",
  title: "Linen tee",
  description: "Soft linen, cut loose.",
  kind: "physical",
  status: "active",
  media: [{ src: "/media/tee.webp", alt: "The tee" }],
  price: 2500,
  compareAtPrice: null,
  options: [],
  variants: [
    {
      id: "v1",
      options: [],
      sku: "TEE",
      price: null,
      compareAtPrice: null,
      image: null,
      available: true,
      inStock: true,
      left: null,
    },
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [],
  updatedAt: now,
};
const store: SiteStore = {
  kind: "product",
  currency: "GBP",
  pricesIncludeTax: true,
  checkout: false,
  checkoutPreview: false,
  product,
};

function templatePage(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
}

function pageWith(blocks: [string, SiteBlockName, Record<string, unknown>][]) {
  const content = starterPageContent("Reviews");
  for (const [id, name, props] of blocks) {
    content[id] = {
      type: { resolvedName: name },
      isCanvas: false,
      props,
      displayName: name,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "hero",
    };
    content.hero?.nodes.push(id);
  }
  return {
    slug: "reviews-page",
    title: "Reviews",
    description: "",
    content,
    publishedAt: now,
  };
}

async function serve(
  url: string,
  site: Record<string, unknown>,
  lists: Record<string, ReviewList | undefined>,
) {
  const asked: string[] = [];
  const result = await render({
    url,
    origin: "https://example.com",
    fetch: async (address: string) => {
      const { pathname, search } = new URL(address, "http://ssr.local");
      asked.push(`${pathname}${search}`);
      if (pathname === "/api/pages")
        return Response.json({
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          ...site,
        });
      const list = lists[pathname];
      if (list) return Response.json(list);
      if (pathname === "/api/store/products")
        return Response.json({
          currency: "GBP",
          items: [],
          total: 0,
          next: null,
          sort: "manual",
          facets: { options: [], price: null },
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  return { ...result, asked };
}

const structured = (head: Awaited<ReturnType<typeof render>>["head"]) =>
  head.meta.flatMap((entry) =>
    "script:ld+json" in entry
      ? [entry["script:ld+json"] as Record<string, unknown>]
      : [],
  );
const listPath = "/api/reviews/on/product/p1";

describe("verified reviews, server-rendered", () => {
  // The first render loads the app's modules, which can take longer than
  // the default 5 s while other suites run.
  it("a product's page shows its reviews and writes its rating, with a review's words as text", async () => {
    const { status, html, head, asked } = await serve(
      "/products/linen-tee",
      {
        page: templatePage(storePageSlugs.product),
        path: "/products/linen-tee",
        store: { ...store, reviews: two },
      },
      {
        [listPath]: {
          target: {
            kind: "product",
            id: "p1",
            title: "Linen tee",
            path: "/products/linen-tee",
          },
          ...two,
        },
      },
    );
    expect(status).toBe(200);
    // The template's block asks for this page's own product.
    expect(asked).toContain(`${listPath}?limit=6`);
    expect(html).toContain('id="reviews"');
    expect(html).toContain("Soft, and it kept its shape after a wash.");
    expect(html).toContain("Sam R.");
    expect(html).toContain("Bought this");
    expect(html).toContain("2 reviews");
    expect(html).toContain('aria-label="4.5 out of 5"');
    // Markup in a review or a name is escaped, never drawn.
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>X</b>");
    expect(html).toContain("&lt;script&gt;alert");
    expect(html).toContain("Mo &lt;b&gt;X&lt;/b&gt;");

    const item = structured(head).find((entry) => entry["@type"] === "Product");
    expect(item?.aggregateRating).toEqual({
      "@type": "AggregateRating",
      ratingValue: "4.5",
      reviewCount: 2,
      bestRating: 5,
      worstRating: 1,
    });
    expect(item?.review).toHaveLength(2);
    // As the server writes the head: the hostile words can't close the
    // script, and nothing in the data starts a tag.
    const written = headHtml({
      ...head,
      meta: head.meta.filter((entry) => "script:ld+json" in entry),
      links: [],
    });
    expect(written).not.toContain("<script>alert");
    expect(written).not.toContain("<img");
    expect(written.split("</script>").length - 1).toBe(
      written.split("<script ").length - 1,
    );
  }, 30_000);

  it("with no reviews, draws no empty section and writes no rating", async () => {
    const { status, html, head, asked } = await serve(
      "/products/linen-tee",
      {
        page: templatePage(storePageSlugs.product),
        path: "/products/linen-tee",
        store,
      },
      { [listPath]: none },
    );
    expect(status).toBe(200);
    expect(asked).toContain(`${listPath}?limit=6`);
    expect(html).toMatch(/<h1[^>]*>Linen tee<\/h1>/);
    expect(html).not.toContain('id="reviews"');
    expect(html).not.toContain("rv-section");
    expect(html).not.toContain("No reviews yet");
    const item = structured(head).find((entry) => entry["@type"] === "Product");
    expect(item).toBeDefined();
    expect(item).not.toHaveProperty("aggregateRating");
    expect(item).not.toHaveProperty("review");
    expect(JSON.stringify(structured(head))).not.toContain("aggregateRating");
  });

  it("the block shows a named thing's reviews on any page, and writes no rating there", async () => {
    const communityPath = "/api/reviews/on/community/community";
    const { html, head, asked } = await serve(
      "/reviews-page",
      {
        page: pageWith([
          [
            "club",
            "Reviews",
            {
              of: "community",
              heading: "What members say",
              limit: 3,
              layout: "grid",
              showSummary: false,
              allowWriting: false,
            },
          ],
        ]),
      },
      {
        [communityPath]: {
          target: {
            kind: "community",
            id: "community",
            title: "The community",
            path: "/community",
          },
          summary: { count: 1, average: 5, stars: [0, 0, 0, 0, 1] },
          reviews: [
            review({
              id: "r3",
              body: "Kind people, quick answers.",
              author: "Jo M.",
              verified: {
                by: "membership",
                days: 95,
                reason: "Member for 3 months",
              },
            }),
          ],
        },
      },
    );
    expect(asked).toContain(`${communityPath}?limit=3`);
    expect(html).toContain("What members say");
    expect(html).toContain("Kind people, quick answers.");
    expect(html).toContain("Member for 3 months");
    expect(html).toContain('data-layout="grid"');
    // No summary asked for, and the rating belongs to its own page's head.
    expect(html).not.toContain("rv-summary");
    expect(JSON.stringify(structured(head))).not.toContain("aggregateRating");
  });

  it("asks for nothing on a page without the block, or with nothing to show", async () => {
    const plain = await serve("/reviews-page", { page: pageWith([]) }, {});
    expect(plain.asked.some((path) => path.includes("/api/reviews"))).toBe(
      false,
    );
    // "This page's product or course" on a page that's neither.
    const lost = await serve(
      "/reviews-page",
      { page: pageWith([["lost", "Reviews", { of: "current" }]]) },
      {},
    );
    expect(lost.asked.some((path) => path.includes("/api/reviews"))).toBe(
      false,
    );
    expect(lost.html).not.toContain("rv-section");
  });
});
