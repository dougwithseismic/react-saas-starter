// @vitest-environment node
/*
 * The changelog page in the server render: its entries arrive in the HTML,
 * read from CHANGELOG.md, so crawlers and link previews see what has
 * shipped, and the browser hydrates from the same data. If the changelog
 * can't be read, the page still renders and the browser asks again.
 */
import { readFileSync } from "node:fs";
import { parseChangelog, siteTemplate, templateContent } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";
import {
  changelogPages,
  changelogPhonePage,
} from "../src/features/site/blocks/pages/changelog";

const changelog = parseChangelog(
  readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8"),
);

function stored(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: "2026-11-30T10:00:00.000Z",
  };
}

const escaped = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");

async function renderChangelog(answer: () => Response, url = "/changelog") {
  const asked: string[] = [];
  const result = await render({
    url,
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      asked.push(parsed.pathname);
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: stored("changelog"),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
          personalised: false,
        });
      if (parsed.pathname === "/api/changelog") return answer();
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  expect(result.status).toBe(200);
  return { ...result, asked };
}

describe("the changelog page, server-rendered", () => {
  it("has its entries in the HTML, newest first", async () => {
    const first = changelog.days[0]?.entries[0];
    const oldest = changelog.days.at(-1)?.entries.at(-1);
    expect(first).toBeDefined();
    const { html, state, asked } = await renderChangelog(() =>
      Response.json(changelog),
    );
    expect(asked).toContain("/api/changelog");
    expect(html).toContain('aria-label="Releases"');
    expect(html).toContain(escaped(first?.title ?? ""));
    expect(html).toContain(escaped(oldest?.title ?? ""));
    expect(html.indexOf(escaped(first?.title ?? ""))).toBeLessThan(
      html.indexOf(escaped(oldest?.title ?? "")),
    );
    expect(html).not.toContain('aria-busy="true"');
    // The browser hydrates from the same entries, without asking again.
    const queries = (
      state as { queries: { queryKey: unknown[]; state: { data: unknown } }[] }
    ).queries;
    const cached = queries.find((query) => query.queryKey[0] === "changelog");
    expect(cached?.state.data).toEqual(changelog);
  });

  it("pages the feed on a phone, with every entry still in the HTML", async () => {
    const pages = changelogPages(changelog.days);
    const count = Math.max(...pages.flat());
    // Ten entries a page, in order, by day.
    expect(pages.flat()).toEqual(
      pages.flat().map((_, i) => Math.floor(i / changelogPhonePage) + 1),
    );
    expect(count).toBeGreaterThan(2);
    const { html } = await renderChangelog(
      () => Response.json(changelog),
      "/changelog?page=2",
    );
    expect(html).toContain(`aria-label="Changelog pages, page 2 of ${count}"`);
    expect(html).toContain('href="/changelog#releases"');
    expect(html).toContain('href="/changelog?page=3#releases"');
    // The page's entries show; the others hide at a phone's width only.
    const oldest = changelog.days.at(-1)?.entries.at(-1);
    expect(html).toContain(escaped(oldest?.title ?? ""));
    const hiddenOnPhone = html.match(/@max-\[768px\]\/page:hidden/g) ?? [];
    expect(hiddenOnPhone.length).toBeGreaterThanOrEqual(
      pages.flat().length - changelogPhonePage,
    );
  });

  it("draws no New marker the browser might not", async () => {
    const { html } = await renderChangelog(() => Response.json(changelog));
    // The nav's marker (an entry's own kind tag says New too).
    expect(html).toContain('aria-label="Releases"');
    expect(html).not.toMatch(/bg-\(--primary\) px-1\.5[^"]*">New</);
  });

  it("still renders when the changelog can't be read", async () => {
    const { html, state } = await renderChangelog(() =>
      Response.json({ error: "Down" }, { status: 500 }),
    );
    expect(html).toContain('aria-busy="true"');
    const queries = (
      state as { queries: { queryKey: unknown[]; state: { status: string } }[] }
    ).queries;
    expect(
      queries.some(
        (query) =>
          query.queryKey[0] === "changelog" && query.state.status === "success",
      ),
    ).toBe(false);
  });
});
