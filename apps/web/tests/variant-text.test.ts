import { describe, expect, it } from "vitest";
import {
  type SerializedNode,
  type SerializedTree,
  sectionText,
  wrapInSplitTest,
} from "../src/features/experiments/variant-text";

const node = (
  resolvedName: string,
  props: Record<string, unknown>,
  extra: Partial<SerializedNode> = {},
): SerializedNode => ({
  type: { resolvedName },
  isCanvas: false,
  props,
  displayName: resolvedName,
  custom: {},
  hidden: false,
  nodes: [],
  linkedNodes: {},
  parent: "ROOT",
  ...extra,
});

const tree: SerializedTree = {
  ROOT: node(
    "Page",
    { background: "#ffffff" },
    {
      isCanvas: true,
      nodes: ["hero", "section"],
      parent: null,
    },
  ),
  hero: node(
    "HomeHero",
    {
      title: "The SaaS Starter With The Hard Parts Done.",
      text: "Accounts, billing and an admin panel, wired together.",
      scrollLabel: "SCROLL DOWN",
      primary: { label: "Start free", href: "/sign-up" },
      image: { src: "/site/hero.webp", alt: "A woman at a laptop" },
      cards: [
        {
          title: "Billing",
          text: "Stripe Checkout and webhooks.",
          icon: "card",
        },
      ],
      tone: "dark",
      quote: { text: "It saved us months.", name: "Ada Lovelace" },
    },
    { displayName: "Home hero" },
  ),
  section: node(
    "Section",
    { style: { padding: "48px 24px" } },
    {
      isCanvas: true,
      nodes: ["heading", "button"],
    },
  ),
  heading: node(
    "Heading",
    { text: "Pricing", preset: "h2", style: { color: "#000 important" } },
    { parent: "section" },
  ),
  button: node(
    "Button",
    { label: "See plans", href: "https://example.com/pricing" },
    { parent: "section" },
  ),
};

describe("sectionText", () => {
  it("finds the text and skips links, images, styles, names and tokens", () => {
    expect(sectionText(tree, "hero")).toEqual([
      {
        key: "hero:title",
        label: "Home hero title",
        text: "The SaaS Starter With The Hard Parts Done.",
      },
      {
        key: "hero:text",
        label: "Home hero text",
        text: "Accounts, billing and an admin panel, wired together.",
      },
      {
        key: "hero:scrollLabel",
        label: "Home hero scroll label",
        text: "SCROLL DOWN",
      },
      {
        key: "hero:primary.label",
        label: "Home hero primary label",
        text: "Start free",
      },
      {
        key: "hero:cards.0.title",
        label: "Home hero cards 1 title",
        text: "Billing",
      },
      {
        key: "hero:cards.0.text",
        label: "Home hero cards 1 text",
        text: "Stripe Checkout and webhooks.",
      },
      {
        key: "hero:quote.text",
        label: "Home hero quote text",
        text: "It saved us months.",
      },
    ]);
  });

  it("walks a section's children in order", () => {
    expect(sectionText(tree, "section").map((field) => field.key)).toEqual([
      "heading:text",
      "button:label",
    ]);
  });
});

describe("wrapInSplitTest", () => {
  it("puts the section and one rewritten copy per variant in arms", () => {
    let next = 0;
    const { tree: wrapped, splitId } = wrapInSplitTest(
      tree,
      "section",
      {
        id: "exp-1",
        arms: [
          { key: "a", name: "Control" },
          { key: "b", name: "Shorter" },
        ],
      },
      [
        {
          name: "Shorter",
          rationale: "",
          fields: [
            { key: "heading:text", text: "Plans" },
            { key: "button:label", text: "Compare" },
          ],
        },
      ],
      () => `n${next++}`,
    );
    const split = wrapped[splitId] as SerializedNode;
    expect(wrapped.ROOT?.nodes).toEqual(["hero", splitId]);
    expect(split.type).toEqual({ resolvedName: "SplitTest" });
    expect(split.props.experimentId).toBe("exp-1");
    expect(Object.keys(split.linkedNodes)).toEqual(["arm-a", "arm-b"]);
    // The old ids are gone; every arm holds its own copy.
    for (const id of ["section", "heading", "button"])
      expect(wrapped[id]).toBeUndefined();
    const copyIn = (slot: string) => {
      const arm = wrapped[split.linkedNodes[slot] as string] as SerializedNode;
      expect(arm.parent).toBe(splitId);
      const section = wrapped[arm.nodes[0] as string] as SerializedNode;
      expect(section.parent).toBe(split.linkedNodes[slot]);
      return section.nodes.map((id) => wrapped[id] as SerializedNode);
    };
    const [controlHeading, controlButton] = copyIn("arm-a");
    expect(controlHeading?.props.text).toBe("Pricing");
    expect(controlButton?.props.label).toBe("See plans");
    const [heading, button] = copyIn("arm-b");
    expect(heading?.props.text).toBe("Plans");
    expect(heading?.props.style).toEqual({ color: "#000 important" });
    expect(button?.props).toEqual({
      label: "Compare",
      href: "https://example.com/pricing",
    });
    // The original tree is untouched.
    expect(tree.heading?.props.text).toBe("Pricing");
  });
});
