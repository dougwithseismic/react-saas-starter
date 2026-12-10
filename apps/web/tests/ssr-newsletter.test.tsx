// @vitest-environment node
/*
 * The newsletter in the server render (PRD 100, part A). A post's address
 * renders the newsletter's Post page with the post the pages API sends: its
 * title as the heading, the byline's author links, the body, then the paid
 * part or, when the server sealed it, the break line and a paywall (the
 * server sends no sealed words, so none can show). The head describes the
 * post: its canonical address, an Article, the feed's link. A draft an
 * admin previews is marked and never indexed. The archive renders its
 * cards, and a topic in the address is fetched for the first response.
 */
import {
  type Archive,
  newsletterPageSlugs,
  type PublicPost,
  paywallBreakLine,
  type SiteNewsletter,
  siteTemplate,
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

const post: PublicPost = {
  id: "post_renewal",
  slug: "renewal-notes",
  title: "Notes from our first renewal season",
  subtitle: "What changed when annual customers came up for renewal.",
  cover: { src: "/media/renewal.webp", alt: "A desk calendar beside a mug" },
  authors: [
    { slug: "sam-ito", name: "Sam Ito", role: "Founder", photoUrl: "" },
  ],
  topics: [{ slug: "retention", name: "Retention" }],
  publishedAt: "2026-11-20T09:00:00.000Z",
  paid: true,
  readingMinutes: 5,
  body: "Renewal emails went out **thirty days** early this year.",
  paidBody: null,
  sealed: { rule: { paid: true }, paywall: "" },
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

const postPage = (newsletter: SiteNewsletter) => ({
  page: stored(newsletterPageSlugs.post),
  header: null,
  footer: null,
  path: `/newsletter/${post.slug}`,
  newsletter,
});

const archive: Archive = {
  posts: [
    {
      slug: post.slug,
      title: post.title,
      subtitle: post.subtitle,
      cover: post.cover,
      authors: post.authors,
      topics: post.topics,
      publishedAt: post.publishedAt,
      paid: true,
      readingMinutes: 5,
    },
  ],
  topics: [
    { slug: "retention", name: "Retention", count: 1 },
    { slug: "pricing", name: "Pricing", count: 1 },
  ],
  matching: 1,
};

const pricingArchive: Archive = {
  posts: [
    {
      slug: "price-rise",
      title: "How we raised prices without a fuss",
      subtitle: "",
      cover: null,
      authors: [],
      topics: [{ slug: "pricing", name: "Pricing" }],
      publishedAt: "2026-11-10T09:00:00.000Z",
      paid: false,
      readingMinutes: 3,
    },
  ],
  topics: archive.topics,
  matching: 1,
};

async function renderAt(url: string, known: Record<string, unknown>) {
  const asked: string[] = [];
  const fetched: string[] = [];
  const result = await render({
    url,
    origin: "https://example.com",
    fetch: async (address: string) => {
      const parsed = new URL(address, "http://ssr.local");
      fetched.push(parsed.pathname);
      if (parsed.pathname === "/api/pages") {
        const found = known[parsed.searchParams.get("path") ?? ""];
        if (found) return Response.json(found);
      }
      if (parsed.pathname === "/api/newsletter/archive") {
        asked.push(parsed.search);
        return Response.json(
          parsed.searchParams.get("topic") === "pricing"
            ? pricingArchive
            : archive,
        );
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  return { ...result, asked, fetched };
}

const structured = (head: Awaited<ReturnType<typeof render>>["head"]) =>
  head.meta.flatMap((entry) =>
    "script:ld+json" in entry
      ? [entry["script:ld+json"] as Record<string, unknown>]
      : [],
  );

describe("the newsletter in the server render", () => {
  it("renders a sealed post with its break and paywall, and describes it in the head", async () => {
    const { status, html, head } = await renderAt(`/newsletter/${post.slug}`, {
      [`/newsletter/${post.slug}`]: postPage({
        kind: "post",
        post,
        preview: false,
      }),
    });
    expect(status).toBe(200);
    expect(html).toMatch(/<h1[^>]*>Notes from our first renewal season<\/h1>/);
    expect(html).toContain("thirty days");
    expect(html).toMatch(/href="\/authors\/sam-ito"[^>]*>Sam Ito</);
    expect(html).toContain('alt="A desk calendar beside a mug"');
    expect(html).toContain(paywallBreakLine);
    expect(html).toContain("Upgrade to keep reading");
    expect(html).not.toContain('class="nl-body nl-paid"');
    expect(html).not.toContain("Preview: not published");
    expect(html).toContain("Get the next issue by email");

    expect(head.links.find((link) => link.rel === "canonical")?.href).toBe(
      `https://example.com/newsletter/${post.slug}`,
    );
    expect(
      head.links.find((link) => link.type === "application/rss+xml")?.href,
    ).toBe("https://example.com/newsletter/rss.xml");
    expect(
      head.meta.find(
        (entry) => "property" in entry && entry.property === "og:type",
      ),
    ).toMatchObject({ content: "article" });
    const article = structured(head).find(
      (entry) => entry["@type"] === "Article",
    );
    expect(article).toMatchObject({ headline: post.title });
    expect(
      head.meta.some((entry) => "name" in entry && entry.name === "robots"),
    ).toBe(false);
    // The first render loads the app's modules, which is slow on a busy machine.
  }, 30_000);

  it("fills the template's post page in from the post's fields, leaving out what it lacks (PRD 156, part B)", async () => {
    const full = await renderAt(`/newsletter/${post.slug}`, {
      [`/newsletter/${post.slug}`]: postPage({
        kind: "post",
        post,
        preview: false,
      }),
    });
    expect(full.html).toContain(post.subtitle);
    expect(full.html).toMatch(
      /href="\/newsletter\?topic=retention"[^>]*>Retention</,
    );
    expect(full.html).toContain('src="/media/renewal.webp"');
    expect(full.html).not.toMatch(/\{(post|author)\./);
    // The Comments block's comments are loaded for the first response,
    // and come after the signup, which comes after the post.
    expect(full.fetched).toContain(`/api/comments/on/post/${post.id}`);
    const at = (marker: string) => full.html.indexOf(marker);
    expect(at('class="nl-post"')).toBeGreaterThan(-1);
    expect(at("nl-signup-block")).toBeGreaterThan(at('class="nl-post"'));
    expect(at('aria-label="Comments"')).toBeGreaterThan(at("nl-signup-block"));
    const bare = await renderAt(`/newsletter/${post.slug}`, {
      [`/newsletter/${post.slug}`]: postPage({
        kind: "post",
        post: { ...post, subtitle: "", cover: null, topics: [], authors: [] },
        preview: false,
      }),
    });
    expect(bare.html).toMatch(
      /<h1[^>]*>Notes from our first renewal season<\/h1>/,
    );
    expect(bare.html).not.toContain(post.subtitle);
    expect(bare.html).not.toContain("renewal.webp");
    expect(bare.html).not.toContain('aria-label="Topics"');
    // The byline keeps the date without an author.
    expect(bare.html).toContain("nl-byline");
    expect(bare.html).not.toContain("nl-byline-names");
    expect(bare.html).not.toContain("data-field-hidden");
    expect(bare.html).not.toMatch(/\{(post|author)\./);
    expect(bare.html).toContain("thirty days");
  });

  it("shows the paid part to a reader who passes the break, in .nl-paid", async () => {
    const { html } = await renderAt(`/newsletter/${post.slug}`, {
      [`/newsletter/${post.slug}`]: postPage({
        kind: "post",
        post: {
          ...post,
          paidBody: "The renewal **checklist** we now use.",
          sealed: null,
        },
        preview: false,
      }),
    });
    expect(html).toContain('class="nl-body nl-paid"');
    expect(html).toContain("checklist");
    expect(html).not.toContain("Upgrade to keep reading");
  });

  it("marks a draft an admin previews and keeps it out of search engines", async () => {
    const { html, head } = await renderAt(`/newsletter/${post.slug}`, {
      [`/newsletter/${post.slug}`]: postPage({
        kind: "post",
        post,
        preview: true,
      }),
    });
    expect(html).toContain("Preview: not published.");
    expect(
      head.meta.find((entry) => "name" in entry && entry.name === "robots"),
    ).toMatchObject({ content: expect.stringContaining("noindex") });
  });

  it("renders the archive's cards, and fetches a topic in the address", async () => {
    const archivePage = {
      page: stored(newsletterPageSlugs.archive),
      header: null,
      footer: null,
      path: "/newsletter",
      newsletter: { kind: "archive", archive } satisfies SiteNewsletter,
    };
    const plain = await renderAt("/newsletter", {
      "/newsletter": archivePage,
    });
    expect(plain.status).toBe(200);
    expect(plain.html).toMatch(/<h1[^>]*>The newsletter<\/h1>/);
    expect(plain.html).toMatch(
      /href="\/newsletter\/renewal-notes"[^>]*>Notes from our first renewal season</,
    );
    expect(plain.html).toContain(">Paid<");
    expect(plain.html).toContain('href="/newsletter/rss.xml"');
    // The first page came with the page.
    expect(plain.asked).toEqual([]);
    expect(
      structured(plain.head).find((entry) => entry["@type"] === "Blog"),
    ).toBeTruthy();

    const topic = await renderAt("/newsletter?topic=pricing", {
      "/newsletter": archivePage,
    });
    expect(topic.asked).toEqual(["?topic=pricing"]);
    expect(topic.html).toContain("How we raised prices without a fuss");
    expect(topic.html).not.toContain("Notes from our first renewal season</a>");
    expect(topic.html).toMatch(/aria-current="true"[^>]*>Pricing/);
    expect(
      topic.head.links.find((link) => link.rel === "canonical")?.href,
    ).toBe("https://example.com/newsletter");
  });

  it("renders the signup block on any page, with its consent line and a link to past issues", async () => {
    const { status, html } = await renderAt("/join", {
      "/join": {
        page: {
          slug: "join",
          title: "Join",
          description: "",
          content: templateContent({
            slug: "join",
            title: "Join",
            description: "",
            sections: [
              {
                block: "NewsletterSignup",
                name: "Signup",
                props: {
                  heading: "Get the Friday letter",
                  text: "One email a week.",
                  archiveLink: true,
                },
              },
            ],
          }),
          publishedAt: now,
        },
        header: null,
        footer: null,
        path: "/join",
      },
    });
    expect(status).toBe(200);
    expect(html).toContain("Get the Friday letter");
    expect(html).toContain("One email a week.");
    expect(html).toMatch(/<input[^>]*type="email"/);
    expect(html).toContain("Send me the newsletter by email.");
    expect(html).toMatch(/href="\/newsletter"[^>]*>Read past issues</);
  });
});
