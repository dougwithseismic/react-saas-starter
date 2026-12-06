// @vitest-environment node
/*
 * The home hero lists the features as badges, each linking to its page, in
 * place of the old answers search. Rendered through the real server bundle,
 * on a page made of the hero as the template writes it (the home page now
 * opens with the photo hero; this one is in the block library), and as a
 * page installed before the badges, which keeps its words but no longer
 * draws a search box.
 */
import {
  buildContent,
  homeHeroBadges,
  homeProps,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

type Content = Record<
  string,
  { type: { resolvedName: string }; props: Record<string, unknown> }
>;

/** A home page of the hero alone, as the template's library writes it. */
const heroHome = () =>
  buildContent([{ block: "HomeHero", props: homeProps("HomeHero") }], {
    nav: "transparent",
  });

function stored(slug: string, change?: (content: Content) => void) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  const content = structuredClone(
    slug === "home" ? heroHome() : templateContent(page),
  ) as Content;
  change?.(content);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content,
    publishedAt: "2026-11-30T10:00:00.000Z",
  };
}

async function renderHome(page: ReturnType<typeof stored>) {
  const result = await render({
    url: "/",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (
        parsed.pathname === "/api/pages" &&
        parsed.searchParams.get("path") === "/"
      )
        return Response.json({
          page,
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
          personalised: false,
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  expect(result.status).toBe(200);
  return result.html;
}

const heroOf = (html: string) => {
  const start = html.indexOf('class="home-hero');
  const end = html.indexOf("home-hero-stats", start);
  expect(start).toBeGreaterThan(-1);
  return html.slice(start, end);
};

describe("the home hero's feature badges", () => {
  it("links every feature to its page, with no search box", async () => {
    const hero = heroOf(await renderHome(stored("home")));
    expect(hero).toContain('aria-label="Features"');
    expect(homeHeroBadges.length).toBeGreaterThanOrEqual(12);
    for (const badge of homeHeroBadges) {
      expect(hero).toContain(`href="${badge.href}"`);
      expect(hero).toContain(badge.label);
    }
    expect(hero).not.toContain('type="search"');
  });

  it("a hero saved before the badges draws no search and no empty list", async () => {
    const hero = heroOf(
      await renderHome(
        stored("home", (content) => {
          const node = Object.values(content).find(
            (entry) => entry.type.resolvedName === "HomeHero",
          );
          if (!node) throw new Error("No hero");
          delete node.props.badges;
          Object.assign(node.props, {
            placeholder: "Find anything",
            button: "Go",
            action: "/answers",
          });
        }),
      ),
    );
    expect(hero).not.toContain('type="search"');
    expect(hero).not.toContain('aria-label="Features"');
  });
});
