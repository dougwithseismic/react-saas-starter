// @vitest-environment node
/*
 * Social proof and What's new (PRD 95, part B) in the server render: the
 * page asks for the counts and the changelog only when a block on it (or
 * in an in-place overlay) shows them, and the HTML holds what they say,
 * so the browser hydrates without asking again.
 */
import {
  latestChangeDefaults,
  type PageContent,
  type SiteBlockName,
  socialProofDefaults,
  starterPageContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const today = new Date().toISOString().slice(0, 10);

function pageWith(blocks: [string, SiteBlockName, Record<string, unknown>][]) {
  const content: PageContent = starterPageContent("Growth");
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
    slug: "growth",
    title: "Growth",
    description: "",
    content,
    publishedAt: "2026-12-01T10:00:00.000Z",
  };
}

async function serve(page: ReturnType<typeof pageWith>) {
  const asked: string[] = [];
  const result = await render({
    url: "/growth",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const { pathname } = new URL(url, "http://ssr.local");
      asked.push(pathname);
      if (pathname === "/api/pages")
        return Response.json({
          page,
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
        });
      if (pathname === "/api/site/proof")
        return Response.json({ signups: 4_500, customers: null });
      if (pathname === "/api/changelog")
        return Response.json({
          days: [
            {
              date: today,
              entries: [
                {
                  title: "Faster pages",
                  kind: "Improved",
                  points: ["Pages load in half the time."],
                  tryIt: null,
                },
              ],
            },
          ],
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  expect(result.status).toBe(200);
  return { ...result, asked };
}

describe("growth blocks, server-rendered", () => {
  it("hold their count and news in the HTML", async () => {
    const { html, asked } = await serve(
      pageWith([
        ["proof", "SocialProof", socialProofDefaults],
        ["news", "LatestChange", latestChangeDefaults],
      ]),
    );
    expect(asked).toContain("/api/site/proof");
    expect(asked).toContain("/api/changelog");
    expect(html).toContain("Join 4,500+ people already using it.");
    expect(html).toContain("Faster pages");
    expect(html).toContain(`href="/changelog#${today}"`);
    // The first render loads the app's modules, which can take longer than
    // the default 5 s while other suites run.
  }, 30_000);

  it("ask for nothing on a page without them", async () => {
    const { asked } = await serve(pageWith([]));
    expect(asked).not.toContain("/api/site/proof");
    expect(asked).not.toContain("/api/changelog");
  });
});
