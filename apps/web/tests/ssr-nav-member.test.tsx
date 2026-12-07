// @vitest-environment node
/*
 * The site header's button for someone signed in ("Your account", the
 * header's `member` prop) through the real server bundle. Block props are
 * stored as JSON and typed no further than `unknown`, so a number or an
 * object saved there must fall back to the default label rather than stop
 * the header (and so every page) drawing; a string is trimmed and capped.
 */
import {
  buildContent,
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

const stamp = "2026-12-01T10:00:00.000Z";

/** The template's header, with `member` set to what an owner saved. */
function header(member: unknown) {
  const page = siteTemplate.find((entry) => entry.slug === "site-header");
  if (!page) throw new Error("The template has no header");
  const content = structuredClone(templateContent(page)) as Content;
  for (const node of Object.values(content))
    if (node.type.resolvedName === "SiteNav") node.props.member = member;
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content,
    publishedAt: stamp,
  };
}

async function renderWith(member: unknown) {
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
          page: {
            slug: "home",
            title: "Home",
            description: "Home",
            content: buildContent(
              [{ block: "HomeHero", props: homeProps("HomeHero") }],
              { nav: "transparent" },
            ),
            publishedAt: stamp,
          },
          header: header(member),
          footer: null,
          experiments: [],
          personalised: false,
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  expect(result.status).toBe(200);
  return result.html;
}

/** Each signed-in button's words, as drawn (the roll draws them twice). */
function memberLabels(html: string) {
  const labels: string[] = [];
  let at = html.indexOf('class="nav-member"');
  while (at > -1) {
    const end = html.indexOf("</a>", at);
    const spans = [
      ...html
        .slice(at, end)
        .matchAll(/<span(?: aria-hidden="true")?>([^<]*)<\/span>/g),
    ];
    labels.push(...spans.map((match) => match[1] ?? ""));
    at = html.indexOf('class="nav-member"', end);
  }
  return labels;
}

describe("the header's button for someone signed in", () => {
  it("reads Your account by default, beside the visitor's button", async () => {
    const html = await renderWith(undefined);
    expect(html).toContain('class="nav-cta"');
    const labels = memberLabels(html);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label).toBe("Your account");
  });

  it("falls back to Your account when what's saved isn't words", async () => {
    for (const saved of [42, { label: "Hi" }, ["Hi"], true, null, "   "]) {
      const labels = memberLabels(await renderWith(saved));
      expect(labels.length, JSON.stringify(saved)).toBeGreaterThan(0);
      for (const label of labels)
        expect(label, JSON.stringify(saved)).toBe("Your account");
    }
  });

  it("uses an owner's words, trimmed and capped at 40 characters", async () => {
    for (const label of memberLabels(await renderWith("  Members' area  ")))
      expect(label).toBe("Members&#x27; area");
    const long = "Go to the members' lounge and the library ".repeat(3);
    const labels = memberLabels(await renderWith(long));
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const text = label.replaceAll("&#x27;", "'");
      expect(text).toBe(long.trim().slice(0, 40));
      expect(text.length).toBe(40);
    }
  });
});
