// Experiment templates (PRD 25): the three tests worth running first, set up
// in one step. Each finds its target in a page's tree and writes Variant B.
import { z } from "zod";
import type { PageContent } from "./pages.js";

export const experimentTemplateIdSchema = z.enum([
  "headline",
  "cta",
  "pricing",
]);
export type ExperimentTemplateId = z.infer<typeof experimentTemplateIdSchema>;

export const experimentTemplateInputSchema = z.object({
  id: experimentTemplateIdSchema,
  /** The new headline, the new button label or the pricing highlight. */
  text: z.string().trim().min(1, "Write what Variant B should say").max(200),
});
export type ExperimentTemplateInput = z.infer<
  typeof experimentTemplateInputSchema
>;

export const experimentTemplates: Record<
  ExperimentTemplateId,
  {
    label: string;
    description: string;
    textLabel: string;
    placeholder: string;
    /** What a page without the target is missing, for the refusal. */
    missing: string;
  }
> = {
  headline: {
    label: "Hero headline",
    description:
      "Variant B is the page with a new main headline. Nothing else changes.",
    textLabel: "New headline",
    placeholder: "Launch your SaaS this week, not next quarter",
    missing: "hero title or main heading",
  },
  cta: {
    label: "Call to action",
    description:
      "Variant B gives the page's main button a new label. Counts clicks on that button.",
    textLabel: "New button label",
    placeholder: "Start building free",
    missing: "main button",
  },
  pricing: {
    label: "Pricing layout",
    description:
      "Variant B highlights the middle plan with a label, as most pricing pages do.",
    textLabel: "Highlight label",
    placeholder: "Most popular",
    missing: "pricing plans section",
  },
};

type Node = PageContent[string];
type Props = Record<string, unknown>;
type Link = { label?: string; href?: string };

/** Visible node ids in reading order: children, then linked canvases. A
 * hidden node hides everything inside it, as a skipped one does. */
function inOrder(content: PageContent, skip?: Set<string>) {
  const ids: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    const node = content[id];
    if (!node || node.hidden || seen.has(id) || skip?.has(id)) return;
    seen.add(id);
    ids.push(id);
    for (const child of node.nodes) visit(child);
    for (const child of Object.values(node.linkedNodes ?? {})) visit(child);
  };
  visit("ROOT");
  return ids;
}

const isLink = (value: unknown): value is Link =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Link).label === "string" &&
  typeof (value as Link).href === "string" &&
  (value as Link).label !== "";

export type TemplateTarget = {
  id: string;
  /** The prop that holds the text (or link) Variant B changes; "" for a Button. */
  key: string;
  /** What it says today. */
  text: string;
  /** For a call to action: where the button goes. */
  href?: string;
};

function find(
  content: PageContent,
  match: (node: Node, props: Props) => Omit<TemplateTarget, "id"> | null,
  skip?: Set<string>,
): TemplateTarget | null {
  for (const id of inOrder(content, skip)) {
    const node = content[id];
    if (!node) continue;
    const found = match(node, node.props as Props);
    if (found) return { id, ...found };
  }
  return null;
}

/** The page's headline: the first hero block's title, or the first h1. */
export function findHeadline(content: PageContent) {
  return find(content, (node, props) => {
    const name = node.type.resolvedName;
    if (/Hero$/.test(name) && typeof props.title === "string" && props.title)
      return { key: "title", text: props.title };
    if (name === "Text" && props.tag === "h1" && typeof props.text === "string")
      return { key: "text", text: props.text };
    return null;
  });
}

/**
 * The sections a "Built with" band sits under (PRD 106): each shows one of
 * the product's features working (the shop's grid, the course's call-out),
 * so its button isn't the page's main one. A mark inside a section or an
 * overlay only labels it.
 */
function showcaseSections(content: PageContent) {
  const top = content.ROOT?.nodes ?? [];
  return new Set(
    top.filter(
      (_, index) =>
        content[top[index + 1] ?? ""]?.type.resolvedName === "BuiltWith",
    ),
  );
}

/**
 * The page's main button: a block's primary link, a hero's cta, or a
 * Button, the first in reading order outside a feature's showcase.
 */
export function findPrimaryCta(content: PageContent) {
  return find(
    content,
    (node, props) => {
      if (node.type.resolvedName === "Button") {
        return typeof props.label === "string" &&
          props.label &&
          typeof props.href === "string" &&
          props.href
          ? { key: "", text: props.label, href: props.href }
          : null;
      }
      for (const key of ["primary", "cta"]) {
        const link = props[key];
        if (isLink(link))
          return { key, text: link.label ?? "", href: link.href ?? "" };
      }
      return null;
    },
    showcaseSections(content),
  );
}

/** The first pricing plans section. */
export function findPricing(content: PageContent) {
  return find(content, (node, props) =>
    node.type.resolvedName === "PricingPlans" &&
    Array.isArray(props.plans) &&
    props.plans.length > 0
      ? { key: "plans", text: `${props.plans.length} plans` }
      : null,
  );
}

const finders = {
  headline: findHeadline,
  cta: findPrimaryCta,
  pricing: findPricing,
} satisfies Record<ExperimentTemplateId, unknown>;

function withProps(content: PageContent, id: string, props: Props) {
  const node = content[id] as Node;
  return { ...content, [id]: { ...node, props } };
}

/**
 * Variant B's tree for a template, and the target it changed, or null when
 * the page has nothing to test. The input tree is left as it is.
 */
export function applyExperimentTemplate(
  content: PageContent,
  template: ExperimentTemplateInput,
): { content: PageContent; target: TemplateTarget } | null {
  const target = finders[template.id](content);
  if (!target) return null;
  const props = { ...(content[target.id]?.props as Props) };
  if (template.id === "headline") props[target.key] = template.text;
  else if (template.id === "cta") {
    if (target.key)
      props[target.key] = {
        ...(props[target.key] as Link),
        label: template.text,
      };
    else props.label = template.text;
  } else {
    const plans = props.plans as unknown[];
    props.featured = Math.ceil(plans.length / 2);
    props.featuredLabel = template.text;
  }
  return { content: withProps(content, target.id, props), target };
}

/**
 * Visitors each variant needs to find a relative lift of `lift` over a
 * conversion rate of `baseline` (both fractions): a two-sided test at 95%
 * confidence with 80% power. Null when the inputs can't make a test.
 */
export function sampleSizePerVariant(baseline: number, lift: number) {
  const p1 = baseline;
  const p2 = baseline * (1 + lift);
  if (!(p1 > 0 && p1 < 1 && p2 > 0 && p2 < 1 && lift !== 0)) return null;
  const zAlpha = 1.959964; // 95% confidence, two-sided
  const zBeta = 0.841621; // 80% power
  const mean = (p1 + p2) / 2;
  const numerator =
    zAlpha * Math.sqrt(2 * mean * (1 - mean)) +
    zBeta * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil(numerator ** 2 / (p2 - p1) ** 2);
}
