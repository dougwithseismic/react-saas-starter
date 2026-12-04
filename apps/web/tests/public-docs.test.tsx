// @vitest-environment node
import {
  type DocPage,
  type DocSummary,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

// Public docs (PRD 40) on the server: /docs and a doc arrive as HTML in the
// first response, with no sign-in.
const part = (slug: string) => {
  const found = siteTemplate.find((item) => item.slug === slug);
  if (!found) throw new Error(`No template page ${slug}`);
  return {
    slug,
    title: found.title,
    description: found.description,
    content: templateContent(found),
    publishedAt: "2026-11-29T10:00:00.000Z",
  };
};
const summary = (slug: string, title: string, section: string): DocSummary => ({
  slug,
  title,
  summary: `About ${title.toLowerCase()}.`,
  section,
  order: 1,
  updatedAt: "2026-11-29T00:00:00.000Z",
});
const intro = summary("introduction", "What's in the starter", "Get started");
const billing = summary("billing", "Plans and billing", "Billing");
const sections = [
  { name: "Get started", docs: [intro] },
  { name: "Billing", docs: [billing] },
];
const billingPage: DocPage = {
  doc: {
    ...billing,
    source: "docs/public/20-billing.md",
    markdown:
      "Plans live in code.\n\n## Set the prices\n\nIn Stripe.\n\n## Test mode\n\n<script>alert(1)</script>Use a test card.",
    headings: [],
  },
  sections,
  previous: intro,
  next: null,
};

function api(path: string) {
  const url = new URL(path, "https://example.com");
  if (url.pathname === "/api/pages")
    return Response.json({
      page: part("home"),
      header: part("site-header"),
      footer: part("site-footer"),
      experiments: [],
    });
  if (url.pathname === "/api/docs")
    return Response.json({ sections, updatedAt: "2026-11-28T16:30:00.000Z" });
  if (url.pathname === "/api/docs/search")
    return Response.json({
      results: [
        {
          slug: "billing",
          title: "Plans and billing",
          section: "Billing",
          heading: { depth: 2, text: "Test mode", id: "test-mode" },
          excerpt: "Use a test card.",
          matches: 1,
        },
      ],
    });
  if (url.pathname === "/api/docs/changes")
    return Response.json({
      updatedAt: "2026-11-28T16:30:00.000Z",
      changes: [
        {
          slug: "billing",
          title: "Plans and billing",
          section: "Billing",
          date: "2026-11-28T16:30:00.000Z",
          line: "Plans include usage",
          added: false,
        },
        {
          slug: "introduction",
          title: "What's in the starter",
          section: "Get started",
          date: "2026-11-01T09:00:00.000Z",
          line: "New page",
          added: true,
        },
      ],
    });
  if (url.pathname === "/api/docs/billing") return Response.json(billingPage);
  if (url.pathname.startsWith("/api/auth")) return Response.json(null);
  return Response.json({ error: { message: "Not found" } }, { status: 404 });
}
const serve = (url: string) =>
  render({ url, origin: "https://example.com", fetch: async (p) => api(p) });

describe("public docs server render", () => {
  it("lists every doc by section on /docs", async () => {
    const result = await serve("/docs");
    expect(result.status).toBe(200);
    expect(result.html).toMatch(/<h1[^>]*>How the starter works<\/h1>/);
    expect(result.html).toContain('id="section-get-started"');
    expect(result.html).toContain('href="/docs/billing"');
    expect(result.html).toContain('href="/docs/api"');
    // When the docs last changed, and where to follow what changed (PRD 117).
    expect(result.html).toContain('dateTime="2026-11-28T16:30:00.000Z"');
    expect(result.html).toContain('href="/docs/changes"');
    expect(result.html).toContain('href="/docs/changes/rss.xml"');
  });

  it("shows a shared search's results with the matching line", async () => {
    const result = await serve("/docs?q=test%20card");
    expect(result.status).toBe(200);
    expect(result.html).toContain('href="/docs/billing#test-mode"');
    expect(result.html).toContain("<mark>test</mark>");
    expect(JSON.stringify(result.head)).toContain("noindex");
  });

  it("serves a doc with its sidebar, contents and the doc before it", async () => {
    const result = await serve("/docs/billing");
    expect(result.status).toBe(200);
    expect(result.html).toMatch(/<h1[^>]*>Plans and billing<\/h1>/);
    expect(result.html).toContain('<h2 id="test-mode">Test mode</h2>');
    expect(result.html).toContain('aria-label="All docs"');
    expect(result.html).toContain('aria-current="page"');
    expect(result.html).toContain('href="#set-the-prices"');
    expect(result.html).toContain("What&#x27;s in the starter");
    expect(JSON.stringify(result.head)).toContain("TechArticle");
    expect(result.html).not.toContain("<script>alert(1)</script>");
  });

  it("lists what changed in the docs by day, with the feed", async () => {
    const result = await serve("/docs/changes");
    expect(result.status).toBe(200);
    expect(result.html).toMatch(/<h1[^>]*>What changed in the docs<\/h1>/);
    expect(result.html).toContain("Plans include usage");
    expect(result.html).toContain('href="/docs/billing"');
    expect(result.html).toContain("New page");
    expect(result.html).toContain('href="/docs/changes/rss.xml"');
    expect(JSON.stringify(result.head)).toContain("application/rss+xml");
  });

  it("answers 404 for a doc that isn't there", async () => {
    const result = await serve("/docs/missing");
    expect(result.status).toBe(404);
    expect(result.html).toContain("That doc isn");
  });
});
