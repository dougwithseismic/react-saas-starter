import { z } from "zod";
import { countryName, isCountryCode } from "./countries.js";
import { notFoundSlug, pagePath, sitePartSlugs } from "./site.js";

/*
 * Overlays (PRD 79, part C): a modal, drawer or banner built in the page
 * editor like any page. It's a page without an address, like the header and
 * footer, kept under `overlays/<name>` (a first segment no page may take),
 * so it's listed, drafted and published the same way. Its settings live on
 * its root layer as `overlay`, so they're drafted and published with it.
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

export const overlayKinds = ["modal", "drawer", "banner"] as const;
export type OverlayKind = (typeof overlayKinds)[number];
export const overlayKindLabels: Record<OverlayKind, string> = {
  modal: "Modal",
  drawer: "Drawer",
  banner: "Banner",
};

/** Where each kind can sit; the first is its default. */
export const overlayPositions = {
  modal: ["center", "top", "bottom"],
  drawer: ["right", "left", "bottom"],
  banner: ["bottom", "top"],
} as const satisfies Record<OverlayKind, readonly string[]>;
const positions = ["center", "top", "bottom", "left", "right"] as const;
export type OverlayPosition = (typeof positions)[number];
export const overlayPositionLabels: Record<OverlayPosition, string> = {
  center: "Centre",
  top: "Top",
  bottom: "Bottom",
  left: "Left",
  right: "Right",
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

export const overlayLimits = {
  /** Seconds on the page before "After a delay" shows it. */
  delay: { min: 1, max: 600 },
  /** How far down the page, in percent. */
  scroll: { min: 1, max: 100 },
  /** Days between showings for "Once every few days". */
  days: { min: 1, max: 365 },
  /** A modal's or drawer's width, in pixels. */
  width: { min: 280, max: 1200 },
  /** Pages or folders in "Show on" and "Not on". */
  targets: 50,
  countries: 60,
  /** Overlays one page carries, at most. */
  perPage: 10,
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
    // How visitors close it: a close button, Escape, or a click outside
    // (modals and drawers, which dim the page behind them).
    closeButton: z.boolean().default(true),
    closeOnEscape: z.boolean().default(true),
    closeOnBackdrop: z.boolean().default(true),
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
    // What a form inside does once sent: show its thank-you, or close.
    afterSubmit: z.enum(["success", "close"]).default("success"),
  })
  .superRefine((settings, ctx) => {
    if (
      !(overlayPositions[settings.kind] as readonly string[]).includes(
        settings.position,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: `A ${settings.kind} can't sit at the ${settings.position}`,
      });
    // Escape is for keyboards and a click outside for pointers and touch;
    // without the button, a modal or drawer needs both, and a banner (no
    // backdrop) can't do without it.
    const closable =
      settings.closeButton ||
      (settings.kind !== "banner" &&
        settings.closeOnEscape &&
        settings.closeOnBackdrop);
    if (!closable)
      ctx.addIssue({
        code: "custom",
        path: ["closeButton"],
        message:
          settings.kind === "banner"
            ? "Keep the close button, so visitors can always close it"
            : "Keep the close button, or both Escape and a click outside, so visitors can always close it",
      });
    if (settings.pages.show === "only" && settings.pages.include.length === 0)
      ctx.addIssue({
        code: "custom",
        path: ["pages", "include"],
        message: "Choose at least one page to show it on",
      });
  });
export type OverlaySettings = z.infer<typeof overlaySettingsSchema>;

/** A new overlay's settings for its kind: opened by a link only. */
export function defaultOverlaySettings(kind: OverlayKind): OverlaySettings {
  const settings = overlaySettingsSchema.parse({
    kind,
    position: overlayPositions[kind][0],
  });
  if (kind === "drawer") return { ...settings, width: 400 };
  if (kind === "banner") return { ...settings, closeOnBackdrop: false };
  return settings;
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

/** What a new overlay starts with. */
export const overlayStarters = ["newsletter", "promo", "blank"] as const;
export type OverlayStarter = (typeof overlayStarters)[number];
export const overlayCreateSchema = z.object({
  title: z.string().trim().min(1, "Name the overlay").max(200),
  kind: z.enum(overlayKinds),
  starter: z.enum(overlayStarters).default("blank"),
  // The form a newsletter overlay shows; without one, a newsletter form is
  // made and published for it.
  formId: z.string().min(1).max(200).optional(),
});
export type OverlayCreate = z.input<typeof overlayCreateSchema>;

/** The visitor's country, for overlays shown only in some (PRD 61). */
export const visitorCountrySchema = z.object({
  country: z.string().nullable(),
});
