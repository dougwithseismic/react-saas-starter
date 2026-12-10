import { z } from "zod";
import { toCsv } from "./audience.js";
import { countryName, isCountryCode } from "./countries.js";
import { transitionEasings } from "./layout.js";
import {
  emptyOverlayAudience,
  type OverlayAudience,
  type OverlayCondition,
  overlayAnchorSchema,
  overlayAudienceSchema,
  overlayConditionsOf,
  overlayPageMatches,
  overlayPathCovers,
  overlayRuleLimits,
  overlayRuleOnPage,
} from "./overlay-rules.js";
import {
  overlayPlaceholdersIn,
  overlayUnlinkedButtons,
  overlayUntimedCountdowns,
} from "./overlay-starters/placeholders.js";
import type { PageContent } from "./pages.js";
import { notFoundSlug, pagePath, sitePartSlugs } from "./site.js";
import { hasUnchosenDiscountCode } from "./store-promos.js";

/*
 * Overlays (PRD 79, part C; PRD 88): a modal, slide-in, banner, full-screen
 * takeover or corner card built in the page editor like any page. It's a
 * page without an address, like the header and footer, kept under
 * `overlays/<name>` (a first segment no page may take), so it's listed,
 * drafted and published the same way. Its settings live on its root layer
 * as `overlay`, so they're drafted and published with it, and the root's
 * own styles are its frame.
 *
 * Kept free of pages.ts, which imports this file.
 */

export const overlayFolder = "overlays";
const overlayPrefix = `${overlayFolder}/`;
/** Whether a page is an overlay. */
export const isOverlaySlug = (slug: string) => slug.startsWith(overlayPrefix);
/**
 * Whether a page is drawn inside others rather than at an address of its
 * own: the header, the footer or an overlay.
 */
export const isPartSlug = (slug: string) =>
  sitePartSlugs.includes(slug) || isOverlaySlug(slug);
/** An overlay's name, what its links use: "newsletter" for "overlays/newsletter". */
export const overlayName = (slug: string) => slug.slice(overlayPrefix.length);

const nameRule = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const openPrefix = "#overlay-";
/** What a button or any layer links to so a click opens the overlay. */
export const overlayHref = (name: string) => `${openPrefix}${name}`;
/** The overlay a link opens, or null when it opens none. */
export function overlayNameFromHref(href: unknown): string | null {
  if (typeof href !== "string" || !href.startsWith(openPrefix)) return null;
  const name = href.slice(openPrefix.length);
  return nameRule.test(name) ? name : null;
}
/** A link inside an overlay that closes it, for a "No thanks". */
export const overlayCloseHref = "#close";
/** The search parameter that opens an overlay's draft on a page, for an admin. */
export const overlayPreviewParam = "overlay-preview";
/** `?overlay=newsletter` opens it on any page (PRD 88, part B). */
export const overlayAddressParam = "overlay";

/** A new overlay's slug from its title, unused by any in `taken`. */
export function overlaySlugFor(title: string, taken: ReadonlySet<string>) {
  const base =
    title
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/, "") || "overlay";
  for (let n = 1; ; n++) {
    const slug = `${overlayPrefix}${n === 1 ? base : `${base}-${n}`}`;
    if (!taken.has(slug)) return slug;
  }
}

/** The names of overlays the links in some page content open. */
export function overlayNamesIn(contents: unknown[]): Set<string> {
  const names = new Set<string>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 12 || !value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "href") {
        const name = overlayNameFromHref(item);
        if (name) names.add(name);
      } else walk(item, depth + 1);
    }
  };
  for (const content of contents) walk(content, 0);
  return names;
}

/**
 * Content with every link that opens the overlay `from` opening `to`
 * instead (Change the link name, PRD 88 part C), and whether any changed.
 */
export function overlayRelinked<T>(
  content: T,
  from: string,
  to: string,
): { content: T; changed: boolean } {
  let changed = false;
  const walk = (value: unknown, depth: number): unknown => {
    if (depth > 12 || !value || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === "href" && overlayNameFromHref(item) === from) {
        out[key] = overlayHref(to);
        changed = true;
      } else out[key] = walk(item, depth + 1);
    }
    return out;
  };
  const next = walk(content, 0) as T;
  return { content: changed ? next : content, changed };
}

/* Settings ------------------------------------------------------------ */

/**
 * How an overlay shows (PRD 88): a modal over the dimmed page, a slide-in
 * from an edge (stored as "drawer", its first name), a banner across the
 * top or bottom, a full-screen takeover, or a small card in a corner that
 * leaves the page alone.
 */
export const overlayKinds = [
  "modal",
  "drawer",
  "banner",
  "fullscreen",
  "corner",
  // In place (PRD 95): part of the pages it's set for, after the article
  // or at the end, drawn by the server like any section. Pages decide
  // where it shows, so it has no triggers of its own.
  "inline",
  // Members-only content (PRD 94): what a lock shows a visitor without
  // access. Locks decide when it shows, so it has no triggers of its own.
  "paywall",
] as const;
export type OverlayKind = (typeof overlayKinds)[number];
export const overlayKindLabels: Record<OverlayKind, string> = {
  modal: "Modal",
  drawer: "Slide-in",
  banner: "Banner",
  fullscreen: "Full screen",
  corner: "Corner",
  inline: "In place",
  paywall: "Paywall",
};
/**
 * What each kind is, in one table, so shared overlay code asks it rather
 * than naming kinds. `popup`: it opens by itself or from a link, so it has
 * triggers, targeting, a frequency and a close, and its results count
 * opens and closes; a paywall (PRD 94) shows where a lock asks for it and
 * stays until the visitor has access. `backdrop`: it can dim the page.
 * `interrupts`: it takes the page's one place for an overlay, so one opens
 * at a time and quiet time counts it; a banner sits at the page's edge
 * beside it, and neither waits for quiet time nor starts it (PRD 106).
 */
export const overlayKindTraits = {
  modal: { popup: true, backdrop: true, interrupts: true },
  drawer: { popup: true, backdrop: true, interrupts: true },
  banner: { popup: true, backdrop: false, interrupts: false },
  fullscreen: { popup: true, backdrop: true, interrupts: true },
  corner: { popup: true, backdrop: false, interrupts: true },
  inline: { popup: false, backdrop: false, interrupts: false },
  paywall: { popup: false, backdrop: true, interrupts: false },
} as const satisfies Record<
  OverlayKind,
  { popup: boolean; backdrop: boolean; interrupts: boolean }
>;
type PopupKind = {
  [K in OverlayKind]: (typeof overlayKindTraits)[K]["popup"] extends true
    ? K
    : never;
}[OverlayKind];
/** Whether the kind opens by itself or from a link (every kind but the paywall). */
export const isPopupKind = (
  kind: OverlayKind | null | undefined,
): kind is PopupKind => !!kind && overlayKindTraits[kind].popup;
/** The kinds that open by themselves or from a link. */
export const popupKinds = overlayKinds.filter(isPopupKind);
/**
 * Whether it takes the page's one place for an overlay and counts towards
 * quiet time (every popup but the banner).
 */
export const overlayInterrupts = (kind: OverlayKind) =>
  overlayKindTraits[kind].interrupts;

/**
 * Where an in-place overlay sits on its pages: after the article (the
 * page's Article or post, else its end), or at the end of the page.
 */
export const overlayInPlaceSpots = ["article", "end"] as const;
export type OverlayInPlaceSpot = (typeof overlayInPlaceSpots)[number];
export const overlayInPlaceSpotLabels: Record<OverlayInPlaceSpot, string> = {
  article: "After the article",
  end: "At the end of the page",
};
/** In-place overlays one page shows, at most. */
export const overlayInPlacePerPage = 3;

/** Where each kind can sit; the first is its default. */
export const overlayPositions = {
  modal: ["center", "top", "bottom"],
  drawer: ["right", "left", "bottom"],
  banner: ["bottom", "top"],
  fullscreen: ["center"],
  corner: ["bottom-right", "bottom-left", "top-right", "top-left"],
  inline: ["center"],
  paywall: ["center"],
} as const satisfies Record<OverlayKind, readonly string[]>;
const positions = [
  "center",
  "top",
  "bottom",
  "left",
  "right",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;
export type OverlayPosition = (typeof positions)[number];
export const overlayPositionLabels: Record<OverlayPosition, string> = {
  center: "Centre",
  top: "Top",
  bottom: "Bottom",
  left: "Left",
  right: "Right",
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

/**
 * What it becomes on phones: the same, a sheet from the bottom, the whole
 * screen, or nothing (a link still opens it there, as it is).
 */
export const overlayPhoneModes = [
  "same",
  "sheet",
  "fullscreen",
  "hidden",
] as const;
export type OverlayPhoneMode = (typeof overlayPhoneModes)[number];
export const overlayPhoneLabels: Record<OverlayPhoneMode, string> = {
  same: "The same",
  sheet: "Bottom sheet",
  fullscreen: "Full screen",
  hidden: "Not on phones",
};
/** What each kind can become on phones; the first is its default. */
export const overlayPhoneOptions = {
  modal: ["same", "sheet", "fullscreen", "hidden"],
  drawer: ["same", "sheet", "fullscreen", "hidden"],
  banner: ["same", "hidden"],
  fullscreen: ["same", "hidden"],
  corner: ["same", "sheet", "hidden"],
  inline: ["same"],
  paywall: ["same"],
} as const satisfies Record<OverlayKind, readonly OverlayPhoneMode[]>;

/** How it arrives; it leaves the same way, in reverse. */
export const overlayEntrances = [
  "slide",
  "fade",
  "scale",
  "pop",
  "none",
] as const;
export type OverlayEntrance = (typeof overlayEntrances)[number];
export const overlayEntranceLabels: Record<OverlayEntrance, string> = {
  slide: "Slide",
  fade: "Fade",
  scale: "Scale",
  pop: "Pop",
  none: "None",
};

/** How often an automatic trigger may show it to one visitor. */
export const overlayCaps = ["always", "session", "days", "once"] as const;
export type OverlayCap = (typeof overlayCaps)[number];
export const overlayCapLabels: Record<OverlayCap, string> = {
  always: "Every time",
  session: "Once per visit",
  days: "Once every few days",
  once: "Once ever",
};

/**
 * When it stops opening by itself for good: once they send its form (the
 * default, as before PRD 88 part B), once they act on it (send its form or
 * follow a link in it), or never.
 */
export const overlayStops = ["sent", "acted", "never"] as const;
export type OverlayStop = (typeof overlayStops)[number];
export const overlayStopLabels: Record<OverlayStop, string> = {
  sent: "Once they send its form",
  acted: "Once they act on it",
  never: "Never",
};

/** What a form inside does once sent. */
export const overlayAfterSubmits = ["success", "close", "redirect"] as const;
export type OverlayAfterSubmit = (typeof overlayAfterSubmits)[number];

export const overlayLimits = {
  /** Seconds on the page before "After a delay" shows it. */
  delay: { min: 1, max: 600 },
  /** How far down the page, in percent. */
  scroll: { min: 1, max: 100 },
  /** Days between showings for "Once every few days". */
  days: { min: 1, max: 365 },
  /** A modal's, slide-in's or corner's width, in pixels. */
  width: { min: 280, max: 1200 },
  /** The backdrop's opacity, in percent, and its blur, in pixels. */
  opacity: { min: 0, max: 100 },
  blur: { min: 0, max: 24 },
  /** The entrance's length, in seconds. */
  duration: { min: 0.1, max: 1.5 },
  /** Seconds the thank-you shows before it closes by itself. */
  closeAfter: { min: 1, max: 60 },
  /** Pages or folders in "Show on" and "Not on". */
  targets: 50,
  countries: 60,
  /** Overlays one page carries, at most. */
  perPage: 10,
} as const;

/** While an overlay is paused, whether a link to it still opens it (PRD 88, part C). */
export const overlayPausedLinks = ["open", "off"] as const;
export type OverlayPausedLinks = (typeof overlayPausedLinks)[number];

/** The corner a teaser sits in (PRD 88, part C). */
export const overlayTeaserPositions = [
  "bottom-left",
  "bottom-right",
  "top-left",
  "top-right",
] as const;
export type OverlayTeaserPosition = (typeof overlayTeaserPositions)[number];
export const overlayTeaserPositionLabels: Record<
  OverlayTeaserPosition,
  string
> = {
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
  "top-left": "Top left",
  "top-right": "Top right",
};
/** The root layer's linked canvas the teaser is designed on. */
export const overlayTeaserSlot = "teaser";

/** The phone screen the editor and the publish checks measure against. */
export const overlayPhoneScreen = { width: 390, height: 844 } as const;

const whole = (range: { min: number; max: number }, what: string) =>
  z
    .number()
    .int(`Use a whole number of ${what}`)
    .min(range.min, `Choose ${range.min} to ${range.max} ${what}`)
    .max(range.max, `Choose ${range.min} to ${range.max} ${what}`);

const emptyTriggers = {
  load: false,
  exitIntent: false,
  delay: null,
  scroll: null,
  view: null,
  idle: null,
  visitPages: null,
  siteTime: null,
  click: null,
  afterForm: null,
  countries: [] as string[],
};
const defaultFrequency = {
  cap: "session",
  days: 7,
  closes: null,
  closeWait: null,
  stopWhen: "sent",
} as const;

const segment = "[a-z0-9]+(?:-[a-z0-9]+)*";
/** A page ("/pricing", "/" for home) or a folder and everything in it ("/blog/*"). */
const targetSchema = z
  .string()
  .max(220)
  .regex(
    new RegExp(`^(?:/|(?:/${segment})+(?:/\\*)?)$`),
    "Pages start with /, like /pricing, and folders end in /*",
  );
const targetsSchema = z
  .array(targetSchema)
  .max(
    overlayLimits.targets,
    `Choose up to ${overlayLimits.targets} pages or folders`,
  );
/** A page of the site to go to: "/thanks", "/" for home. */
const pagePathSchema = z
  .string()
  .max(220)
  .regex(
    new RegExp(`^(?:/|(?:/${segment})+)$`),
    "Choose a page of the site, like /thanks",
  );
/** A colour: a hex value or one of the site's colour tokens. */
const colourSchema = z
  .string()
  .max(60)
  .regex(
    /^(?:#[0-9a-f]{3}|#[0-9a-f]{6}|var\(--[a-z0-9-]+\))$/i,
    "Choose a colour, like #111111",
  );
const percent = (what: string) =>
  z
    .number()
    .int()
    .min(overlayLimits.opacity.min, `Choose 0 to 100% ${what}`)
    .max(overlayLimits.opacity.max, `Choose 0 to 100% ${what}`);

export const overlaySettingsSchema = z
  .object({
    kind: z.enum(overlayKinds).default("modal"),
    position: z.enum(positions).default("center"),
    width: z
      .number()
      .int()
      .min(
        overlayLimits.width.min,
        `Make it at least ${overlayLimits.width.min}px wide`,
      )
      .max(
        overlayLimits.width.max,
        `Make it at most ${overlayLimits.width.max}px wide`,
      )
      .default(480),
    phone: z.enum(overlayPhoneModes).default("same"),
    // What dims the page behind a modal, slide-in or full-screen overlay.
    backdrop: z
      .object({
        color: colourSchema.default("#111111"),
        opacity: percent("opacity").default(50),
        blur: z
          .number()
          .int()
          .min(overlayLimits.blur.min, "Choose 0 to 24px of blur")
          .max(overlayLimits.blur.max, "Choose 0 to 24px of blur")
          .default(0),
      })
      .default({ color: "#111111", opacity: 50, blur: 0 }),
    entrance: z
      .object({
        type: z.enum(overlayEntrances).default("slide"),
        duration: z
          .number()
          .min(overlayLimits.duration.min, "Choose 0.1 to 1.5 seconds")
          .max(overlayLimits.duration.max, "Choose 0.1 to 1.5 seconds")
          .default(0.3),
        easing: z.enum(transitionEasings).default("ease-out"),
      })
      .default({ type: "slide", duration: 0.3, easing: "ease-out" }),
    // How visitors close it: a close button, Escape, or a click outside
    // (modals and slide-ins, which dim the page behind them).
    closeButton: z.boolean().default(true),
    closeOnEscape: z.boolean().default(true),
    closeOnBackdrop: z.boolean().default(true),
    // The close button's look: an icon, or an icon and "Close"; inside the
    // frame's corner or just outside it (modals and corners); its colour,
    // null to follow the frame's text.
    closeLook: z
      .object({
        style: z.enum(["icon", "label"]).default("icon"),
        placement: z.enum(["inside", "outside"]).default("inside"),
        color: colourSchema.nullable().default(null),
      })
      .default({ style: "icon", placement: "inside", color: null }),
    // A banner stays on screen as the page scrolls, or (at the top)
    // scrolls away with it; it sits over the page or pushes it down.
    banner: z
      .object({
        scroll: z.enum(["stays", "away"]).default("stays"),
        push: z.boolean().default(false),
      })
      .default({ scroll: "stays", push: false }),
    // Where its automatic triggers run. A link opens it on any page.
    pages: z
      .object({
        show: z.enum(["all", "only"]).default("all"),
        include: targetsSchema.default([]),
        exclude: targetsSchema.default([]),
      })
      .default({ show: "all", include: [], exclude: [] }),
    // Who sees it (PRD 88, part B): the rule its automatic triggers follow.
    audience: overlayAudienceSchema.default(() => ({
      ...emptyOverlayAudience,
      conditions: [],
    })),
    // What opens it by itself (any one does; the rule decides whether it
    // may). A link to it, `?overlay=` and the developer call always open it.
    triggers: z
      .object({
        // As the page opens.
        load: z.boolean().default(false),
        // Heading to leave: the pointer leaving through the top on a
        // computer; on a phone, a quick scroll back up after reading a
        // third of the page, or coming back to the tab.
        exitIntent: z.boolean().default(false),
        delay: z
          .number()
          .int()
          .min(overlayLimits.delay.min, "Wait at least 1 second")
          .max(
            overlayLimits.delay.max,
            `Wait at most ${overlayLimits.delay.max} seconds`,
          )
          .nullable()
          .default(null),
        scroll: z
          .number()
          .int()
          .min(overlayLimits.scroll.min, "Choose 1 to 100% of the page")
          .max(overlayLimits.scroll.max, "Choose 1 to 100% of the page")
          .nullable()
          .default(null),
        // A layer with this anchor id scrolls into view.
        view: overlayAnchorSchema.nullable().default(null),
        // Seconds with no scrolling, typing, pointer or touch.
        idle: whole(overlayRuleLimits.idle, "seconds").nullable().default(null),
        // The visit's Nth page (or later).
        visitPages: whole(overlayRuleLimits.visitPages, "pages")
          .nullable()
          .default(null),
        // Seconds since the visit began, across pages.
        siteTime: whole(overlayRuleLimits.siteTime, "seconds")
          .nullable()
          .default(null),
        // A click on a layer with this anchor id, as on a link to it.
        click: overlayAnchorSchema.nullable().default(null),
        // Once this form is sent, on the page or in another overlay.
        afterForm: z.string().min(1).max(200).nullable().default(null),
        // Before part B: only visitors in these countries (PRD 61), which
        // opened it as the page loaded when nothing else did. Read as a
        // country condition; the editor moves it into the rule.
        countries: z
          .array(z.string().refine(isCountryCode, "Choose a country"))
          .max(
            overlayLimits.countries,
            `Choose up to ${overlayLimits.countries} countries`,
          )
          .default([]),
      })
      .default(() => ({ ...emptyTriggers, countries: [] })),
    frequency: z
      .object({
        cap: z.enum(overlayCaps).default("session"),
        days: z
          .number()
          .int()
          .min(overlayLimits.days.min, "Choose 1 to 365 days")
          .max(overlayLimits.days.max, "Choose 1 to 365 days")
          .default(7),
        // Stops for good after they've closed it this many times.
        closes: whole(overlayRuleLimits.closes, "closes")
          .nullable()
          .default(null),
        // Waits this many days after they close it.
        closeWait: whole(overlayRuleLimits.closeWait, "days")
          .nullable()
          .default(null),
        stopWhen: z.enum(overlayStops).default("sent"),
      })
      .default(() => ({ ...defaultFrequency })),
    // What a form inside does once sent: show its thank-you, close after a
    // few seconds, or go to a page.
    afterSubmit: z.enum(overlayAfterSubmits).default("success"),
    closeAfter: z
      .number()
      .int()
      .min(overlayLimits.closeAfter.min, "Choose 1 to 60 seconds")
      .max(overlayLimits.closeAfter.max, "Choose 1 to 60 seconds")
      .default(2),
    redirectTo: pagePathSchema.nullable().default(null),
    // Paused (PRD 88, part C): what opens it by itself, and its teaser,
    // stop on the live site at once, without a publish. Only Pause and
    // Resume set it, on the draft and the live copy together; an editor's
    // save keeps what's stored.
    paused: z.boolean().default(false),
    // While it's paused, whether a link to it still opens it.
    pausedLinks: z.enum(overlayPausedLinks).default("open"),
    // A teaser (PRD 88, part C): a small tab in a corner that stays after
    // it's closed without being acted on, and opens it again. Designed on
    // the root layer's `teaser` canvas, behind the editor's Teaser screen.
    teaser: z
      .object({
        on: z.boolean().default(false),
        position: z.enum(overlayTeaserPositions).default("bottom-left"),
      })
      .default({ on: false, position: "bottom-left" }),
    // A paywall (PRD 94): in place of the locked content, with a fade over
    // what's above it, or over the page as a modal that can't be closed.
    paywall: z
      .object({
        display: z.enum(["inline", "page"]).default("inline"),
        fade: z.boolean().default(true),
      })
      .default({ display: "inline", fade: true }),
    // In place (PRD 95): where on its pages it sits.
    inPlace: z
      .object({ at: z.enum(overlayInPlaceSpots).default("article") })
      .default({ at: "article" }),
  })
  .superRefine((settings, ctx) => {
    if (
      !(overlayPositions[settings.kind] as readonly string[]).includes(
        settings.position,
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["position"],
        message: `A ${overlayKindLabels[settings.kind].toLowerCase()} can't sit at the ${overlayPositionLabels[settings.position].toLowerCase()}`,
      });
    if (
      !(overlayPhoneOptions[settings.kind] as readonly string[]).includes(
        settings.phone,
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: `A ${overlayKindLabels[settings.kind].toLowerCase()} can't be a ${overlayPhoneLabels[settings.phone].toLowerCase()} on phones`,
      });
    // Escape is for keyboards and a click outside for pointers and touch;
    // without the button, an overlay needs both, and one with nothing
    // around it to click (a banner, a corner, the whole screen) can't do
    // without it.
    const outside = overlayHasOutside(settings);
    // A paywall can't be closed: it stays until the visitor has access.
    const closable =
      !isPopupKind(settings.kind) ||
      settings.closeButton ||
      (outside && settings.closeOnEscape && settings.closeOnBackdrop);
    if (!closable)
      ctx.addIssue({
        code: "custom",
        path: ["closeButton"],
        message: outside
          ? "Keep the close button, or both Escape and a click outside, so visitors can always close it"
          : "Keep the close button, so visitors can always close it",
      });
    // In place, the server draws it into the page for everyone there: only
    // which pages can decide.
    if (
      settings.kind === "inline" &&
      overlayConditionsOf(settings.audience).some(
        (condition) => condition.type !== "page",
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["audience"],
        message:
          "In place, it's part of the page for everyone who opens it: choose pages only",
      });
    if (settings.pages.show === "only" && settings.pages.include.length === 0)
      ctx.addIssue({
        code: "custom",
        path: ["pages", "include"],
        message: "Choose at least one page to show it on",
      });
    if (settings.afterSubmit === "redirect" && !settings.redirectTo)
      ctx.addIssue({
        code: "custom",
        path: ["redirectTo"],
        message: "Choose the page to go to once the form is sent",
      });
  });
export type OverlaySettings = z.infer<typeof overlaySettingsSchema>;

/**
 * Whether there's page around it to click, on every screen: a modal's or
 * slide-in's backdrop, unless it fills a phone's screen.
 */
export function overlayHasOutside({
  kind,
  phone,
}: Pick<OverlaySettings, "kind" | "phone">) {
  return (kind === "modal" || kind === "drawer") && phone !== "fullscreen";
}

/**
 * Whether it dims the page behind it: modals, slide-ins and full screen,
 * and a paywall over the page.
 */
export const overlayHasBackdrop = (kind: OverlayKind) =>
  overlayKindTraits[kind].backdrop;

/** Whether its close button can sit outside the frame's corner. */
export const overlayCloseCanSitOutside = (kind: OverlayKind) =>
  kind === "modal" || kind === "corner";

/**
 * How it behaves on a screen: a dialog that holds the page still and takes
 * focus (modal, slide-in, full screen), or a region that leaves the page
 * usable (banner, corner); and how it's laid out there.
 */
export function overlayBehaviour(settings: OverlaySettings, phone: boolean) {
  const { kind } = settings;
  // In place (PRD 95): in the page's flow, a region like any section.
  if (kind === "inline")
    return {
      layout: "inline",
      dialog: false,
      backdrop: false,
      hidden: false,
      outside: false,
    } as const;
  // A paywall (PRD 94) is in the page's flow, or an aria-modal dialog over
  // it that nothing closes.
  if (kind === "paywall") {
    const over = settings.paywall.display === "page";
    return {
      layout: over && phone ? "sheet" : over ? "card" : "inline",
      dialog: over,
      backdrop: over,
      hidden: false,
      outside: false,
    } as const;
  }
  const mode = phone ? settings.phone : "same";
  const layout =
    mode === "sheet"
      ? "sheet"
      : mode === "fullscreen" || kind === "fullscreen"
        ? "full"
        : kind === "banner"
          ? "bar"
          : kind === "drawer"
            ? "edge"
            : "card";
  // A banner or corner leaves the page usable, except as a phone's bottom
  // sheet, which covers it: there it's a dialog over a backdrop like any.
  const sheet = layout === "sheet";
  const dialog = (kind !== "banner" && kind !== "corner") || sheet;
  return {
    layout,
    /** An `aria-modal` dialog that locks scroll and traps focus. */
    dialog,
    backdrop: overlayHasBackdrop(kind) || sheet,
    /** Automatic triggers skip it on this screen. */
    hidden: mode === "hidden",
    /** A click outside it can close it here. */
    outside: dialog && kind !== "fullscreen" && layout !== "full",
  } as const;
}

/**
 * A top banner that makes room: the page moves down by its height. One
 * set to open only as the page opens has its room kept by the server's
 * HTML from the first paint, so nothing jumps (PRD 88); opened any other
 * way, the page moves down as it arrives.
 */
export const overlayPushesPage = (settings: OverlaySettings) =>
  settings.kind === "banner" &&
  settings.position === "top" &&
  settings.banner.push;

/** A new overlay's settings for its kind: opened by a link only. */
export function defaultOverlaySettings(kind: OverlayKind): OverlaySettings {
  const settings = overlaySettingsSchema.parse({
    kind,
    position: overlayPositions[kind][0],
  });
  if (kind === "drawer") return { ...settings, width: 400 };
  if (kind === "corner")
    return { ...settings, width: 360, closeOnBackdrop: false };
  if (kind === "banner" || kind === "fullscreen")
    return { ...settings, closeOnBackdrop: false };
  if (kind === "inline")
    return {
      ...settings,
      width: 720,
      closeButton: false,
      closeOnEscape: false,
      closeOnBackdrop: false,
      entrance: { ...settings.entrance, type: "none" },
      frequency: { ...settings.frequency, cap: "always", stopWhen: "never" },
    };
  if (kind === "paywall")
    return {
      ...settings,
      width: 640,
      closeButton: false,
      closeOnEscape: false,
      closeOnBackdrop: false,
      backdrop: { ...settings.backdrop, opacity: 40, blur: 4 },
      entrance: { ...settings.entrance, type: "fade" },
      frequency: { ...settings.frequency, cap: "always" },
    };
  return settings;
}

/**
 * Settings moved to another kind: its first position, phone mode and close
 * placement where the old ones don't fit, and its own width.
 */
export function overlaySettingsForKind(
  settings: OverlaySettings,
  kind: OverlayKind,
): OverlaySettings {
  if (kind === settings.kind) return settings;
  const fresh = defaultOverlaySettings(kind);
  // A paywall shares nothing with the popup kinds' opening and closing.
  if (!isPopupKind(kind) || !isPopupKind(settings.kind))
    return { ...fresh, closeLook: settings.closeLook };
  const fits = <T extends string>(options: readonly T[], value: string) =>
    (options as readonly string[]).includes(value);
  const phone = fits(overlayPhoneOptions[kind], settings.phone)
    ? settings.phone
    : fresh.phone;
  return {
    ...settings,
    kind,
    position: fits(overlayPositions[kind], settings.position)
      ? settings.position
      : fresh.position,
    phone,
    width: fresh.width,
    // A takeover has nothing outside it to click.
    closeOnBackdrop: overlayHasBackdrop(kind) && kind !== "fullscreen",
    // Without its backdrop to close it, it keeps its button.
    closeButton: overlayHasOutside({ kind, phone })
      ? settings.closeButton
      : true,
    closeLook: {
      ...settings.closeLook,
      placement: overlayCloseCanSitOutside(kind)
        ? settings.closeLook.placement
        : "inside",
    },
  };
}

/** Why an overlay's settings (its root's `overlay` prop) can't be saved, or null. */
export function overlayIssue(rootProps: Record<string, unknown> | undefined) {
  if (rootProps?.overlay === undefined) return null;
  const parsed = overlaySettingsSchema.safeParse(rootProps.overlay);
  if (parsed.success) return null;
  return parsed.error.issues[0]?.message ?? "The overlay's settings are wrong";
}

/** An overlay's settings, from its content's root; null when it has none. */
export function overlaySettingsOf(content: unknown): OverlaySettings | null {
  const root = (content as { ROOT?: { props?: { overlay?: unknown } } } | null)
    ?.ROOT;
  if (root?.props?.overlay === undefined) return null;
  const parsed = overlaySettingsSchema.safeParse(root.props.overlay);
  return parsed.success ? parsed.data : null;
}

/* In place (PRD 95) ---------------------------------------------------- */

/** The block an in-place overlay stands in on a page; the server adds it. */
export const inPlaceBlockName = "InPlaceOverlay";
/** Its node's id on the page. */
export const inPlaceNodeId = (overlayId: string) => `in-place-${overlayId}`;
// The blocks that hold a page's article: it sits after the section with one.
// A post's article is laid out from primitives, as a Stack drawn as an
// <article> (presets/post-article.ts), so that counts too.
const articleBlocks = new Set([
  "Article",
  "PostArticle",
  "CustomerStory",
  // A newsletter post's page (PRD 100), and its Post body block (PRD 156).
  "NewsletterPost",
  "PostBody",
]);

type PlaceNode = {
  type?: { resolvedName?: string };
  props?: { tag?: unknown };
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  [key: string]: unknown;
};

/**
 * A page's content with each in-place overlay's node where it sits: after
 * the top-level section holding the page's article (or at the end, when
 * there's none), or at the end of the page. Overlays keep their order.
 * The server places them: an In place node saved in the page itself (an
 * agent can write one) is left out, so none is drawn twice.
 */
export function withInPlaceOverlays<T>(
  content: T,
  placed: readonly { id: string; at: OverlayInPlaceSpot }[],
): T {
  const given = content as unknown as Record<string, PlaceNode>;
  if (!placed.length || !Array.isArray(given?.ROOT?.nodes)) return content;
  const saved = new Set(
    Object.keys(given).filter(
      (id) => given[id]?.type?.resolvedName === inPlaceBlockName,
    ),
  );
  const tree = saved.size
    ? Object.fromEntries(
        Object.entries(given)
          .filter(([id]) => !saved.has(id))
          .map(([id, node]) => [
            id,
            node.nodes?.some((child) => saved.has(child))
              ? {
                  ...node,
                  nodes: node.nodes.filter((child) => !saved.has(child)),
                }
              : node,
          ]),
      )
    : given;
  const root = tree.ROOT;
  if (!root || !Array.isArray(root.nodes)) return content;
  const holdsArticle = (id: string, depth = 0): boolean => {
    const node = tree[id];
    if (!node || depth > 40) return false;
    if (articleBlocks.has(node.type?.resolvedName ?? "")) return true;
    if (node.props?.tag === "article") return true;
    return [
      ...(node.nodes ?? []),
      ...Object.values(node.linkedNodes ?? {}),
    ].some((child) => holdsArticle(child, depth + 1));
  };
  const articleAt = root.nodes.findIndex((id) => holdsArticle(id));
  const after = new Map<number, string[]>();
  const out: Record<string, unknown> = { ...tree };
  for (const { id, at } of placed) {
    const node = inPlaceNodeId(id);
    if (out[node]) continue;
    const index =
      at === "article" && articleAt >= 0 ? articleAt : root.nodes.length - 1;
    after.set(index, [...(after.get(index) ?? []), node]);
    out[node] = {
      type: { resolvedName: inPlaceBlockName },
      isCanvas: false,
      props: { overlay: id },
      displayName: "In place",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    };
  }
  const nodes = [...(after.get(-1) ?? [])];
  root.nodes.forEach((id, index) => {
    nodes.push(id, ...(after.get(index) ?? []));
  });
  out.ROOT = { ...root, nodes };
  return out as T;
}

/** The pages and folders an overlay's settings name. */
export function overlayTargets(settings: OverlaySettings) {
  const named = overlayConditionsOf(settings.audience).flatMap((condition) =>
    condition.type === "page" && condition.op === "is" ? condition.values : [],
  );
  return [
    ...new Set([
      ...(settings.pages.show === "only" ? settings.pages.include : []),
      ...settings.pages.exclude,
      ...named,
    ]),
  ];
}

/** Whether a page ("/pricing") or folder ("/blog/*") target covers a page's slug. */
export function overlayTargetCovers(target: string, slug: string) {
  return overlayPathCovers(target, pagePath(slug));
}

/**
 * Whether an overlay names an address the site's own pages don't answer,
 * like a doc or an answer (PRD 106): a page or folder in that address's
 * own first folder, in its page list or in a page condition of its rule
 * (not an "is not"). "/docs/*" names /docs/forms; "/*" and every page
 * don't. Only an overlay that names one is drawn there, so a site's own
 * overlays, and the forms in them, reach its docs and answers only once
 * someone sends them there.
 */
export function overlayNamesAddress(settings: OverlaySettings, slug: string) {
  const path = pagePath(slug);
  const folder = (value: string) =>
    value.toLowerCase().replace(/^\/+/, "").split("/")[0] ?? "";
  const own = folder(path);
  const names = (value: string) => own !== "" && folder(value) === own;
  const listed =
    settings.pages.show === "only" &&
    settings.pages.include.some(
      (target) => names(target) && overlayTargetCovers(target, slug),
    );
  return (
    listed ||
    overlayConditionsOf(settings.audience).some(
      (condition) =>
        condition.type === "page" &&
        !condition.not &&
        condition.values.some(names) &&
        overlayPageMatches(condition, path),
    )
  );
}

/**
 * Whether an overlay's automatic triggers may run on the page with this
 * slug, from its address alone: never the header, footer, not-found page
 * or another overlay; never a page its rule (or, before PRD 88 part B, its
 * page lists) leaves out. A popup that interrupts (all but the banner)
 * leaves the pages where buyers decide (`overlayQuietSlugs`) be, unless
 * it was made for them: its page list or its rule names the page (the
 * Pricing nudge starter's "page is /pricing"). The rule's other conditions
 * decide in the browser.
 */
export function overlayShowsOn(settings: OverlaySettings, slug: string) {
  if (isPartSlug(slug) || slug === notFoundSlug) return false;
  const covered = (targets: string[]) =>
    targets.some((target) => overlayTargetCovers(target, slug));
  if (covered(settings.pages.exclude)) return false;
  const listed =
    settings.pages.show === "only" && covered(settings.pages.include);
  if (settings.pages.show === "only" && !listed) return false;
  const path = pagePath(slug);
  if (
    overlayInterrupts(settings.kind) &&
    overlayQuietSlugs.includes(slug) &&
    !listed &&
    !overlayRuleNamesPage(settings.audience, path)
  )
    return false;
  return overlayRuleOnPage(settings.audience, path) !== false;
}

/**
 * Pages where buyers decide: the pricing page. An overlay that interrupts
 * opens there only from a link, or when it's made for the page.
 */
export const overlayQuietSlugs: readonly string[] = ["pricing"];

/** Whether a rule names the page: a page condition, not "is not", that matches it. */
function overlayRuleNamesPage(audience: OverlayAudience, path: string) {
  return overlayConditionsOf(audience).some(
    (condition) =>
      condition.type === "page" &&
      !condition.not &&
      overlayPageMatches(condition, path),
  );
}

/** Whether anything but a link or a click shows it. */
export function overlayHasAutoTrigger({ triggers }: OverlaySettings) {
  return (
    triggers.load ||
    triggers.exitIntent ||
    triggers.delay !== null ||
    triggers.scroll !== null ||
    triggers.view !== null ||
    triggers.idle !== null ||
    triggers.visitPages !== null ||
    triggers.siteTime !== null ||
    triggers.afterForm !== null ||
    triggers.countries.length > 0
  );
}

/**
 * Whether a page needs it on hand: something there opens it by itself, or
 * a click on a layer with its anchor id does.
 */
export const overlayHasPageTrigger = (settings: OverlaySettings) =>
  overlayHasAutoTrigger(settings) || settings.triggers.click !== null;

/**
 * Whether the page opening is all that opens it by itself: a top banner
 * that makes room keeps its room from the first paint only then.
 */
export function overlayOpensOnlyOnLoad({ triggers }: OverlaySettings) {
  return (
    triggers.load &&
    !triggers.exitIntent &&
    triggers.delay === null &&
    triggers.scroll === null &&
    triggers.view === null &&
    triggers.idle === null &&
    triggers.visitPages === null &&
    triggers.siteTime === null &&
    triggers.afterForm === null &&
    triggers.countries.length === 0
  );
}

/**
 * Whether it opens as the page loads: asked to, or (before PRD 88 part B)
 * shown only in some countries with nothing else to open it.
 */
export function overlayOpensOnLoad({ triggers }: OverlaySettings) {
  if (triggers.load) return true;
  return (
    triggers.countries.length > 0 &&
    !triggers.exitIntent &&
    triggers.delay === null &&
    triggers.scroll === null &&
    triggers.view === null &&
    triggers.idle === null &&
    triggers.visitPages === null &&
    triggers.siteTime === null &&
    triggers.afterForm === null
  );
}

/**
 * Settings from before PRD 88 part B, with their page lists and countries
 * moved into the rule ("Who sees it"), as the editor shows them. Settings
 * already in the rule come back as they are.
 */
export function overlayUpgradeSettings(
  settings: OverlaySettings,
): OverlaySettings {
  const { pages, triggers } = settings;
  const include = pages.show === "only" ? pages.include : [];
  if (!include.length && !pages.exclude.length && !triggers.countries.length)
    return settings;
  const extra: OverlayCondition[] = [];
  if (include.length)
    extra.push({ type: "page", op: "is", not: false, values: include });
  if (pages.exclude.length)
    extra.push({ type: "page", op: "is", not: true, values: pages.exclude });
  if (triggers.countries.length)
    extra.push({ type: "country", not: false, values: triggers.countries });
  const audience: OverlayAudience =
    settings.audience.match === "all" || !settings.audience.conditions.length
      ? {
          match: "all",
          conditions: [...extra, ...settings.audience.conditions],
        }
      : {
          match: "all",
          conditions: [
            ...extra,
            {
              type: "group",
              match: "any",
              conditions: overlayConditionsOf(settings.audience),
            },
          ],
        };
  if (audience.conditions.length > overlayRuleLimits.conditions)
    return settings;
  return {
    ...settings,
    audience,
    pages: { show: "all", include: [], exclude: [] },
    triggers: {
      ...triggers,
      load: overlayOpensOnLoad(settings),
      countries: [],
    },
  };
}

/**
 * Whether an automatic trigger may show it now, given when this browser
 * last showed it (null: never) and whether it did in this visit. A click
 * on a link always opens it.
 */
export function overlayDue(
  frequency: OverlaySettings["frequency"],
  last: { at: number | null; thisVisit: boolean },
  now: number,
) {
  switch (frequency.cap) {
    case "always":
      return true;
    case "session":
      return !last.thisVisit;
    case "once":
      return last.at === null;
    case "days":
      return last.at === null || now - last.at >= frequency.days * 86_400_000;
  }
}

/**
 * A pointer leaving the window through its top edge, towards the tabs or
 * the address bar: a `mouseout` with nowhere to go, at the very top.
 */
export function isExitIntent(event: {
  clientY: number;
  relatedTarget: unknown;
}) {
  return event.relatedTarget === null && event.clientY <= 10;
}

/**
 * Heading to leave on a phone, where there's no pointer to leave by: a
 * quick flick back up (a quarter of the screen within 400ms) once they've
 * read a third of the page. Coming back to the tab after a while away
 * counts too (`isTabReturnExitIntent`; the runtime listens for that).
 */
export function isPhoneExitIntent({
  deepest,
  from,
  to,
  ms,
  viewport,
}: {
  /** The furthest they've scrolled, in percent. */
  deepest: number;
  from: number;
  to: number;
  ms: number;
  viewport: number;
}) {
  return deepest >= 33 && from - to >= viewport * 0.25 && ms <= 400;
}

/**
 * How long a visitor has to be away from the tab for coming back to count
 * as heading to leave: a quick look elsewhere (copying a one-time code,
 * say) doesn't.
 */
export const overlayTabAwayMs = 10_000;
export const isTabReturnExitIntent = (awayMs: number) =>
  awayMs >= overlayTabAwayMs;

/** What opened an overlay; sent with overlay_shown as its trigger. */
export const overlayShowTriggers = [
  "click",
  "address",
  "api",
  "anchor",
  "load",
  "exit",
  "delay",
  "scroll",
  "view",
  "idle",
  "pages",
  "time",
  "form",
  "country",
  "preview",
  // Its teaser, clicked (PRD 88, part C).
  "teaser",
  // In place on the page, scrolled into view (PRD 95).
  "place",
] as const;
export type OverlayShowTrigger = (typeof overlayShowTriggers)[number];
/**
 * Opens it whatever its rule, how often it shows and quiet time: a link
 * to it, its address, the developer call, a click on its anchor layer.
 */
export const isExplicitOverlayTrigger = (trigger: OverlayShowTrigger) =>
  trigger === "click" ||
  trigger === "address" ||
  trigger === "api" ||
  trigger === "anchor" ||
  trigger === "preview" ||
  trigger === "teaser";

/** How far down the page a visitor has scrolled, in percent; 100 when it can't scroll. */
export function scrolledPercent(
  scrollY: number,
  viewport: number,
  height: number,
) {
  const room = height - viewport;
  if (room <= 0) return 100;
  return Math.min(100, Math.max(0, (scrollY / room) * 100));
}

/** A short line saying what shows an overlay, for lists. */
export function overlayTriggerSummary(settings: OverlaySettings) {
  if (settings.kind === "inline")
    return overlayInPlaceSpotLabels[settings.inPlace.at];
  if (settings.kind === "paywall") return "Where a lock asks for it";
  const { triggers } = settings;
  const parts: string[] = [];
  if (overlayOpensOnLoad(settings)) parts.push("On load");
  if (triggers.exitIntent) parts.push("On exit");
  if (triggers.delay !== null) parts.push(`After ${triggers.delay}s`);
  if (triggers.scroll !== null) parts.push(`At ${triggers.scroll}% scroll`);
  if (triggers.view !== null) parts.push(`At #${triggers.view}`);
  if (triggers.idle !== null) parts.push(`Idle ${triggers.idle}s`);
  if (triggers.visitPages !== null) parts.push(`Page ${triggers.visitPages}`);
  if (triggers.siteTime !== null) parts.push(`${triggers.siteTime}s on site`);
  if (triggers.afterForm !== null) parts.push("After a form");
  if (triggers.click !== null) parts.push(`Click #${triggers.click}`);
  if (triggers.countries.length > 0)
    parts.push(
      triggers.countries.length === 1
        ? `In ${countryName(triggers.countries[0] ?? "")}`
        : `In ${triggers.countries.length} countries`,
    );
  return parts.length ? parts.join(" · ") : "Link only";
}

/* Admin and the public site ------------------------------------------- */

/**
 * What an overlay is for: the gallery's starters by it, and Admin →
 * Overlays' list by what one asks of visitors (PRD 88, part C).
 */
export const overlayGoals = [
  "list",
  "announce",
  "convert",
  "ask",
  // Refer a friend, follow along (PRD 95): the gallery's only.
  "engage",
  // Free delivery, back in stock, cart reminder (PRD 95, part C): the
  // gallery's only.
  "shop",
] as const;
export type OverlayGoal = (typeof overlayGoals)[number];
export const overlayGoalLabels: Record<OverlayGoal, string> = {
  list: "Grow your list",
  announce: "Announce",
  convert: "Convert",
  ask: "Ask",
  engage: "Engage",
  shop: "Sell in the store",
};

const tally = z.number().int().nonnegative();

export const overlaySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  status: z.enum(["draft", "published"]),
  hasUnpublishedChanges: z.boolean(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  // The draft's settings; null when they're missing or broken. Pause and
  // Resume set `paused` on the draft and the live copy together.
  settings: overlaySettingsSchema.nullable(),
  // When its draft is set to publish (PRD 81, part B), else null.
  scheduledAt: z.string().nullable().default(null),
  // What it asks of visitors (PRD 88, part C): an email, other answers,
  // a click to a page, or nothing (it tells them something).
  goal: z.enum(overlayGoals).default("announce"),
  // Its last 7 days on the live site, counted as Admin → Analytics does.
  week: z
    .object({ shows: tally, conversions: tally })
    .default({ shows: 0, conversions: 0 }),
});
export type OverlaySummary = z.infer<typeof overlaySummarySchema>;

/** Live, Draft, Scheduled or Paused, as Admin → Overlays shows it. */
export const overlayStatuses = [
  "live",
  "draft",
  "scheduled",
  "paused",
] as const;
export type OverlayStatus = (typeof overlayStatuses)[number];
export const overlayStatusLabels: Record<OverlayStatus, string> = {
  live: "Live",
  draft: "Draft",
  scheduled: "Scheduled",
  paused: "Paused",
};
export function overlayStatusOf(
  overlay: Pick<OverlaySummary, "status" | "settings" | "scheduledAt">,
): OverlayStatus {
  if (overlay.status === "published")
    return overlay.settings?.paused ? "paused" : "live";
  return overlay.scheduledAt ? "scheduled" : "draft";
}

/** Conversions per show, 0 with none shown. */
export const overlayRate = (shows: number, conversions: number) =>
  shows ? conversions / shows : 0;

/** How Admin → Overlays sorts its cards; priority is the order set there. */
export const overlaySorts = [
  "priority",
  "edited",
  "shows",
  "rate",
  "name",
] as const;
export type OverlaySort = (typeof overlaySorts)[number];
export const overlaySortLabels: Record<OverlaySort, string> = {
  priority: "Priority",
  edited: "Last edited",
  shows: "Most shown",
  rate: "Best rate",
  name: "Name",
};

/** A card's filters and sort, as its address holds them. */
export type OverlayListFilter = {
  status?: OverlayStatus;
  kind?: OverlayKind;
  goal?: OverlayGoal;
  q?: string;
  sort?: OverlaySort;
};
/** The overlays a filter keeps, in its sort's order. */
export function filterOverlays(
  overlays: OverlaySummary[],
  { status, kind, goal, q, sort = "priority" }: OverlayListFilter,
) {
  const term = q?.trim().toLowerCase() ?? "";
  const kept = overlays.filter(
    (overlay) =>
      (!status || overlayStatusOf(overlay) === status) &&
      (!kind || overlay.settings?.kind === kind) &&
      (!goal || overlay.goal === goal) &&
      (!term ||
        overlay.title.toLowerCase().includes(term) ||
        overlay.name.includes(term)),
  );
  const rate = (overlay: OverlaySummary) =>
    overlayRate(overlay.week.shows, overlay.week.conversions);
  const by: Record<
    OverlaySort,
    (a: OverlaySummary, b: OverlaySummary) => number
  > = {
    priority: () => 0,
    edited: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    shows: (a, b) => b.week.shows - a.week.shows,
    rate: (a, b) => rate(b) - rate(a) || b.week.shows - a.week.shows,
    name: (a, b) => a.title.localeCompare(b.title),
  };
  return [...kept].sort(by[sort]);
}

/**
 * The goal an overlay's content shows: a form asking for an email grows
 * the list, another form asks, a link to elsewhere converts, and nothing
 * to act on announces. `emailForms` are the ids of forms with an email field.
 */
export function overlayGoalOf(
  content: unknown,
  emailForms: ReadonlySet<string>,
): OverlayGoal {
  let form: string | null = null;
  let link = false;
  for (const node of Object.values(
    (content ?? {}) as Record<string, unknown>,
  )) {
    const each = node as {
      type?: { resolvedName?: string };
      props?: { formId?: unknown; href?: unknown };
    } | null;
    if (each?.type?.resolvedName === "Form") {
      const id = each.props?.formId;
      if (typeof id === "string" && id && (form === null || emailForms.has(id)))
        form = id;
    }
    const href = each?.props?.href;
    if (
      typeof href === "string" &&
      href &&
      href !== overlayCloseHref &&
      !overlayNameFromHref(href)
    )
      link = true;
  }
  if (form !== null) return emailForms.has(form) ? "list" : "ask";
  return link ? "convert" : "announce";
}

/** The pages and parts that link to an overlay, for Change the link name. */
/**
 * A page test or an audience's content that links to an overlay (PRD 88,
 * part C). Visitors see these with no publish step, so Change the link
 * name rewrites them at once.
 */
export const overlayLinkedElsewhereSchema = z.object({
  // The test's id, or the page's for an audience's content.
  id: z.string(),
  kind: z.enum(["test", "audience"]),
  // "Hero test on Pricing", or "Pricing: Variant B for Phone".
  title: z.string(),
});
export type OverlayLinkedElsewhere = z.infer<
  typeof overlayLinkedElsewhereSchema
>;
export const overlayLinkersSchema = z.object({
  elsewhere: z.array(overlayLinkedElsewhereSchema),
  pages: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      // Its address, or null for the header, footer or another overlay.
      path: z.string().nullable(),
      // Where the link is: the draft, the live page, or both.
      draft: z.boolean(),
      live: z.boolean(),
    }),
  ),
});
export type OverlayLinkers = z.infer<typeof overlayLinkersSchema>;

export const overlayRenameInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Choose a link name")
    .max(60, "Keep the link name to 60 characters")
    .regex(
      nameRule,
      "Use lowercase letters, numbers and single hyphens, like spring-sale",
    ),
});
export type OverlayRenameInput = z.infer<typeof overlayRenameInputSchema>;
export const overlayRenameResultSchema = z.object({
  overlay: overlaySummarySchema,
  // The drafts whose links now open it by its new name.
  rewritten: z.array(z.object({ id: z.string(), title: z.string() })),
  // Those of them that are live: their visitors' links still use the old
  // name until they're published.
  publish: z.array(z.object({ id: z.string(), title: z.string() })),
  // Page tests and audiences' content, which use the new name at once.
  relinked: z.array(overlayLinkedElsewhereSchema),
});
export type OverlayRenameResult = z.infer<typeof overlayRenameResultSchema>;

export const overlayPauseInputSchema = z.strictObject({
  // Whether a link to it still opens it while it's paused.
  links: z.enum(overlayPausedLinks).default("open"),
});
export type OverlayPauseInput = z.input<typeof overlayPauseInputSchema>;

/**
 * Content with the paused state given, on its root's settings: Pause and
 * Resume's patch, and what an editor's save is given back so a stale
 * editor can't undo a pause. Content without settings comes back as it is.
 */
export function overlayWithPause<T>(
  content: T,
  pause: { paused: boolean; pausedLinks: OverlayPausedLinks },
): T {
  const tree = content as Record<string, { props?: Record<string, unknown> }>;
  const root = tree?.ROOT;
  const settings = root?.props?.overlay;
  if (!root || !settings || typeof settings !== "object") return content;
  return {
    ...tree,
    ROOT: {
      ...root,
      props: {
        ...root.props,
        overlay: {
          ...(settings as Record<string, unknown>),
          paused: pause.paused,
          pausedLinks: pause.pausedLinks,
        },
      },
    },
  } as T;
}

/* Results (PRD 88, part C) ----------------------------------------------- */

/** How a visitor closed it, as overlay_closed says. */
export const overlayCloseHows = [
  "button",
  "escape",
  "backdrop",
  "link",
  "form",
] as const;
export type OverlayCloseHow = (typeof overlayCloseHows)[number];
export const overlayCloseHowLabels: Record<OverlayCloseHow, string> = {
  button: "Close button",
  escape: "Escape key",
  backdrop: "A click outside",
  link: "A link inside it, or another overlay",
  form: "Sent its form",
};
export const overlayTriggerLabels: Record<OverlayShowTrigger, string> = {
  click: "A link to it",
  address: "Its address",
  api: "The developer call",
  anchor: "A click on its layer",
  load: "The page opening",
  exit: "Heading to leave",
  delay: "A delay",
  scroll: "Scrolling",
  view: "A section in view",
  idle: "Idling",
  pages: "The visit's pages",
  time: "Time on the site",
  form: "A form sent",
  country: "Country (before rules)",
  preview: "Preview",
  teaser: "Its teaser",
  place: "In place on the page",
};

const split = z.object({
  // The trigger, page, device or source; null when the event didn't say
  // (shown before it was recorded).
  key: z.string().nullable(),
  shows: tally,
  conversions: tally,
});
export const overlayResultsSchema = z.object({
  id: z.string(),
  title: z.string(),
  name: z.string(),
  days: z.number().int(),
  totals: z.object({
    shows: tally,
    closes: tally,
    conversions: tally,
    rate: z.number(),
  }),
  daily: z.array(
    z.object({
      day: z.string(),
      shows: tally,
      closes: tally,
      conversions: tally,
    }),
  ),
  triggers: z.array(split),
  pages: z.array(split),
  devices: z.array(split),
  sources: z.array(split),
  closes: z.array(z.object({ how: z.string().nullable(), closes: tally })),
  // The forms in its draft, for its answers.
  forms: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type OverlayResults = z.infer<typeof overlayResultsSchema>;

/**
 * The results as CSV for the results page's export: a row a day and the
 * total, then a row for each trigger, page, device, source and way it was
 * closed. Blank where a count doesn't apply. Pages, sources, devices,
 * triggers and ways of closing come from visitors' events, so `toCsv`
 * defuses formulas (a leading =, +, -, @, tab or carriage return) and
 * quotes line breaks.
 */
export function overlayResultsCsv(results: OverlayResults) {
  const rate = (shows: number, conversions: number) =>
    (overlayRate(shows, conversions) * 100).toFixed(1);
  const key = (value: string | null) => value ?? "(unknown)";
  const split = (name: string, rows: OverlayResults["triggers"]) =>
    rows.map((row) => [
      name,
      key(row.key),
      row.shows,
      "",
      row.conversions,
      rate(row.shows, row.conversions),
    ]);
  const rows: (string | number)[][] = [
    ["Split", "Value", "Shows", "Closes", "Conversions", "Conversion rate %"],
    ...results.daily.map((day) => [
      "Day",
      day.day,
      day.shows,
      day.closes,
      day.conversions,
      rate(day.shows, day.conversions),
    ]),
    [
      "Total",
      `Last ${results.days} days`,
      results.totals.shows,
      results.totals.closes,
      results.totals.conversions,
      rate(results.totals.shows, results.totals.conversions),
    ],
    ...split("Trigger", results.triggers),
    ...split("Page", results.pages),
    ...split("Device", results.devices),
    ...split("Source", results.sources),
    ...results.closes.map((row) => [
      "Closed by",
      key(row.how),
      "",
      row.closes,
      "",
      "",
    ]),
  ];
  return `${toCsv(rows)}\r\n`;
}

/** What Test it made: a draft split test of its content (PRD 88, part C). */
export const overlayTestResultSchema = z.object({
  experiment: z.object({ id: z.string(), name: z.string() }),
});
export type OverlayTestResult = z.infer<typeof overlayTestResultSchema>;

/* Teasers (PRD 88, part C) ----------------------------------------------- */

type TreeNode = {
  type?: unknown;
  props?: Record<string, unknown>;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  parent?: string | null;
};

/**
 * An overlay's teaser as content of its own: the root layer with the
 * teaser canvas as its one child, for drawing in the teaser's tab. Null
 * when the overlay has no teaser canvas.
 */
export function overlayTeaserContent<T extends Record<string, unknown>>(
  content: T,
): T | null {
  const tree = content as unknown as Record<string, TreeNode>;
  const root = tree.ROOT;
  const id = root?.linkedNodes?.[overlayTeaserSlot];
  if (!root || !id || !tree[id]) return null;
  const out: Record<string, TreeNode> = {};
  const walk = (each: string) => {
    const node = tree[each];
    if (!node || out[each]) return;
    out[each] = node;
    for (const child of node.nodes ?? []) walk(child);
    for (const child of Object.values(node.linkedNodes ?? {})) walk(child);
  };
  walk(id);
  out[id] = { ...(tree[id] as TreeNode), parent: "ROOT" };
  out.ROOT = {
    ...root,
    // The tab is its own box: the frame's fill and styles stay with the
    // overlay.
    props: { ...root.props, background: "transparent", style: undefined },
    nodes: [id],
    linkedNodes: {},
  };
  return out as unknown as T;
}

/** The words on a teaser, for its button's name; empty with none. */
export function overlayTeaserText(content: unknown) {
  const teaser = overlayTeaserContent(
    (content ?? {}) as Record<string, unknown>,
  );
  if (!teaser) return "";
  return Object.values(teaser as Record<string, TreeNode>)
    .flatMap((node) =>
      [node.props?.text, node.props?.label].filter(
        (value): value is string => typeof value === "string",
      ),
    )
    .join(" ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}
export const overlayListSchema = z.object({
  overlays: z.array(overlaySummarySchema),
});
export type OverlayList = z.infer<typeof overlayListSchema>;

/**
 * The gallery's starters, in its order: by goal, then the blanks
 * (overlay-starters.ts and its folder have their layers and copy).
 */
export const overlayStarters = [
  // Grow your list
  "newsletter",
  "lead-magnet",
  "discount",
  "content-upgrade",
  "before-you-go",
  "waitlist",
  "webinar",
  "two-step",
  "sticky-signup",
  // For visitors on a newsletter referral link (PRD 100, part B).
  "sent-by-a-friend",
  // Ask your visitors
  "nps",
  "heard-about",
  "feedback",
  "what-brings-you",
  "csat",
  "page-helpful",
  "what-stopped-you",
  "pricing-clarity",
  "describes-you",
  "build-next",
  "pmf",
  // Convert
  "book-demo",
  "pricing-nudge",
  "exit-offer",
  "bottom-bar",
  "start-free",
  "social-proof",
  "plan-quiz",
  "switching",
  "talk-to-human",
  "limited-offer",
  "pick-up",
  "paywall-keep-reading",
  "paywall-members",
  "paywall-upgrade",
  "paywall-free-account",
  "paywall-free-with-email",
  // Announce
  "launch",
  "top-bar",
  "new-feature",
  "whats-new",
  "event-countdown-bar",
  "maintenance",
  "holiday-hours",
  "hiring",
  "launch-day",
  // Engage
  "refer-friend",
  "follow-along",
  // Sell in the store (PRD 95, part C)
  "free-delivery",
  "cart-reminder",
  "back-in-stock",
  "first-order",
  // Start blank
  "blank-modal",
  "blank-drawer",
  "blank-banner",
  "blank-fullscreen",
  "blank-corner",
  "blank-inline",
] as const;
export type OverlayStarter = (typeof overlayStarters)[number];
export const overlayCreateSchema = z.strictObject(
  {
    starter: z.enum(overlayStarters).default("blank-modal"),
    // Without one it takes the starter's, numbered when that's taken
    // ("Newsletter signup 2").
    title: z.string().trim().min(1, "Name the overlay").max(200).optional(),
    // The form a starter with one shows; without one, a draft form is made
    // for it, named after the overlay.
    formId: z.string().min(1).max(200).optional(),
  },
  {
    // The old body ({ title, kind }) made a blank modal whatever the kind:
    // refused, with what to send instead.
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `An overlay doesn't take ${issue.keys.map((key) => `"${key}"`).join(", ")}. Start it from a starter instead: { "starter": "blank-banner" }, for example.`
        : undefined,
  },
);
export type OverlayCreate = z.input<typeof overlayCreateSchema>;

/** A title no other overlay has: "Newsletter signup", then "Newsletter signup 2". */
export function overlayTitleFor(base: string, taken: Iterable<string>) {
  const used = new Set([...taken].map((title) => title.trim().toLowerCase()));
  for (let n = 1; ; n++) {
    const title = n === 1 ? base : `${base} ${n}`;
    if (!used.has(title.toLowerCase())) return title;
  }
}

/* Publishing ----------------------------------------------------------- */

/** What the publish checks know from the server (`GET …/checks`). */
export const overlayChecksSchema = z.object({
  // A published page, part or overlay links to it.
  linked: z.boolean(),
  // "Show on" and "Not on" targets with no page there any more.
  missingTargets: z.array(z.string()),
  // The forms its Form blocks show; "missing" when one was deleted.
  forms: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      status: z.enum(["draft", "live", "closed", "missing"]),
      // It emails a download that isn't chosen yet (PRD 95): it can't go
      // live until it is.
      unchosenDownload: z.boolean().optional(),
    }),
  ),
  // Whether the site reads a country header (Site settings → Countries):
  // without one no visitor's country is known.
  countryHeader: z.boolean().optional(),
});
export type OverlayChecks = z.infer<typeof overlayChecksSchema>;

/** The settings' parts, as the editor's Overlay tab groups them. */
export const overlaySections = [
  "design",
  "opens",
  "who",
  "often",
  "after",
  "teaser",
] as const;
export type OverlaySection = (typeof overlaySections)[number];
export const overlaySectionLabels: Record<OverlaySection, string> = {
  design: "Design",
  opens: "Opens when",
  who: "Who sees it",
  often: "How often",
  after: "After sending",
  teaser: "Teaser",
};

export type OverlayProblem = {
  code:
    | "unreachable"
    | "target-missing"
    | "form-draft"
    | "form-closed"
    | "form-missing"
    | "banner-tall"
    | "country-unknown"
    | "placeholder"
    | "link-missing"
    | "countdown-unset"
    | "code-unset";
  message: string;
  /** Where in the Overlay tab it's fixed, when it's a setting. */
  section: OverlaySection | null;
  /** The form it's about, for a form's problem. */
  formId?: string;
};

/**
 * What the forms on a page or overlay say before it goes live: a draft
 * can't take answers yet, and a deleted one leaves its block empty. A
 * closed one shows its closed message, which an overlay warns of: one
 * that shows itself to ask for answers would ask for none.
 */
export function formPublishProblems(
  forms: OverlayChecks["forms"],
  { closed = false }: { closed?: boolean } = {},
): OverlayProblem[] {
  const problems: OverlayProblem[] = [];
  for (const form of forms)
    if (form.status === "draft")
      problems.push({
        code: "form-draft",
        section: null,
        formId: form.id,
        message: form.unchosenDownload
          ? `The form “${form.name}” is a draft, and emails a download that isn't chosen yet. Choose it in the form's Connect tab, then it can go live.`
          : `The form “${form.name}” is a draft, so it can't take answers yet.`,
      });
    else if (form.status === "closed" && closed)
      problems.push({
        code: "form-closed",
        section: null,
        formId: form.id,
        message: `The form “${form.name}” is closed: visitors see its closed message.`,
      });
    else if (form.status === "missing")
      problems.push({
        code: "form-missing",
        section: null,
        formId: form.id,
        message:
          "A Form block's form was deleted: choose another, or remove the block.",
      });
  return problems;
}

/**
 * Whether publishing it should measure the banner on a phone: a banner
 * that shows there, as a bar.
 */
export const overlayMeasuresOnPhone = (settings: OverlaySettings) =>
  settings.kind === "banner" && settings.phone !== "hidden";

/**
 * What a starter left for the admin to fill in (PRD 95): words in braces
 * like {code}, which visitors would read as they are; buttons with no
 * link, which go nowhere; a countdown with no time, which shows
 * nothing (and never stops the overlay); and a Discount code with no code
 * chosen, which keeps the overlay off the site (PRD 95, part C).
 */
function fillInProblems(content: PageContent | undefined, paywall: boolean) {
  if (!content) return [];
  const problems: OverlayProblem[] = [];
  const words = overlayPlaceholdersIn(content, { paywall });
  if (words.length)
    problems.push({
      code: "placeholder",
      section: null,
      message: `Its words still say ${and(words)}. Fill ${words.length === 1 ? "it" : "them"} in, or visitors read ${words.length === 1 ? "it" : "them"} as written.`,
    });
  const buttons = overlayUnlinkedButtons(content);
  if (buttons.length)
    problems.push({
      code: "link-missing",
      section: null,
      message: `${and(buttons.map((label) => `“${label}”`))} ${buttons.length === 1 ? "has" : "have"} no link yet: add ${buttons.length === 1 ? "one" : "them"} in the button's settings, or a click goes nowhere.`,
    });
  const countdowns = overlayUntimedCountdowns(content);
  if (countdowns)
    problems.push({
      code: "countdown-unset",
      section: null,
      message: `${countdowns === 1 ? "Its countdown has" : `${countdowns} countdowns have`} no time to count to yet: pick one in the countdown's settings, or it shows nothing.`,
    });
  if (hasUnchosenDiscountCode(content))
    problems.push({
      code: "code-unset",
      section: null,
      message:
        "Its Discount code has no code chosen yet: choose one from Store → Discounts in its settings, or visitors never see this overlay.",
    });
  return problems;
}

/**
 * What to check before an overlay goes live. They're warnings: settings
 * that can't work (no way to close it) are refused when saved instead.
 * `bannerHeight` is a banner's height on a phone, measured off screen at
 * a phone's width; `content` is its draft's layers, for words in braces
 * still to fill in.
 */
export function overlayPublishProblems(
  settings: OverlaySettings,
  checks: OverlayChecks,
  bannerHeight?: number | null,
  content?: PageContent,
): OverlayProblem[] {
  const problems: OverlayProblem[] = [];
  // A paywall shows where a lock asks for it, not by triggers or links.
  if (settings.kind === "paywall")
    return [
      ...fillInProblems(content, true),
      ...formPublishProblems(checks.forms, { closed: true }),
    ];
  problems.push(...fillInProblems(content, false));
  // In place, its pages show it, not a trigger or a link. Its rule takes
  // page conditions only and it's no banner, so the country and phone
  // checks below can't fire for it either.
  if (
    settings.kind !== "inline" &&
    !overlayHasAutoTrigger(settings) &&
    !checks.linked
  )
    problems.push({
      code: "unreachable",
      section: "opens",
      message:
        "Nothing opens it yet: it has no trigger, and no published page links to it.",
    });
  for (const target of checks.missingTargets)
    problems.push({
      code: "target-missing",
      section: "who",
      message: `${target.endsWith("/*") ? `${target.slice(0, -2)} has no pages` : `${target} isn't a page`} any more, so it never shows there.`,
    });
  if (
    checks.countryHeader === false &&
    overlayConditionsOf(overlayUpgradeSettings(settings).audience).some(
      (condition) => condition.type === "country",
    )
  )
    problems.push({
      code: "country-unknown",
      section: "who",
      message:
        "Its rule asks for a country, but this site reads no country header, so no visitor's country is known and that condition never matches, turned round or not. Set one in Site settings → Countries.",
    });
  problems.push(...formPublishProblems(checks.forms, { closed: true }));
  if (
    overlayMeasuresOnPhone(settings) &&
    bannerHeight != null &&
    bannerHeight > overlayPhoneScreen.height / 3
  )
    problems.push({
      code: "banner-tall",
      section: "design",
      message: `On phones it's ${Math.round(bannerHeight)}px tall, over a third of the screen. Shorten its copy, or hide it on phones.`,
    });
  return problems;
}

/* Plain words, for the Overlay tab and the list ------------------------ */

const and = (parts: string[], word = "and") =>
  parts.length <= 1
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} ${word} ${parts.at(-1)}`;

/** "A modal in the centre, a bottom sheet on phones". */
export function overlayDesignSummary(settings: OverlaySettings) {
  if (settings.kind === "inline")
    return `In place, ${overlayInPlaceSpotLabels[settings.inPlace.at].toLowerCase()}`;
  if (settings.kind === "paywall")
    return settings.paywall.display === "page"
      ? "A paywall over the page, which faded behind it"
      : settings.paywall.fade
        ? "A paywall in place of what's locked, fading what's above it"
        : "A paywall in place of what's locked";
  const kind = overlayKindLabels[settings.kind].toLowerCase();
  const where =
    settings.kind === "fullscreen"
      ? "over the whole screen"
      : settings.kind === "modal" && settings.position === "center"
        ? "in the centre"
        : `at the ${overlayPositionLabels[settings.position].toLowerCase()}`;
  const phone =
    settings.phone === "same"
      ? ""
      : settings.phone === "hidden"
        ? ", not on phones"
        : `, ${settings.phone === "sheet" ? "a bottom sheet" : "full screen"} on phones`;
  return `${kind === "slide-in" ? "A slide-in" : `A ${kind}`} ${where}${phone}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Opens when someone heads to leave, or after 8 seconds". */
export function overlayOpensSummary(settings: OverlaySettings) {
  if (settings.kind === "inline")
    return "Part of the page, for everyone on the pages it's set to show on";
  if (!isPopupKind(settings.kind))
    return "Shows where a lock asks for it, to visitors without access";
  const { triggers } = settings;
  const parts: string[] = [];
  if (overlayOpensOnLoad(settings)) parts.push("as the page opens");
  if (triggers.exitIntent) parts.push("when someone heads to leave");
  if (triggers.delay !== null)
    parts.push(`after ${plural(triggers.delay, "second")}`);
  if (triggers.scroll !== null)
    parts.push(`at ${triggers.scroll}% down the page`);
  if (triggers.view !== null)
    parts.push(`when #${triggers.view} comes into view`);
  if (triggers.idle !== null)
    parts.push(`after ${plural(triggers.idle, "second")} idle`);
  if (triggers.visitPages !== null)
    parts.push(`on the visit's ${overlayOrdinal(triggers.visitPages)} page`);
  if (triggers.siteTime !== null)
    parts.push(`after ${plural(triggers.siteTime, "second")} on the site`);
  if (triggers.afterForm !== null) parts.push("after a form is sent");
  if (triggers.click !== null) parts.push(`on a click on #${triggers.click}`);
  if (!parts.length) return "Opens only from its link";
  return `Opens ${and(parts, "or")}`;
}

/** 1st, 2nd, 3rd, 4th, 11th, 22nd. */
export function overlayOrdinal(n: number) {
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ??
        "th");
  return `${n}${suffix}`;
}

/** "Once per visit, waits 3 days after a close". */
export function overlayOftenSummary(settings: OverlaySettings) {
  const { frequency } = settings;
  const parts = [
    frequency.cap === "days"
      ? `At most once every ${plural(frequency.days, "day")}`
      : overlayCapLabels[frequency.cap],
  ];
  if (frequency.closeWait !== null)
    parts.push(`waits ${plural(frequency.closeWait, "day")} after a close`);
  if (frequency.closes !== null)
    parts.push(`stops after ${plural(frequency.closes, "close")}`);
  if (frequency.stopWhen === "acted") parts.push("stops once they act on it");
  if (frequency.stopWhen === "never")
    parts.push("keeps opening after they send its form");
  return parts.join(", ");
}

/** "Shows the form's thank-you", "Closes 2 seconds after", "Goes to /thanks". */
export function overlayAfterSummary(settings: OverlaySettings) {
  if (settings.afterSubmit === "close")
    return `Shows the thank-you, then closes after ${settings.closeAfter} second${settings.closeAfter === 1 ? "" : "s"}`;
  if (settings.afterSubmit === "redirect")
    return `Goes to ${settings.redirectTo ?? "a page"}`;
  return "Shows the form's thank-you inside it";
}

/** "No teaser", "A tab at the bottom left after it's closed" (PRD 88, part C). */
export function overlayTeaserSummary(settings: OverlaySettings) {
  if (!settings.teaser.on) return "No teaser";
  return `A tab at the ${overlayTeaserPositionLabels[settings.teaser.position].toLowerCase()} once it's closed without acting`;
}

/** The visitor's country, for overlays shown only in some (PRD 61). */
export const visitorCountrySchema = z.object({
  country: z.string().nullable(),
});
