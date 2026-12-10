// @vitest-environment node
/*
 * Store pages in the server render (PRD 93, part A). A product's address
 * renders the store's Product page, as the editor laid it out, with the
 * product the pages API sends beside it: its title as the heading, price,
 * option pickers as radio groups, the head's Product and BreadcrumbList
 * structured data, and Add to cart and Buy now only while checkout is on
 * (part B) or shows its preview (PRD 104, part B), labelled. An address the
 * pages API doesn't know, a draft's for a visitor, answers 404.
 */
import {
  checkoutPreviewLabel,
  notFoundSlug,
  type PublicProduct,
  type SiteStore,
  siteTemplate,
  storePageSlugs,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-12-01T10:00:00.000Z";

function stored(slug: string) {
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

const variant = (
  id: string,
  options: string[],
  extra: Partial<PublicProduct["variants"][number]> = {},
): PublicProduct["variants"][number] => ({
  id,
  options,
  sku: `TEE-${id}`,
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
  slug: "linen-tee",
  title: "Linen tee",
  description: "Soft **linen**, cut loose.",
  kind: "physical",
  status: "active",
  media: [
    { src: "/media/tee.webp", alt: "The tee" },
    { src: "/media/tee-back.webp", alt: "Its back" },
  ],
  price: 2500,
  compareAtPrice: 3000,
  options: [
    { name: "Size", values: ["S", "M", "L"] },
    { name: "Colour", values: ["Sand"] },
  ],
  variants: [
    variant("s", ["S", "Sand"], { left: 3 }),
    variant("m", ["M", "Sand"], { price: 2700, inStock: false, left: 0 }),
    variant("l", ["L", "Sand"], { available: false }),
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [{ id: "c1", slug: "tops", title: "Tops", parent: null }],
  updatedAt: now,
};

const store: SiteStore = {
  kind: "product",
  currency: "GBP",
  pricesIncludeTax: true,
  // No Stripe keys and no checkout preview, as the server says.
  checkout: false,
  checkoutPreview: false,
  product,
};

async function renderAt(url: string, known: Record<string, unknown>) {
  return render({
    url,
    origin: "https://example.com",
    fetch: async (address: string) => {
      const parsed = new URL(address, "http://ssr.local");
      if (parsed.pathname === "/api/pages") {
        const found = known[parsed.searchParams.get("path") ?? ""];
        if (found) return Response.json(found);
      }
      if (parsed.pathname === "/api/store/products")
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
}

const productPage = {
  page: stored(storePageSlugs.product),
  header: null,
  footer: null,
  experiments: [],
  personalised: false,
  path: "/products/linen-tee",
  store,
};

const structured = (head: Awaited<ReturnType<typeof render>>["head"]) =>
  head.meta.flatMap((entry) =>
    "script:ld+json" in entry
      ? [entry["script:ld+json"] as Record<string, unknown>]
      : [],
  );

describe("store pages in the server render", () => {
  // The first render loads the app's modules, which can take longer than
  // the default 5 s while other suites run.
  it("renders a product at its address with the editor's layout and its structured data", async () => {
    const { status, html, head } = await renderAt("/products/linen-tee", {
      "/products/linen-tee": productPage,
    });
    expect(status).toBe(200);
    expect(html).toMatch(/<h1[^>]*>Linen tee<\/h1>/);
    expect(html).toContain("£25.00");
    expect(html).toContain("£30.00");
    expect(html).toContain("Tax included.");
    // Its fields in the first HTML (PRD 156, part A1): the breadcrumb
    // through its category, on sale.
    expect(html).toMatch(
      /<nav[^>]*><span[^>]*><a href="\/">Home<\/a> \/ <a href="\/shop">Shop<\/a><\/span><span[^>]*>\/ <a href="\/shop\/tops">Tops<\/a><\/span><span[^>]*>\/ Linen tee<\/span><\/nav>/,
    );
    expect(html).toMatch(/>Sale<\/p>/);
    expect(html).not.toContain("{product.");
    // One radio group per option; a sold-out size says so, one that
    // isn't offered can't be picked.
    expect(html).toMatch(/<fieldset[^>]*class="st-picker"[^>]*><legend>Size/);
    expect(html).toMatch(/type="radio"[^>]*aria-label="M, sold out"/);
    expect(html).toMatch(
      /type="radio"[^>]*disabled=""[^>]*aria-label="L, not available"|aria-label="L, not available"[^>]*disabled=""/,
    );
    // Checkout is off (no Stripe keys) without its preview: nothing to buy,
    // so no quantity either.
    expect(html).not.toMatch(/Add to cart|Buy now/i);
    expect(html).not.toContain(">Quantity<");
    const title = head.meta.find((entry) => "title" in entry) as
      | { title: string }
      | undefined;
    expect(title?.title).toContain("Linen tee");
    const data = structured(head);
    const item = data.find((entry) => entry["@type"] === "Product");
    expect(item).toMatchObject({
      name: "Linen tee",
      url: "https://example.com/products/linen-tee",
      category: "Tops",
      offers: {
        "@type": "AggregateOffer",
        priceCurrency: "GBP",
        lowPrice: "25.00",
        highPrice: "27.00",
        offerCount: 2,
      },
    });
    const trail = data.find((entry) => entry["@type"] === "BreadcrumbList") as
      | { itemListElement: { name: string }[] }
      | undefined;
    expect(trail?.itemListElement.map((entry) => entry.name)).toEqual([
      "Home",
      "Shop",
      "Tops",
      "Linen tee",
    ]);
    expect(head.links.find((link) => link.rel === "canonical")?.href).toBe(
      "https://example.com/products/linen-tee",
    );
    expect(
      head.meta.some((entry) => "name" in entry && entry.name === "robots"),
    ).toBe(false);
  }, 30_000);

  it("keeps the quantity and holds the buttons back when how buying works isn't known", async () => {
    // An answer from before the server sent it: the browser asks checkout.
    const { checkout: _on, checkoutPreview: _shown, ...unknown } = store;
    const { html } = await renderAt("/products/linen-tee", {
      "/products/linen-tee": { ...productPage, store: unknown },
    });
    expect(html).toContain(">Quantity<");
    expect(html).not.toMatch(/Add to cart|Buy now/i);
  });

  it("draws Add to cart and Buy now on the server while checkout is on", async () => {
    const { status, html } = await renderAt("/products/linen-tee", {
      "/products/linen-tee": {
        ...productPage,
        store: { ...store, checkout: true },
      },
    });
    expect(status).toBe(200);
    expect(html).toMatch(/<button[^>]*>Add to cart<\/button>/);
    expect(html).toMatch(/<button[^>]*>Buy now<\/button>/);
  });

  it("draws the buttons and the preview's label while checkout shows its preview", async () => {
    const { status, html } = await renderAt("/products/linen-tee", {
      "/products/linen-tee": {
        ...productPage,
        store: { ...store, checkout: false, checkoutPreview: true },
      },
    });
    expect(status).toBe(200);
    expect(html).toMatch(/<button[^>]*>Add to cart<\/button>/);
    expect(html).toMatch(/<button[^>]*>Buy now<\/button>/);
    expect(html).toContain(">Quantity<");
    expect(html).toContain(
      `<span>${checkoutPreviewLabel.replace("'", "&#x27;")}</span>`,
    );
  });

  it("answers 404 where the pages API has no product (a draft, for a visitor)", async () => {
    const { status, head } = await renderAt("/products/draft-mug", {
      "/products/linen-tee": productPage,
      [`/${notFoundSlug}`]: {
        page: stored(notFoundSlug),
        header: null,
        footer: null,
      },
    });
    expect(status).toBe(404);
    expect(structured(head)).toEqual([]);
  });

  it("never lets search engines index a draft an admin previews", async () => {
    const { status, html, head } = await renderAt("/products/linen-tee", {
      "/products/linen-tee": {
        ...productPage,
        store: {
          ...store,
          preview: true,
          product: { ...product, status: "draft" },
        },
      },
    });
    expect(status).toBe(200);
    expect(html).toContain("This product is a draft.");
    expect(
      head.meta.find((entry) => "name" in entry && entry.name === "robots"),
    ).toMatchObject({ content: expect.stringContaining("noindex") });
  });

  it("renders a category's page with its products' grid", async () => {
    const { status, html } = await renderAt("/shop/tops", {
      "/shop/tops": {
        page: stored(storePageSlugs.category),
        header: null,
        footer: null,
        path: "/shop/tops",
        store: {
          kind: "category",
          currency: "GBP",
          pricesIncludeTax: true,
          category: {
            id: "c1",
            slug: "tops",
            title: "Tops",
            description: "Shirts and tees.",
            image: "",
            parentId: null,
            count: 0,
            seoTitle: "",
            seoDescription: "",
            sort: "manual",
            parent: null,
            children: [],
          },
        } satisfies SiteStore,
      },
    });
    expect(status).toBe(200);
    expect(html).toMatch(/<h1[^>]*>Tops<\/h1>/);
    expect(html).toContain("Shirts and tees.");
  });
});
