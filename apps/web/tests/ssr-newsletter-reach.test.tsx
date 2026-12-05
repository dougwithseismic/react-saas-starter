// @vitest-environment node
/*
 * Translated posts and recommendations in the server render (PRD 100, part
 * C2). A post at /fr/newsletter/<slug> renders in French with its
 * alternates, its topic links staying in French; the French archive links
 * each card to its own address and fetches a topic from the French
 * archive; the recommendations block lists the newsletters through this
 * site's counting link, and shows nothing when there are none.
 */
import {
  type Archive,
  newsletterPageSlugs,
  type PublicPost,
  type PublicRecommendation,
  type SiteNewsletter,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-12-04T10:00:00.000Z";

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

const post: PublicPost = {
  id: "post_annual",
  slug: "annual-plans",
  title: "Les forfaits annuels",
  subtitle: "Ce qu'un tiers des nouveaux clients a choisi",
  cover: null,
  authors: [],
  topics: [{ slug: "pricing", name: "Pricing" }],
  publishedAt: "2026-11-20T09:00:00.000Z",
  paid: false,
  readingMinutes: 3,
  body: "Nous avons ajouté un **forfait annuel**.",
  paidBody: null,
  sealed: null,
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

const frenchArchive: Archive = {
  posts: [
    {
      slug: post.slug,
      title: post.title,
      subtitle: post.subtitle,
      cover: null,
      authors: [],
      topics: post.topics,
      publishedAt: post.publishedAt,
      paid: false,
      readingMinutes: 3,
      path: `/fr/newsletter/${post.slug}`,
    },
    {
      slug: "price-rise",
      title: "How we raised prices without a fuss",
      subtitle: "",
      cover: null,
      authors: [],
      topics: [],
      publishedAt: "2026-11-10T09:00:00.000Z",
      paid: false,
      readingMinutes: 3,
    },
  ],
  topics: [{ slug: "pricing", name: "Pricing", count: 1 }],
  matching: 2,
};

const recommendation: PublicRecommendation = {
  id: "rec_1",
  name: "Margin Notes Weekly",
  description: "One pricing teardown every Friday.",
  image: "",
  host: "margin.example.com",
  href: "/api/newsletter/recommendations/rec_1/go",
};

async function renderAt(
  url: string,
  known: Record<string, unknown>,
  recommendations: PublicRecommendation[] = [],
) {
  const asked: string[] = [];
  const result = await render({
    url,
    origin: "https://example.com",
    fetch: async (address: string) => {
      const parsed = new URL(address, "http://ssr.local");
      if (parsed.pathname === "/api/pages") {
        const found = known[parsed.searchParams.get("path") ?? ""];
        if (found) return Response.json(found);
      }
      if (parsed.pathname.startsWith("/api/newsletter/archive")) {
        asked.push(`${parsed.pathname}${parsed.search}`);
        return Response.json(frenchArchive);
      }
      if (parsed.pathname === "/api/newsletter/recommendations")
        return Response.json({ recommendations });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  return { ...result, asked };
}

const recommendationsPage = {
  page: {
    slug: "read",
    title: "Read",
    description: "",
    content: templateContent({
      slug: "read",
      title: "Read",
      description: "",
      sections: [
        {
          block: "NewsletterRecommendations",
          name: "Recommendations",
          props: {
            heading: "Newsletters we read",
            text: "Other newsletters we open every week.",
          },
        },
      ],
    }),
    publishedAt: now,
  },
  header: null,
  footer: null,
  path: "/read",
};

describe("translated posts and recommendations in the server render", () => {
  it("renders a post in French with its alternates, its topics staying in French", async () => {
    const { status, html, head } = await renderAt(
      `/fr/newsletter/${post.slug}`,
      {
        [`/fr/newsletter/${post.slug}`]: {
          page: stored(newsletterPageSlugs.post),
          header: null,
          footer: null,
          path: `/fr/newsletter/${post.slug}`,
          language: "fr",
          alternates: [
            {
              language: "en",
              path: `/newsletter/${post.slug}`,
              isDefault: true,
            },
            {
              language: "fr",
              path: `/fr/newsletter/${post.slug}`,
              isDefault: false,
            },
          ],
          newsletter: {
            kind: "post",
            post,
            preview: false,
          } satisfies SiteNewsletter,
        },
      },
    );
    expect(status).toBe(200);
    expect(html).toMatch(/<h1[^>]*>Les forfaits annuels<\/h1>/);
    expect(html).toContain("forfait annuel");
    expect(html).toContain('href="/fr/newsletter?topic=pricing"');
    expect(
      head.links.find(
        (link) => link.rel === "alternate" && link.hrefLang === "en",
      )?.href,
    ).toBe(`https://example.com/newsletter/${post.slug}`);
    expect(head.links.find((link) => link.rel === "canonical")?.href).toBe(
      `https://example.com/fr/newsletter/${post.slug}`,
    );
    // The first render loads the app's modules, which is slow on a busy machine.
  }, 30_000);

  it("links the French archive's cards to their own addresses, and fetches a topic from the French archive", async () => {
    const archivePage = {
      page: stored(newsletterPageSlugs.archive),
      header: null,
      footer: null,
      path: "/fr/newsletter",
      language: "fr",
      newsletter: {
        kind: "archive",
        archive: frenchArchive,
      } satisfies SiteNewsletter,
    };
    const plain = await renderAt("/fr/newsletter", {
      "/fr/newsletter": archivePage,
    });
    expect(plain.status).toBe(200);
    expect(plain.html).toMatch(
      /href="\/fr\/newsletter\/annual-plans"[^>]*>Les forfaits annuels</,
    );
    // Not translated: the original, at its own address.
    expect(plain.html).toMatch(
      /href="\/newsletter\/price-rise"[^>]*>How we raised prices without a fuss</,
    );
    expect(plain.asked).toEqual([]);

    const topic = await renderAt("/fr/newsletter?topic=pricing", {
      "/fr/newsletter": archivePage,
    });
    expect(topic.asked).toEqual(["/api/newsletter/archive/fr?topic=pricing"]);
  });

  it("lists recommendations through the counting link, and nothing when there are none", async () => {
    const listed = await renderAt("/read", { "/read": recommendationsPage }, [
      recommendation,
    ]);
    expect(listed.status).toBe(200);
    expect(listed.html).toContain("Newsletters we read");
    expect(listed.html).toMatch(
      /href="\/api\/newsletter\/recommendations\/rec_1\/go"[^>]*>Margin Notes Weekly/,
    );
    expect(listed.html).toContain("margin.example.com");
    expect(listed.html).toContain("One pricing teardown every Friday.");
    expect(listed.html).not.toContain(">Sample<");

    const empty = await renderAt("/read", { "/read": recommendationsPage });
    expect(empty.status).toBe(200);
    expect(empty.html).not.toContain("Newsletters we read");
  });
});
