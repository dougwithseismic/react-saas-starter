// @vitest-environment node
/*
 * Plan prices on site pages follow billing.ts. Pages are stored rows copied
 * from the template once, so these render the pricing and home pages through
 * the real server render bundle, both as the template writes them now and as
 * a page installed before per-seat billing was saved: Team at "$49" a month
 * with "25 seats", no plan id, and the FAQ's prices written into its answer.
 */
import {
  answerPageSlugs,
  glossaryPageSlugs,
  plans,
  priceParts,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";
import { sampleAnswer } from "../src/features/answers/blocks/sample";
import { sampleTerm } from "../src/features/glossary/blocks/sample";

const now = "2026-11-29T10:00:00.000Z";
type Content = Record<
  string,
  { type: { resolvedName: string }; props: Record<string, unknown> }
>;

function stored(slug: string, change?: (content: Content) => void) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  const content = structuredClone(templateContent(page)) as Content;
  change?.(content);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content,
    publishedAt: now,
  };
}

function api(path: string, page: ReturnType<typeof stored>) {
  return async (url: string) => {
    const parsed = new URL(url, "http://ssr.local");
    if (
      parsed.pathname === "/api/pages" &&
      parsed.searchParams.get("path") === path
    )
      return Response.json({
        page,
        header: stored("site-header"),
        footer: stored("site-footer"),
        experiments: [],
        personalised: false,
        ...(page.slug === answerPageSlugs.answer
          ? { answer: sampleAnswer }
          : {}),
        ...(page.slug === glossaryPageSlugs.term ? { term: sampleTerm } : {}),
      });
    return Response.json({ error: "Not found" }, { status: 404 });
  };
}

const node = (content: Content, name: string) => {
  const found = Object.values(content).find(
    (entry) => entry.type.resolvedName === name,
  );
  if (!found) throw new Error(`No ${name} block`);
  return found;
};

// The pricing section as a page installed before PRD 63 saved it.
function beforePerSeat(content: Content) {
  const pricing = node(content, "PricingPlans");
  const cards = pricing.props.plans as Record<string, unknown>[];
  for (const card of cards) delete card.plan;
  const team = cards[2] as Record<string, unknown>;
  team.price = "$49";
  team.unit = "/month";
  team.features = [
    { text: "25 seats" },
    { text: "Unlimited projects" },
    { text: "API access" },
    { text: "Priority support" },
    { text: "Audit log" },
  ];
}
const oldAnswer =
  "Free at $0, Pro at $19 a month and Team at $49 a month, as an example. You change their names, prices and limits in one file.";

const text = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

async function renderPage(path: string, page: ReturnType<typeof stored>) {
  const result = await render({
    url: path,
    origin: "https://example.com",
    fetch: api(path, page),
  });
  expect(result.status).toBe(200);
  return result;
}

describe("plan prices on site pages", () => {
  const team = priceParts(plans.team);

  // The first render loads the app's modules, which can take longer than the
  // default 5 s while other suites run.
  it("the template's pricing cards show billing.ts's prices", async () => {
    const { html } = await renderPage("/pricing", stored("pricing"));
    const words = text(html);
    expect(team).toEqual({ amount: "£8", unit: "/seat/month" });
    expect(words).toContain("£8 /seat/month");
    expect(words).toContain("£15 /month");
    expect(words).toContain("Billed per seat, up to 100");
    expect(words).not.toContain("{plan");
  }, 30_000);

  it("a stored pricing page from before per-seat billing shows today's prices", async () => {
    const { html, head } = await renderPage(
      "/pricing",
      stored("pricing", beforePerSeat),
    );
    const words = text(html);
    expect(words).toContain("£8 /seat/month");
    expect(words).toContain("Billed per seat, up to 100");
    expect(words).not.toContain("$49");
    expect(words).not.toContain("25 seats");
    const offers = head.meta.flatMap((entry) =>
      "script:ld+json" in entry &&
      (entry["script:ld+json"] as { "@type": string })["@type"] ===
        "SoftwareApplication"
        ? (entry["script:ld+json"] as { offers: Record<string, unknown>[] })
            .offers
        : [],
    );
    expect(offers.find((offer) => offer.name === "Team")).toMatchObject({
      price: "8",
      priceCurrency: "GBP",
      priceSpecification: { unitText: "seat per month", priceCurrency: "GBP" },
    });
  });

  it("the pricing FAQ names billing.ts's prices", async () => {
    const { html, head } = await renderPage("/pricing", stored("pricing"));
    const answer = `Free at ${plans.free.price}, Pro at ${plans.pro.price} and Team at ${plans.team.price}, as an example.`;
    expect(text(html)).toContain(answer);
    expect(text(html)).not.toContain("{plan");
    const faq = head.meta.find(
      (entry) =>
        "script:ld+json" in entry &&
        (entry["script:ld+json"] as { "@type": string })["@type"] === "FAQPage",
    );
    expect(JSON.stringify(faq)).toContain(answer);
    expect(JSON.stringify(faq)).not.toContain("{plan");
  });

  it("an answer an admin wrote on the pricing FAQ stays as written", async () => {
    const { html } = await renderPage(
      "/pricing",
      stored("pricing", (content) => {
        const faq = node(content, "FaqList");
        const items = faq.props.items as { answer: string }[];
        (items[1] as { answer: string }).answer = `${oldAnswer} Ask us.`;
      }),
    );
    expect(text(html)).toContain(`${oldAnswer} Ask us.`);
  });

  // Renders all 45+ template pages in one go; a busy machine takes it past
  // the default 5s.
  it("every template page renders with its plan tokens filled in", async () => {
    for (const page of siteTemplate) {
      if (["site-header", "site-footer"].includes(page.slug)) continue;
      const path = page.slug === "home" ? "/" : `/${page.slug}`;
      const result = await render({
        url: path,
        origin: "https://example.com",
        fetch: api(path, stored(page.slug)),
      });
      expect([page.slug, result.status]).toEqual([
        page.slug,
        page.slug === "not-found" ? 404 : 200,
      ]);
      expect(`${page.slug}: ${result.html}`).not.toMatch(/\{plans?\./);
    }
  }, 60_000);
});
