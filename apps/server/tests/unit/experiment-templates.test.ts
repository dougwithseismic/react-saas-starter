import assert from "node:assert/strict";
import test from "node:test";
import {
  applyExperimentTemplate,
  experimentCreateSchema,
  findHeadline,
  findPricing,
  findPrimaryCta,
  freeLessonPath,
  type PageContent,
  pageContentSchema,
  sampleSizePerVariant,
  siteTemplate,
  templateContent,
} from "@repo/contracts";

const page = (slug: string) => {
  const found = siteTemplate.find((item) => item.slug === slug);
  assert.ok(found, slug);
  return templateContent(found) as PageContent;
};
const props = (content: PageContent, id: string) =>
  content[id]?.props as Record<string, unknown>;

test("templates find their target on the template's pages", () => {
  const home = page("home");
  const headline = findHeadline(home);
  assert.ok(headline);
  assert.match(home[headline.id]?.type.resolvedName ?? "", /Hero$/);
  assert.equal(headline.key, "title");
  // The home hero is a search box with no button, so the page's first button
  // is the sample course's call-out in the Teach band (PRD 106).
  const cta = findPrimaryCta(home);
  assert.ok(cta);
  assert.equal(cta.href, freeLessonPath);
  assert.equal(home[cta.id]?.type.resolvedName, "Button");

  const pricing = page("pricing");
  // The pricing page leads with a plain h1, so that's its headline.
  const heading = findHeadline(pricing);
  assert.ok(heading);
  assert.equal(heading.key, "text");
  assert.ok(findPricing(pricing));
  assert.equal(findPricing(home), null);
});

test("applying a template changes only Variant B's target", () => {
  const home = page("home");
  const before = structuredClone(home);
  const headline = applyExperimentTemplate(home, {
    id: "headline",
    text: "Ship this week",
  });
  assert.ok(headline);
  assert.deepEqual(home, before, "the input tree is left alone");
  assert.equal(
    props(headline.content, headline.target.id).title,
    "Ship this week",
  );
  for (const id of Object.keys(home))
    if (id !== headline.target.id)
      assert.equal(headline.content[id], home[id], id);
  assert.ok(pageContentSchema.safeParse(headline.content).success);

  const cta = applyExperimentTemplate(home, { id: "cta", text: "Try it free" });
  assert.ok(cta);
  // A Button holds its label and address itself.
  const button = props(cta.content, cta.target.id);
  assert.equal(cta.target.key, "");
  assert.equal(button.label, "Try it free");
  assert.equal(button.href, freeLessonPath);

  const pricing = page("pricing");
  const plans = applyExperimentTemplate(pricing, {
    id: "pricing",
    text: "Best value",
  });
  assert.ok(plans);
  const changed = props(plans.content, plans.target.id);
  const count = (changed.plans as unknown[]).length;
  assert.equal(changed.featured, Math.ceil(count / 2));
  assert.equal(changed.featuredLabel, "Best value");
  assert.equal(
    applyExperimentTemplate(home, { id: "pricing", text: "x" }),
    null,
  );
});

test("a Button or an h1 is found when there's no hero", () => {
  const content = {
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      displayName: "Page",
      custom: {},
      hidden: false,
      nodes: ["hidden", "h1", "btn"],
      linkedNodes: {},
      parent: null,
    },
    hidden: {
      type: { resolvedName: "Text" },
      isCanvas: false,
      props: { tag: "h1", text: "Hidden" },
      displayName: "Text",
      custom: {},
      hidden: true,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    },
    h1: {
      type: { resolvedName: "Text" },
      isCanvas: false,
      props: { tag: "h1", text: "Hello" },
      displayName: "Text",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    },
    btn: {
      type: { resolvedName: "Button" },
      isCanvas: false,
      props: { label: "Go", href: "/go" },
      displayName: "Button",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    },
  } as unknown as PageContent;
  assert.deepEqual(findHeadline(content), {
    id: "h1",
    key: "text",
    text: "Hello",
  });
  const cta = applyExperimentTemplate(content, { id: "cta", text: "Start" });
  assert.equal(cta?.target.href, "/go");
  assert.equal(props(cta?.content as PageContent, "btn").label, "Start");
});

test("the create schema takes an optional template", () => {
  const base = {
    name: "x",
    kind: "block",
    pageId: "p",
    goal: { type: "signup" },
  };
  assert.ok(experimentCreateSchema.safeParse(base).success);
  assert.ok(
    experimentCreateSchema.safeParse({
      ...base,
      template: { id: "cta", text: "Go" },
    }).success,
  );
  assert.equal(
    experimentCreateSchema.safeParse({
      ...base,
      template: { id: "cta", text: "  " },
    }).success,
    false,
  );
});

test("sample size matches the standard two-proportion formula", () => {
  // 3% baseline, 20% relative lift: the textbook figure is about 13,900.
  const n = sampleSizePerVariant(0.03, 0.2);
  assert.ok(n && n > 13_800 && n < 14_000, String(n));
  // 10% to 12%: about 3,840 per variant.
  const m = sampleSizePerVariant(0.1, 0.2);
  assert.ok(m && m > 3_800 && m < 3_900, String(m));
  // Smaller lifts need more visitors.
  assert.ok((sampleSizePerVariant(0.03, 0.1) ?? 0) > (n ?? 0));
  for (const [rate, lift] of [
    [0, 0.2],
    [1, 0.2],
    [0.5, 1],
    [0.03, 0],
    [Number.NaN, 0.2],
  ])
    assert.equal(sampleSizePerVariant(rate ?? 0, lift ?? 0), null);
});
