// @vitest-environment node
/*
 * The comparison pages rendered on the server (PRD 115): the cost chart as
 * a real table at the default sales, with its sentence, workings and
 * sources; the agent session in its final state; the hub's cards; an
 * "Alternatives to" page (part B). From the real render bundle with the API
 * answered in-process.
 */
import {
  agentCommand,
  alternativesPath,
  competitors,
  siteTemplate,
  starterCode,
  templateContent,
  versusPath,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";
import { sliderRange } from "../src/features/site/blocks/cost-curve";

const now = "2026-12-03T10:00:00.000Z";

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

function api(slug: string) {
  return async (path: string) => {
    const url = new URL(path, "http://ssr.local");
    if (
      url.pathname === "/api/pages" &&
      url.searchParams.get("path") === `/${slug}`
    )
      return Response.json({
        page: stored(slug),
        header: stored("site-header"),
        footer: stored("site-footer"),
        experiments: [],
        personalised: false,
      });
    return Response.json({ error: "Not found" }, { status: 404 });
  };
}

const page = (slug: string) =>
  render({ url: `/${slug}`, origin: "https://example.com", fetch: api(slug) });

describe("comparison pages on the server", () => {
  it("draws the Kajabi page's cost chart as a table, with its sums and sources", async () => {
    const result = await page("compare/starter-vs-kajabi");
    expect(result.status).toBe(200);
    const { html } = result;
    // The face-off on its photograph (PRD 133), the code first, and the
    // ownership grid.
    expect(html).toContain("vs-fold-names");
    expect(html).toContain("/site/home/hero-canyon-4.webp");
    expect(html).toContain(`href="${starterCode}"`);
    expect(html).toContain('href="/sign-in?demo=1"');
    expect(html).not.toContain("The starter");
    expect(html).toContain("vs-own-rows");
    // The bars at the default $10,000, cheapest (ours) first.
    expect(html).toContain(
      "What each costs a month at $10,000 a month in sales",
    );
    const bars = html.slice(html.indexOf("vs-cost-bars"));
    expect(bars.indexOf("WithSeismic Starter")).toBeLessThan(
      bars.indexOf("Kajabi"),
    );
    expect(bars).toContain("Free, hosted on Railway");
    expect(html).toContain(
      "At $10,000 a month in sales, you&#x27;d pay $1,476 a year less here than on Kajabi.",
    );
    // The slider needs the page running; the table stands without it.
    expect(html).not.toContain('type="range"');
    // The workings and sources sit under the chart, dated.
    expect(html).toContain("cost a month = plan price");
    expect(html).toContain("https://kajabi.com/pricing");
    expect(html).toContain("read 1 December 2026");
  });

  it("shows the agent session finished, with the command to connect an agent", async () => {
    const { html } = await page("compare/starter-vs-kajabi");
    const session = html.slice(html.indexOf("vs-terminal"));
    expect(session).toContain(agentCommand);
    expect(session.slice(0, session.indexOf("vs-command"))).not.toContain(
      "data-unseen",
    );
  });

  it("lists every comparison on the hub", async () => {
    const { html, status } = await page("compare");
    expect(status).toBe(200);
    expect(html).toContain(
      "Everything you&#x27;d stitch together from Framer, Substack, Kajabi and Skool.",
    );
    for (const entry of competitors)
      expect(html).toContain(`href="${versusPath(entry.key)}"`);
    expect(html).toContain('href="/compare/starter-vs-building-it-yourself"');
    expect(html).toContain('href="/alternatives"');
    // Every alternatives page (part B).
    for (const entry of competitors)
      expect(html).toContain(`href="${alternativesPath(entry.key)}"`);
    // The footer's Compare column.
    expect(html).toContain(">vs Kajabi<");
  });

  it("draws an alternatives page with its reasons, options and cost chart", async () => {
    const { html, status } = await page("alternatives/kajabi");
    expect(status).toBe(200);
    expect(html).toContain("Why people look for an alternative to Kajabi.");
    // Ours first, linking to its comparison, and staying last.
    const options = html.slice(html.indexOf("mk-plans"));
    expect(options.indexOf("WithSeismic Starter")).toBeLessThan(
      options.indexOf("Staying on Kajabi"),
    );
    expect(options).toContain('href="/compare/starter-vs-kajabi"');
    expect(options).toContain('href="/compare/starter-vs-teachable"');
    // The bars at the default sales, as a table, with every platform's fees.
    expect(html).toContain(
      "What each costs a month at $10,000 a month in sales",
    );
    expect(html).toContain("https://kajabi.com/pricing");
    expect(html).not.toContain("The starter");
  });

  it("compares another starter kit's licence and upkeep, without the word rent", async () => {
    const { html, status } = await page("compare/starter-vs-open-saas");
    expect(status).toBe(200);
    // What a reader sees, without the page's scripts and styles.
    const text = html
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, " ")
      .replace(/<[^>]+>/g, " ");
    expect(text).toContain("What comes with Open SaaS");
    expect(text).toContain("On Open SaaS…");
    expect(text).toContain("Here…");
    expect(text).not.toMatch(/\brent/i);
  });
});

describe("the cost chart's slider", () => {
  it("keeps its bounds in order and its start inside them", () => {
    expect(
      sliderRange({ min: 1000, max: 50000, step: 1000, default: 10000 }),
    ).toEqual({ min: 1000, max: 50000, step: 1000, value: 10000 });
    expect(sliderRange({ min: 5000, max: 100, default: 99999 })).toEqual({
      min: 5000,
      max: 5001,
      step: 1,
      value: 5001,
    });
    expect(sliderRange({})).toEqual({
      min: 1000,
      max: 50000,
      step: 1000,
      value: 1000,
    });
  });
});
