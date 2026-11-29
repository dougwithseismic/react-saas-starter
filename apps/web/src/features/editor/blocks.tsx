/*
 * What the editor's Insert tab offers (PRD 23): layout primitives, basic
 * layers, and the site's sections. A section with a preset arrives as an
 * editable tree of primitives; the rest arrive as whole blocks with the
 * template's content.
 */
import { Element } from "@craftjs/core";
import {
  type BlockSpec,
  expand,
  type SiteBlockName,
  siteBlockNames,
  sitePartBlockNames,
} from "@repo/contracts";
import type { ElementType, ReactElement } from "react";
import { SplitTest } from "../experiments/split-test";
import { templateProps } from "../site/registry";
import { resolver } from "./panels";

/** A template spec as the element tree Craft parses into nodes. */
export function specElement(spec: BlockSpec, key?: number): ReactElement {
  const Component = resolver[spec.block] as unknown as ElementType;
  const custom = spec.name ? { displayName: spec.name } : undefined;
  return (
    <Element
      key={key}
      is={Component}
      canvas={spec.children !== undefined}
      custom={custom}
      {...(spec.props ?? {})}
    >
      {spec.children?.length
        ? spec.children.map((child, index) => specElement(child, index))
        : undefined}
    </Element>
  );
}

const text = (value: string, preset: string, tag: string): BlockSpec => ({
  block: "Text",
  props: { text: value, preset, tag },
});

/** Fresh layers, each a small useful default. */
const basics: Record<string, () => BlockSpec> = {
  Section: () => ({
    block: "Section",
    props: {
      style: {
        desktop: {
          paddingTop: 132,
          paddingBottom: 132,
          paddingInline: "wrap",
          gap: 24,
        },
        tablet: { paddingTop: 96, paddingBottom: 96 },
        phone: { paddingTop: 64, paddingBottom: 64 },
      },
    },
    children: [
      text("New section", "h2", "h2"),
      text("Say what this section is about.", "lg", "p"),
    ],
  }),
  Stack: () => ({
    block: "Stack",
    props: {
      style: { desktop: { gap: 16, padding: 24, alignSelf: "stretch" } },
    },
    children: [],
  }),
  Row: () => ({
    block: "Stack",
    name: "Row",
    props: {
      style: {
        desktop: {
          flexDirection: "row",
          gap: 16,
          alignItems: "center",
          alignSelf: "stretch",
        },
        phone: { flexDirection: "column", alignItems: "stretch" },
      },
    },
    children: [],
  }),
  Grid: () => ({
    block: "Grid",
    props: {
      style: {
        desktop: {
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: 24,
          alignSelf: "stretch",
        },
        tablet: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
        phone: { gridTemplateColumns: "repeat(1, minmax(0, 1fr))" },
      },
    },
    children: [],
  }),
  Heading: () => ({
    block: "Heading",
    props: { text: "Heading", preset: "h2", tag: "h2" },
  }),
  Text: () => text("Write something here.", "body", "p"),
  Button: () => ({
    block: "Button",
    props: { label: "Get started", href: "/sign-up", variant: "dark" },
  }),
  Image: () => ({
    block: "Image",
    props: {
      src: "/site/desk.webp",
      alt: "",
      style: { desktop: { aspectRatio: "16 / 9", borderRadius: 4 } },
    },
  }),
  Icon: () => ({ block: "Icon", props: { name: "layers", size: 24 } }),
  Divider: () => ({ block: "Divider", props: {} }),
  Spacer: () => ({
    block: "Spacer",
    props: { style: { desktop: { height: 40 } } },
  }),
};

/**
 * The site's sections, in the order the Insert tab lists them. The header and
 * footer blocks aren't offered: each lives once, in its shared site part.
 */
export const siteInsertables: string[] = siteBlockNames.filter(
  (name) => !sitePartBlockNames.includes(name),
);

/** What the Insert tab offers, with the element a drag or click adds. */
export const insertables: Record<string, () => ReactElement> = {
  ...Object.fromEntries(
    Object.entries(basics).map(([name, make]) => [
      name,
      () => specElement(make()),
    ]),
  ),
  ...Object.fromEntries(
    siteInsertables.map((name) => [
      name,
      () =>
        specElement(
          expand({
            block: name as SiteBlockName,
            props: templateProps(name as SiteBlockName),
          }),
        ),
    ]),
  ),
  SplitTest: () => <SplitTest />,
};

/**
 * An Image layer for a library file dropped on the canvas, in the file's own
 * shape; in a new section of its own when it lands between sections.
 */
export function imageElement(
  asset: { url: string; width: number | null; height: number | null },
  ownSection: boolean,
): ReactElement {
  const image: BlockSpec = {
    block: "Image",
    props: {
      src: asset.url,
      alt: "",
      style: {
        desktop: {
          aspectRatio:
            asset.width && asset.height
              ? `${asset.width} / ${asset.height}`
              : "16 / 9",
          borderRadius: 4,
          // Never wider than the file, so a small image isn't blown up.
          ...(asset.width ? { maxWidth: asset.width } : {}),
          ...(ownSection ? { alignSelf: "stretch" } : {}),
        },
      },
    },
  };
  if (!ownSection) return specElement(image);
  const section = basics.Section?.() as BlockSpec;
  return specElement({ ...section, children: [image] });
}

export const insertGroups: [string, string[]][] = [
  ["Layout", ["Section", "Stack", "Row", "Grid", "Spacer", "Divider"]],
  ["Basic", ["Heading", "Text", "Button", "Image", "Icon"]],
  ["Sections", siteInsertables],
  ["Testing", ["SplitTest"]],
];
