/*
 * What the editor's Insert tab offers (PRD 23): layout primitives, basic
 * layers, and the site's sections. A section with a preset arrives as an
 * editable tree of primitives; the rest arrive as whole blocks with the
 * template's content.
 */
import {
  answerPieceBlockNames,
  appBlockLayer,
  appBlockName,
  appBlocks,
  type BlockSpec,
  bookingPieceBlockNames,
  coursePieceBlockNames,
  eventPieceBlockNames,
  expand,
  glossaryPieceBlockNames,
  growthBlockNames,
  isPieceBlock,
  postPieceBlockNames,
  productPieceBlockNames,
  type SiteBlockName,
  siteBlockNames,
  sitePartBlockNames,
} from "@repo/contracts";
import type { ReactElement } from "react";
import { communityBlockNames } from "../community";
import { SplitTest } from "../experiments/split-test";
import { membersBlockNames } from "../members";
import { newsletterBlockNames } from "../newsletter/blocks";
import { templateProps } from "../site/template-props";
import { storeBlockNames } from "../store/blocks";
import { countdownSpec } from "./countdown-block";
import { itemSpec } from "./items";
import { lockedSpec, paywallBlockSpecs } from "./locked-block";
import { resolver } from "./panels";
import { specElement } from "./spec-element";
// Free delivery's and Discount code's settings (PRD 95, part C).
import "./store-promo-blocks";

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
  // Embeds and containers that take turns (PRD 79). An embed starts empty:
  // the editor shows where to paste, visitors see nothing until it's set.
  VideoEmbed: () => ({
    block: "VideoEmbed",
    props: { url: "", ratio: "16 / 9", title: "" },
  }),
  MapEmbed: () => ({
    block: "MapEmbed",
    props: { place: "", zoom: 14, ratio: "16 / 9", title: "" },
  }),
  HtmlEmbed: () => ({
    block: "HtmlEmbed",
    props: { html: "", height: 360, title: "" },
  }),
  Tabs: () => ({
    block: "Tabs",
    props: { look: "pills" },
    children: ["Overview", "Features", "Pricing"].map((label, index) =>
      itemSpec("Tabs", index, label),
    ),
  }),
  Accordion: () => ({
    block: "Accordion",
    props: { look: "cards", multiple: false, first: true },
    children: [
      "What does it cost?",
      "Can I cancel any time?",
      "Do you offer support?",
    ].map((label, index) => itemSpec("Accordion", index, label)),
  }),
  Slideshow: () => ({
    block: "Slideshow",
    props: {
      label: "",
      perView: 1,
      autoplay: false,
      interval: 5,
      loop: true,
      arrows: true,
      dots: true,
    },
    children: [0, 1, 2].map((index) => itemSpec("Slideshow", index)),
  }),
};

/**
 * The site's sections, in the order the Insert tab lists them. The header and
 * footer blocks aren't offered: each lives once, in its shared site part.
 */
export const siteInsertables: string[] = siteBlockNames.filter(
  (name) => !sitePartBlockNames.includes(name),
);

/**
 * The buyer's blocks from code (PRD 105, part C2), by name: each adds an
 * AppBlock layer with the block's example.
 */
const appInsertables: string[] = appBlocks.map((block) => block.name);

/** Every section a page takes at its top level: the site's and the buyer's. */
export const sectionInsertables: string[] = [
  ...siteInsertables,
  ...appInsertables,
];

/** What the Insert tab offers, with the element a drag or click adds. */
export const insertables: Record<string, () => ReactElement> = {
  ...Object.fromEntries(
    Object.entries(basics).map(([name, make]) => [
      name,
      () => specElement(make(), resolver),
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
          resolver,
        ),
    ]),
  ),
  ...Object.fromEntries(
    appBlocks.map((block) => [
      block.name,
      () =>
        specElement(
          {
            block: appBlockName,
            props: appBlockLayer(block),
          },
          resolver,
        ),
    ]),
  ),
  SplitTest: () => <SplitTest />,
  // A live countdown (PRD 95), a week ahead to start with.
  Countdown: () => specElement(countdownSpec(), resolver),
  // Members-only content (PRD 94): Locked on pages, the rest in a paywall.
  Locked: () => specElement(lockedSpec(), resolver),
  ...Object.fromEntries(
    Object.entries(paywallBlockSpecs).map(([name, make]) => [
      name,
      () => specElement(make(), resolver),
    ]),
  ),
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
  if (!ownSection) return specElement(image, resolver);
  const section = basics.Section?.() as BlockSpec;
  return specElement({ ...section, children: [image] }, resolver);
}

export const insertGroups: [string, string[]][] = [
  ["Layout", ["Section", "Stack", "Row", "Grid", "Spacer", "Divider"]],
  ["Basic", ["Heading", "Text", "Button", "Image", "Icon"]],
  ["Interactive", ["Tabs", "Accordion", "Slideshow", "Countdown"]],
  ["Embeds", ["VideoEmbed", "MapEmbed", "HtmlEmbed"]],
  [
    "Sections",
    siteInsertables.filter(
      (name) =>
        !(storeBlockNames as readonly string[]).includes(name) &&
        !(newsletterBlockNames as readonly string[]).includes(name) &&
        !(membersBlockNames as readonly string[]).includes(name) &&
        !(communityBlockNames as readonly string[]).includes(name) &&
        !(growthBlockNames as readonly string[]).includes(name) &&
        !isPieceBlock(name),
    ),
  ],
  // An event's page in pieces (PRD 155, part B): they go into the
  // selected column, as a Text does.
  ["Event", [...eventPieceBlockNames]],
  // A product's page in pieces (PRD 156, part A1), as an event's.
  ["Product", [...productPieceBlockNames]],
  // A post's page in pieces (PRD 156, part B).
  ["Post", [...postPieceBlockNames]],
  // A course's page in pieces (PRD 156, part C1), as an event's.
  ["Course", [...coursePieceBlockNames]],
  // A booking type's page in pieces (PRD 156, part D), as an event's.
  ["Booking", [...bookingPieceBlockNames]],
  // An answer's page in pieces (PRD 159, part A).
  ["Answers", [...answerPieceBlockNames]],
  // A glossary term's page in pieces (PRD 159, part A).
  ["Glossary", [...glossaryPieceBlockNames]],
  // Social proof, What's new and the plan quiz (PRD 95, part B): small
  // enough for an overlay's corner.
  ["Marketing", [...growthBlockNames]],
  // The store's catalogue (PRD 93)
  ["Store", storeBlockNames.filter((name) => !isPieceBlock(name))],
  // The newsletter's post, archive and signup (PRD 100)
  ["Newsletter", newsletterBlockNames.filter((name) => !isPieceBlock(name))],
  // Members' home: the member's own courses, orders and plan (PRD 101)
  ["Members' home", [...membersBlockNames]],
  // The community's home, spaces and threads (PRD 102)
  ["Community", [...communityBlockNames]],
  // The buyer's own, registered in code (PRD 105, part C2)
  ["Your blocks", appInsertables],
  ["Testing", ["SplitTest"]],
  ["Members", ["Locked", "PaywallWhy", "PaywallPlans", "PaywallSignIn"]],
];
