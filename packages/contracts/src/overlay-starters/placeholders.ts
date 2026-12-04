/*
 * Words in braces (PRD 95). A starter that needs a fact it can't know,
 * like a discount code or an event's date, says {code} or {date} for the
 * admin to fill in, rather than making one up. Likewise a link only the
 * admin knows (their X account, the event's page) is left empty, and a
 * countdown has no time until they pick one. Publishing warns while any
 * are left, and the gallery shows a sample in their place, so its cards
 * read like the real thing. A paywall's `{page title}` and `{plan}` are
 * filled in on the page (PRD 94): the gallery shows samples for those too,
 * and a draft made from a starter keeps them as they are.
 */
import { paidPlanIds, plans } from "../billing.js";
import {
  countdownBlockName,
  countdownStart,
  countdownTarget,
} from "../countdown.js";
import type { PageContent } from "../pages.js";
import { socialProofBlockName, socialProofToken } from "../social-proof.js";
import { defaultStoreCurrency } from "../store.js";
import {
  discountCodeBlockName,
  discountCodeTokens,
  freeDeliveryBlockName,
  freeDeliveryTokens,
  type PublicDiscount,
} from "../store-promos.js";

/** Filled in on the page by a paywall, from the page and its lock. */
export const overlayLiveTokens = ["{page title}", "{plan}"] as const;

/** What the gallery shows in place of each word in braces. */
export const overlaySamples: Record<string, string> = {
  "{page title}": "This guide",
  // The entry paid plan, as a lock that asks for it says it.
  "{plan}": plans[paidPlanIds[0]].name,
  "{download}": "the launch checklist",
  "{product}": "the beta",
  "{topic}": "planning a launch",
  "{event}": "Planning your first launch",
  "{date}": "Tuesday 9 December",
  "{time}": "9am to 10am UTC",
  "{discount}": "20%",
  "{trial length}": "14 days",
  "{code}": "WELCOME20",
  "{first day}": "24 December",
  "{last day}": "2 January",
  "{feature}": "Projects",
  "{what it does}":
    "Plan the work, share drafts and see what's shipped, without leaving the app.",
};

/** The gallery's store (PRD 95, part C): ships free over £50, WELCOME20. */
const sampleFreeDelivery = { amount: 5000, currency: defaultStoreCurrency };
const sampleDiscount: PublicDiscount = {
  code: overlaySamples["{code}"] ?? "WELCOME20",
  kind: "percent",
  value: 20,
  currency: defaultStoreCurrency,
  minimum: null,
  expiresAt: null,
};

/** The words a block fills in itself, so publishing doesn't ask for them. */
const ownTokens: Record<string, readonly string[]> = {
  [socialProofBlockName]: [socialProofToken],
  [freeDeliveryBlockName]: freeDeliveryTokens,
};

/** A word in braces: lower case letters and spaces, like {first day}. */
const braces = /\{[a-z][a-z ]{0,30}\}/g;

function eachString(value: unknown, visit: (text: string) => void) {
  if (typeof value === "string") visit(value);
  else if (Array.isArray(value))
    for (const item of value) eachString(item, visit);
  else if (value && typeof value === "object")
    for (const item of Object.values(value)) eachString(item, visit);
}

function mapStrings(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value))
    return value.map((item) => mapStrings(item, change));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        mapStrings(item, change),
      ]),
    );
  return value;
}

/**
 * The content with each word given filled in, in every layer's words: a
 * Discount code's `{code}` and `{discount}` (PRD 95, part C), as the site
 * gets it.
 */
export function withOverlayWords(
  content: PageContent,
  words: Readonly<Record<string, string>>,
): PageContent {
  const fill = (value: string) =>
    value.includes("{")
      ? value.replace(braces, (word) => words[word] ?? word)
      : value;
  const out: PageContent = {};
  for (const [id, node] of Object.entries(content))
    out[id] = {
      ...node,
      props: mapStrings(node.props, fill) as typeof node.props,
    };
  return out;
}

/**
 * The words in braces an overlay's layers still have, in order, each once.
 * A paywall's live tokens aren't among them: the page fills those in.
 */
export function overlayPlaceholdersIn(
  content: PageContent,
  { paywall = false }: { paywall?: boolean } = {},
): string[] {
  const found = new Set<string>();
  for (const node of Object.values(content)) {
    // Social proof's {count} (PRD 95, part B) and Free delivery's amounts
    // (part C) are the block's own.
    const own = ownTokens[node.type.resolvedName] ?? [];
    eachString(node.props, (value) => {
      for (const [word] of value.matchAll(braces))
        if (!own.includes(word)) found.add(word);
    });
  }
  if (paywall) for (const token of overlayLiveTokens) found.delete(token);
  // A Discount code block fills these in on the site (PRD 95, part C);
  // publishing asks for its code instead while none is chosen.
  if (
    Object.values(content).some(
      (node) => node.type.resolvedName === discountCodeBlockName,
    )
  )
    for (const token of discountCodeTokens) found.delete(token);
  return [...found];
}

/** The labels of buttons with no link yet: a click on one goes nowhere. */
export function overlayUnlinkedButtons(content: PageContent): string[] {
  return Object.values(content).flatMap((node) => {
    if (node.type.resolvedName !== "Button") return [];
    const { label, href } = node.props as { label?: unknown; href?: unknown };
    return typeof label === "string" && label.trim() && !href
      ? [label.trim()]
      : [];
  });
}

/** How many Countdown blocks have no time to count to: they show nothing. */
export function overlayUntimedCountdowns(content: PageContent): number {
  return Object.values(content).filter((node) => {
    if (node.type.resolvedName !== countdownBlockName) return false;
    const { at, zone } = node.props as { at?: unknown; zone?: unknown };
    return (
      countdownTarget({
        at: typeof at === "string" ? at : "",
        zone: typeof zone === "string" ? zone : "UTC",
      }) === null
    );
  }).length;
}

/**
 * The content with a sample in place of each word in braces it knows: the
 * gallery's previews, never a draft. Plans says `{plan}` with each plan's
 * own name, so its label is left alone. An empty Video block shows as the
 * room it takes: on a page it shows nothing until it has a link. A
 * Countdown with no time counts to a week from `now`. Free delivery and a
 * Discount code show a sample store's amount and code.
 */
export function withOverlaySamples(
  content: PageContent,
  now: number = Date.now(),
): PageContent {
  const fill = (value: string) =>
    value.includes("{")
      ? value.replace(braces, (word) => overlaySamples[word] ?? word)
      : value;
  const out: PageContent = {};
  for (const [id, node] of Object.entries(content)) {
    const name = node.type.resolvedName;
    if (name === "PaywallPlans") {
      out[id] = node;
      continue;
    }
    const props = node.props as Record<string, unknown>;
    if (name === "VideoEmbed" && !props.url && !props.src && !props.demo) {
      out[id] = {
        ...node,
        type: { resolvedName: "Stack" },
        isCanvas: true,
        nodes: [],
        props: {
          style: {
            desktop: {
              width: "100%",
              aspectRatio: "16 / 9",
              borderRadius: 12,
              background: "color-mix(in srgb, currentColor 8%, transparent)",
            },
          },
        },
      };
      continue;
    }
    if (name === freeDeliveryBlockName) {
      out[id] = { ...node, props: { ...props, sample: sampleFreeDelivery } };
      continue;
    }
    if (name === discountCodeBlockName) {
      out[id] = { ...node, props: { ...props, discount: sampleDiscount } };
      continue;
    }
    if (name === countdownBlockName && !props.at) {
      const zone = typeof props.zone === "string" ? props.zone : "UTC";
      out[id] = { ...node, props: { ...props, at: countdownStart(now, zone) } };
      continue;
    }
    out[id] = { ...node, props: mapStrings(props, fill) as typeof node.props };
  }
  return out;
}
