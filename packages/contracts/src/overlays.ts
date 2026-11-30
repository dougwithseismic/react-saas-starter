import { z } from "zod";
import { countryName, isCountryCode } from "./countries.js";
import { transitionEasings } from "./layout.js";
import { notFoundSlug, pagePath, sitePartSlugs } from "./site.js";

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
] as const;
export type OverlayKind = (typeof overlayKinds)[number];
export const overlayKindLabels: Record<OverlayKind, string> = {
  modal: "Modal",
  drawer: "Slide-in",
  banner: "Banner",
  fullscreen: "Full screen",
  corner: "Corner",
};

/** Where each kind can sit; the first is its default. */
export const overlayPositions = {
  modal: ["center", "top", "bottom"],
  drawer: ["right", "left", "bottom"],
  banner: ["bottom", "top"],
  fullscreen: ["center"],
  corner: ["bottom-right", "bottom-left", "top-right", "top-left"],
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

/** The phone screen the editor and the publish checks measure against. */
export const overlayPhoneScreen = { width: 390, height: 844 } as const;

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
    triggers: z
      .object({
        // The pointer leaving through the top of the window (desktop only).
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
        // Only visitors in these countries (PRD 61). An unknown country
        // never matches.
        countries: z
          .array(z.string().refine(isCountryCode, "Choose a country"))
          .max(
            overlayLimits.countries,
            `Choose up to ${overlayLimits.countries} countries`,
          )
          .default([]),
      })
      .default({ exitIntent: false, delay: null, scroll: null, countries: [] }),
    frequency: z
      .object({
        cap: z.enum(overlayCaps).default("session"),
        days: z
          .number()
          .int()
          .min(overlayLimits.days.min, "Choose 1 to 365 days")
          .max(overlayLimits.days.max, "Choose 1 to 365 days")
          .default(7),
      })
      .default({ cap: "session", days: 7 }),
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
    const closable =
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

/** Whether it dims the page behind it: modals, slide-ins and full screen. */
export const overlayHasBackdrop = (kind: OverlayKind) =>
  kind === "modal" || kind === "drawer" || kind === "fullscreen";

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
  const dialog = kind !== "banner" && kind !== "corner";
  return {
    layout,
    /** An `aria-modal` dialog that locks scroll and traps focus. */
    dialog,
    backdrop: overlayHasBackdrop(kind),
    /** Automatic triggers skip it on this screen. */
    hidden: mode === "hidden",
    /** A click outside it can close it here. */
    outside: dialog && kind !== "fullscreen" && layout !== "full",
  } as const;
}

/**
 * A top banner that makes room: the page moves down by its height. It
 * arrives with the page (whatever its other triggers), and the server's
 * HTML keeps its room from the first paint, so nothing jumps (PRD 88).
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

/** The pages and folders an overlay's settings name. */
export function overlayTargets(settings: OverlaySettings) {
  return [
    ...(settings.pages.show === "only" ? settings.pages.include : []),
    ...settings.pages.exclude,
  ];
}

/** Whether a page ("/pricing") or folder ("/blog/*") target covers a page's slug. */
export function overlayTargetCovers(target: string, slug: string) {
  const path = pagePath(slug);
  if (!target.endsWith("/*")) return path === target;
  const folder = target.slice(0, -2);
  return path === folder || path.startsWith(`${folder}/`);
}

/**
 * Whether an overlay's automatic triggers run on the page with this slug:
 * its pages, never one it leaves out, and never the header, footer,
 * not-found page or another overlay.
 */
export function overlayShowsOn(settings: OverlaySettings, slug: string) {
  if (isPartSlug(slug) || slug === notFoundSlug) return false;
  const covered = (targets: string[]) =>
    targets.some((target) => overlayTargetCovers(target, slug));
  if (covered(settings.pages.exclude)) return false;
  return settings.pages.show === "all" || covered(settings.pages.include);
}

/** Whether anything but a link shows it. */
export function overlayHasAutoTrigger({ triggers }: OverlaySettings) {
  return (
    triggers.exitIntent ||
    triggers.delay !== null ||
    triggers.scroll !== null ||
    triggers.countries.length > 0
  );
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
  const { triggers } = settings;
  const parts: string[] = [];
  if (triggers.exitIntent) parts.push("On exit");
  if (triggers.delay !== null) parts.push(`After ${triggers.delay}s`);
  if (triggers.scroll !== null) parts.push(`At ${triggers.scroll}% scroll`);
  if (triggers.countries.length > 0)
    parts.push(
      triggers.countries.length === 1
        ? `In ${countryName(triggers.countries[0] ?? "")}`
        : `In ${triggers.countries.length} countries`,
    );
  return parts.length ? parts.join(" · ") : "Link only";
}

/* Admin and the public site ------------------------------------------- */

export const overlaySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  status: z.enum(["draft", "published"]),
  hasUnpublishedChanges: z.boolean(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  // The draft's settings; null when they're missing or broken.
  settings: overlaySettingsSchema.nullable(),
});
export type OverlaySummary = z.infer<typeof overlaySummarySchema>;
export const overlayListSchema = z.object({
  overlays: z.array(overlaySummarySchema),
});
export type OverlayList = z.infer<typeof overlayListSchema>;

/** The gallery's starters (overlay-starters.ts has their layers and copy). */
export const overlayStarters = [
  "newsletter",
  "lead-magnet",
  "discount",
  "launch",
  "top-bar",
  "bottom-bar",
  "exit-offer",
  "book-demo",
  "pricing-nudge",
  "feedback",
  "what-brings-you",
  "blank-modal",
  "blank-drawer",
  "blank-banner",
  "blank-fullscreen",
  "blank-corner",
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
    }),
  ),
});
export type OverlayChecks = z.infer<typeof overlayChecksSchema>;

/** The settings' parts, as the editor's Overlay tab groups them. */
export const overlaySections = [
  "design",
  "opens",
  "who",
  "often",
  "after",
] as const;
export type OverlaySection = (typeof overlaySections)[number];
export const overlaySectionLabels: Record<OverlaySection, string> = {
  design: "Design",
  opens: "Opens when",
  who: "Who sees it",
  often: "How often",
  after: "After sending",
};

export type OverlayProblem = {
  code:
    | "unreachable"
    | "target-missing"
    | "form-draft"
    | "form-closed"
    | "form-missing"
    | "banner-tall";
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
        message: `The form “${form.name}” is a draft, so it can't take answers yet.`,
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
 * What to check before an overlay goes live. They're warnings: settings
 * that can't work (no way to close it) are refused when saved instead.
 * `bannerHeight` is a banner's height on a phone, measured off screen at
 * a phone's width.
 */
export function overlayPublishProblems(
  settings: OverlaySettings,
  checks: OverlayChecks,
  bannerHeight?: number | null,
): OverlayProblem[] {
  const problems: OverlayProblem[] = [];
  if (!overlayHasAutoTrigger(settings) && !checks.linked)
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

/** "Opens when someone heads to leave, or after 8 seconds". */
export function overlayOpensSummary(settings: OverlaySettings) {
  const { triggers } = settings;
  const parts: string[] = [];
  if (triggers.exitIntent) parts.push("someone heads to leave");
  if (triggers.delay !== null)
    parts.push(
      `after ${triggers.delay} second${triggers.delay === 1 ? "" : "s"}`,
    );
  if (triggers.scroll !== null)
    parts.push(`at ${triggers.scroll}% down the page`);
  if (!parts.length)
    return triggers.countries.length
      ? "Opens as the page loads, and from its link"
      : "Opens only from its link";
  return `Opens ${parts[0]?.startsWith("someone") ? "when " : ""}${and(parts, "or")}`;
}

/** "On every page, in Germany". */
export function overlayWhoSummary(settings: OverlaySettings) {
  const { pages, triggers } = settings;
  const named = (targets: string[]) =>
    targets.length > 2
      ? `${targets.slice(0, 2).join(", ")} and ${targets.length - 2} more`
      : and(targets);
  let where =
    pages.show === "all" ? "On every page" : `On ${named(pages.include)}`;
  if (pages.exclude.length) where += `, not on ${named(pages.exclude)}`;
  const countries = triggers.countries;
  if (countries.length === 1)
    where += `, in ${countryName(countries[0] ?? "")}`;
  else if (countries.length > 1) where += `, in ${countries.length} countries`;
  if (settings.phone === "hidden") where += ", not on phones";
  return where;
}

/** "Once per visit, never again after they send its form". */
export function overlayOftenSummary(settings: OverlaySettings) {
  const { frequency } = settings;
  if (frequency.cap === "days")
    return `At most once every ${frequency.days} day${frequency.days === 1 ? "" : "s"}`;
  return overlayCapLabels[frequency.cap];
}

/** "Shows the form's thank-you", "Closes 2 seconds after", "Goes to /thanks". */
export function overlayAfterSummary(settings: OverlaySettings) {
  if (settings.afterSubmit === "close")
    return `Shows the thank-you, then closes after ${settings.closeAfter} second${settings.closeAfter === 1 ? "" : "s"}`;
  if (settings.afterSubmit === "redirect")
    return `Goes to ${settings.redirectTo ?? "a page"}`;
  return "Shows the form's thank-you inside it";
}

/** The visitor's country, for overlays shown only in some (PRD 61). */
export const visitorCountrySchema = z.object({
  country: z.string().nullable(),
});
