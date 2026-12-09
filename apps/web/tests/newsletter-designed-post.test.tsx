// @vitest-environment node
/*
 * A newsletter post designed on the canvas (PRD 146, part C), in the server
 * render of /newsletter/<slug>: the design takes the body's place, drawn in
 * the site's styles. Its headings sit under the post's title (still the
 * page's only h1), a section on the accent is the site's yellow panel, a
 * button is the site's pill, columns are a row, a card shows what the
 * server looked up (one it couldn't is left out), and the social block the
 * brand's links. The Markdown copy of its words isn't drawn too. A written
 * post renders its body as before.
 */
import {
  type EmailTree,
  emailTreeBuilder,
  emailTreeRoot,
  newsletterPageSlugs,
  type PublicPost,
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

function design(): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot, { ground: "accent" });
  add("EmailHeading", band, { text: "Spring notes", level: "h1" });
  add("EmailText", band, {
    text: "Read the **notes** on [the plans](/pricing).",
  });
  add("EmailButton", band, { label: "See the plans", href: "/pricing" });
  const body = add("EmailSection", emailTreeRoot);
  const row = add("EmailColumns", body);
  add("EmailText", add("EmailColumn", row), { text: "Left words" });
  add("EmailText", add("EmailColumn", row), { text: "Right words" });
  add("EmailCard", body, { kind: "post", ref: "how-we-price" });
  add("EmailCard", body, { kind: "post", ref: "gone-post" });
  add("EmailSocial", body);
  footer({ text: "From the Fieldnotes team." });
  return tree;
}

const post: PublicPost = {
  id: "post_spring",
  slug: "spring-notes",
  title: "Our spring notes",
  subtitle: "What changed this spring.",
  cover: null,
  authors: [],
  topics: [],
  publishedAt: "2026-11-20T09:00:00.000Z",
  paid: false,
  readingMinutes: 2,
  // The design's words as Markdown, which search and the feed read.
  body: "# Spring notes\n\nMARKDOWN COPY of the design.",
  paidBody: null,
  sealed: null,
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
  design: design(),
  cards: {
    "post:how-we-price": {
      title: "How we price",
      detail: "Why the plans cost what they do.",
      image: null,
      path: "/newsletter/how-we-price",
      action: "Read the post",
    },
  },
  socials: [{ label: "LinkedIn", url: "https://www.linkedin.com/company/x" }],
};

async function renderPost(found: PublicPost) {
  const path = `/newsletter/${found.slug}`;
  return render({
    url: path,
    origin: "https://example.com",
    fetch: async (address: string) => {
      const parsed = new URL(address, "http://ssr.local");
      if (
        parsed.pathname === "/api/pages" &&
        parsed.searchParams.get("path") === path
      )
        return Response.json({
          page: stored(newsletterPageSlugs.post),
          header: null,
          footer: null,
          path,
          newsletter: { kind: "post", post: found, preview: false },
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
}

describe("a designed newsletter post's page", () => {
  it("draws the design in the site's styles in place of the body", async () => {
    const { status, html } = await renderPost(post);
    expect(status).toBe(200);
    // The title stays the only h1; the design's h1 is one level under.
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toMatch(/<h1[^>]*>Our spring notes<\/h1>/);
    expect(html).toMatch(
      /<h2 class="t-h2 nl-design-heading"[^>]*>Spring notes<\/h2>/,
    );
    expect(html).toMatch(/class="nl-design-section" data-ground="accent"/);
    expect(html).toContain("<strong>notes</strong>");
    expect(html).toMatch(/href="\/pricing"[^>]*>the plans</);
    // The button is the site's pill, dark on the accent.
    expect(html).toMatch(
      /<a[^>]*href="\/pricing"[^>]*class="site-btn"[^>]*data-variant="dark"|<a[^>]*class="site-btn"[^>]*data-variant="dark"[^>]*href="\/pricing"/,
    );
    expect(html).toContain("See the plans");
    expect(html).toMatch(/class="nl-design-columns" data-count="2"/);
    expect(html).toContain("Left words");
    expect(html).toContain("Right words");
    // The card the server looked up, linked; the one it couldn't is out.
    expect(html).toMatch(
      /href="\/newsletter\/how-we-price"[^>]*>How we price</,
    );
    expect(html).toContain("Why the plans cost what they do.");
    expect(html.match(/class="nl-design-card"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="Follow along"/);
    expect(html).toMatch(/href="https:\/\/www.linkedin.com\/company\/x"/);
    // Only the design: no Markdown copy, no email footer.
    expect(html).not.toContain("MARKDOWN COPY");
    expect(html).not.toContain('class="nl-body"');
    expect(html).not.toContain("From the Fieldnotes team.");
    // The first render loads the app's modules, which is slow on a busy machine.
  }, 30_000);

  it("renders a written post's body as before", async () => {
    const { html } = await renderPost({
      ...post,
      design: null,
      cards: undefined,
      socials: undefined,
      body: "Plain **written** words.",
    });
    expect(html).toContain('class="nl-body"');
    expect(html).toContain("<strong>written</strong>");
    expect(html).not.toContain("nl-design");
  });
});
