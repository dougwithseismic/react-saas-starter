import { describe, expect, it } from "vitest";
import { matchQuality, rankLinks } from "../src/components/rich-text/rank";
import {
  type LinkSource,
  searchLinkSources,
} from "../src/features/markdown/links";

/*
 * The link box's order and what it leaves out (PRD 97): best match first,
 * the site's places before the text's own headings when they match as well,
 * and never the answer or page being edited.
 */

const place = (title: string, href: string, kind = "Page") => ({
  title,
  href,
  kind,
});

describe("link ranking", () => {
  it("scores a title by how well it matches", () => {
    expect(matchQuality("Pricing", "pricing")).toBe(0);
    expect(matchQuality("Pricing plans", "pric")).toBe(1);
    expect(matchQuality("How is pricing set?", "pric")).toBe(2);
    expect(matchQuality("Repricing", "pric")).toBe(3);
    expect(matchQuality("Plans and billing", "pric")).toBe(4);
    expect(matchQuality("Café menu", "cafe")).toBe(1);
    expect(matchQuality("Pricing", "#pric")).toBe(1);
  });

  it("puts the Pricing page before a Pricing heading, and both before a weaker match", () => {
    const ranked = rankLinks("pric", [
      {
        tier: 0,
        items: [
          place("How is pricing set?", "/answers/how-is-pricing-set", "Answer"),
          place("Pricing", "/pricing"),
        ],
      },
      { tier: 1, items: [place("Pricing", "#pricing", "Heading")] },
    ]);
    expect(ranked.map((item) => item.href)).toEqual([
      "/pricing",
      "#pricing",
      "/answers/how-is-pricing-set",
    ]);
  });

  it("keeps each list's own order for equal matches", () => {
    const ranked = rankLinks("plan", [
      {
        tier: 0,
        items: [place("Plans", "/plans"), place("Plans", "/fr/plans")],
      },
    ]);
    expect(ranked.map((item) => item.href)).toEqual(["/plans", "/fr/plans"]);
  });
});

describe("link sources", () => {
  const source: LinkSource = async () => [
    place("How do refunds work?", "/answers/how-do-refunds-work", "Answer"),
    place("Comment fonctionnent", "/fr/answers/how-do-refunds-work", "Answer"),
    place("Refund policy", "/refunds"),
    place("Refund policy", "/refunds/"),
  ];
  const signal = new AbortController().signal;

  it("never offers what's being edited, in any language", async () => {
    const search = searchLinkSources([source], "/answers/how-do-refunds-work");
    expect((await search("refund", signal)).map((item) => item.href)).toEqual([
      "/refunds",
    ]);
  });

  it("lists each address once", async () => {
    const search = searchLinkSources([source]);
    expect(await search("refund", signal)).toHaveLength(3);
  });
});
