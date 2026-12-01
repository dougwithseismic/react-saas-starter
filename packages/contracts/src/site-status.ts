/*
 * Coming soon and maintenance mode (PRD 92): one switch for the whole site.
 * While it isn't live, every address of the public site shows one of two
 * system pages, designed in the page editor like any other, and the app,
 * the API, the legal pages and the pages kept open carry on as they are.
 * Signed-in admins and anyone with a whole-site preview link see the real
 * site.
 */
import { z } from "zod";

export const siteModes = ["live", "coming-soon", "maintenance"] as const;
export type SiteMode = (typeof siteModes)[number];
export const siteModeSchema = z.enum(siteModes);
export const isSiteMode = (value: string): value is SiteMode =>
  (siteModes as readonly string[]).includes(value);
/** The modes that show a system page instead of the site. */
export type ClosedMode = Exclude<SiteMode, "live">;

/**
 * Who sees the real site from their session while it isn't live: admins.
 * Not the read-only demo (`viewer`), which anyone can sign in as from the
 * sign-in page; a viewer sees it only with a whole-site preview link.
 */
export const roleSeesRealSite = (role: string | null | undefined) =>
  role === "admin";

/**
 * The system pages shown instead of the site, edited in the page editor.
 * They're kept under `site-status/`, a first segment no page may take
 * (`reservedPaths`), so they never take over a page of the same name.
 */
export const siteStatusFolder = "site-status";
export const comingSoonSlug = `${siteStatusFolder}/coming-soon`;
export const maintenanceSlug = `${siteStatusFolder}/maintenance`;
export const modePageSlugs: readonly string[] = [
  comingSoonSlug,
  maintenanceSlug,
];
export const isModePageSlug = (slug: string) => modePageSlugs.includes(slug);
export const modePageSlug = (mode: ClosedMode) =>
  mode === "coming-soon" ? comingSoonSlug : maintenanceSlug;

/**
 * Legal pages stay open whatever the site's status: anything under /legal,
 * and the usual names for a privacy, terms or cookie policy.
 */
const legalNames = new Set([
  "legal",
  "privacy",
  "privacy-policy",
  "terms",
  "terms-of-service",
  "terms-and-conditions",
  "cookies",
  "cookie-policy",
]);
export const isLegalSlug = (slug: string) =>
  legalNames.has(slug) || slug.startsWith("legal/");

export const siteStatusLimits = {
  /** Retry-After, in seconds, while in maintenance with no back-by time. */
  retryAfterSeconds: 3600,
  /** How far ahead a launch or back-by time may be. */
  aheadDays: 366,
  /** How long a whole-site preview link lasts. */
  previewDays: 7,
  /** Whole-site preview links open at once. */
  previewLinks: 20,
} as const;

/**
 * Retry-After for the maintenance page: the seconds until the back-by
 * time, or an hour when there's none or it has passed.
 */
export function retryAfterSeconds(
  backBy: string | Date | null | undefined,
  now = Date.now(),
): number {
  if (!backBy) return siteStatusLimits.retryAfterSeconds;
  const seconds = Math.ceil((new Date(backBy).getTime() - now) / 1000);
  return seconds > 0 ? seconds : siteStatusLimits.retryAfterSeconds;
}

/** A zone the runtime knows, else UTC (a saved zone it has since dropped). */
function knownZone(zone: string | undefined) {
  if (!zone) return "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return "UTC";
  }
}

/** A moment's wall-clock parts in a time zone. */
function zonedParts(at: Date, zone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: knownZone(zone),
  }).formatToParts(at);
  const part = (type: string) =>
    Number(parts.find((each) => each.type === type)?.value ?? 0);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

/** How far a zone's clock is ahead of UTC at a moment, in milliseconds. */
function zoneOffset(at: number, zone: string) {
  const p = zonedParts(new Date(at), zone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(at / 1000) * 1000;
}

/**
 * A moment as a date-and-time picker shows it in the site's time zone:
 * "2026-11-30T14:00".
 */
export function zonedPickerValue(at: string | Date, zone: string) {
  const p = zonedParts(new Date(at), zone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * The moment a picker's "2026-11-30T14:00" means in the site's time zone,
 * as ISO; null when it isn't a date and time. A time the clocks skip
 * reads as the hour after.
 */
export function zonedPickerMoment(value: string, zone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  if (Number.isNaN(wall)) return null;
  // The offset at the guess, then at the answer, settles across a change
  // of the clocks.
  let at = wall - zoneOffset(wall, zone);
  at = wall - zoneOffset(at, zone);
  return new Date(at).toISOString();
}

/**
 * A launch or back-by time as visitors read it, in the site's time zone:
 * "14:00 UTC on 30 November 2026", "09:00 GMT-5 on 1 December 2026".
 */
export function siteTimeLabel(at: string | Date, zone = "UTC") {
  const date = new Date(at);
  const timeZone = knownZone(zone);
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
    timeZone,
  }).formatToParts(date);
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(date);
  return `${value("hour")}:${value("minute")} ${value("timeZoneName")} on ${day}`;
}

/** How each status reads in the admin panel. */
export const siteModeCopy = {
  live: {
    name: "Live",
    text: "Everyone sees your site.",
    bar: "",
  },
  "coming-soon": {
    name: "Coming soon",
    text: "Visitors see your coming soon page, with a waitlist, until you launch.",
    bar: "Your site is in coming soon mode. Visitors see the coming soon page.",
  },
  maintenance: {
    name: "Maintenance",
    text: "Visitors see your maintenance page, and search engines are asked to come back later.",
    bar: "Your site is in maintenance mode. Visitors see the maintenance page.",
  },
} as const satisfies Record<
  SiteMode,
  { name: string; text: string; bar: string }
>;

/** "coming soon mode", "maintenance mode", "live": for sentences. */
export const siteModePhrase = (mode: SiteMode) =>
  mode === "live" ? "live" : `${siteModeCopy[mode].name.toLowerCase()} mode`;

/** "took the site live", "put the site in maintenance mode". */
export const siteModeAction = (mode: SiteMode) =>
  mode === "live"
    ? "took the site live"
    : `put the site in ${siteModePhrase(mode)}`;

const time = (label: string) =>
  z.iso
    .datetime({ offset: true, message: `Enter a ${label} as a date and time` })
    .nullable()
    .optional();

/** Switching the site's status (owners and admins). */
export const siteStatusInputSchema = z
  .strictObject({
    mode: siteModeSchema,
    /** Coming soon only: when it goes live by itself. */
    launchAt: time("launch time"),
    /** Maintenance only: when visitors are told it's back. */
    backBy: time("back-by time"),
  })
  .superRefine((input, ctx) => {
    const ahead = Date.now() + siteStatusLimits.aheadDays * 86_400_000;
    const check = (
      key: "launchAt" | "backBy",
      allowed: SiteMode,
      label: string,
    ) => {
      const value = input[key];
      if (!value) return;
      if (input.mode !== allowed) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Only ${siteModeCopy[allowed].name.toLowerCase()} has a ${label}`,
        });
        return;
      }
      const at = new Date(value).getTime();
      if (at <= Date.now())
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Pick a ${label} in the future`,
        });
      else if (at > ahead)
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Pick a ${label} within a year`,
        });
    };
    check("launchAt", "coming-soon", "launch time");
    check("backBy", "maintenance", "back-by time");
  });
export type SiteStatusInput = z.infer<typeof siteStatusInputSchema>;

/** A page that stays open while the site isn't live. */
export const openPageSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  /** Legal pages are always open; the rest are kept open by hand. */
  legal: z.boolean(),
});
export type OpenPage = z.infer<typeof openPageSchema>;

/** The site's status, as the admin panel shows it. */
export const siteStatusSchema = z.object({
  mode: siteModeSchema,
  launchAt: z.string().nullable(),
  backBy: z.string().nullable(),
  /** The site's time zone (Site settings), for the times. */
  timeZone: z.string(),
  /** Who changed it last and when; null until it's first changed. */
  changedAt: z.string().nullable(),
  changedBy: z.string().nullable(),
  /** The two system pages' ids, for Edit page; null when missing. */
  pages: z.object({
    comingSoon: z.string().nullable(),
    maintenance: z.string().nullable(),
  }),
  /** Published pages visitors can still open while the site isn't live. */
  open: z.array(openPageSchema),
  /**
   * Whether the server renders pages (`WEB_TEMPLATE_URL`). Without it the
   * web service sends every page as the app shell, 200 and indexable, so
   * search engines never get the 503 or the noindex; visitors still see
   * the coming soon or maintenance page.
   */
  rendering: z.boolean(),
});
export type SiteStatus = z.infer<typeof siteStatusSchema>;

/**
 * The site's status for this visitor: `closed` when they see a system page
 * instead of the site (not for signed-in admins or preview-link holders).
 */
export const publicSiteStatusSchema = z.object({
  mode: siteModeSchema,
  closed: z.boolean(),
});
export type PublicSiteStatus = z.infer<typeof publicSiteStatusSchema>;

/**
 * On a page answer that shows a system page instead of the page asked for:
 * which, and its times, for the countdown and the back-by line.
 */
export const shownSiteStatusSchema = z.object({
  mode: z.enum(["coming-soon", "maintenance"]),
  launchAt: z.string().nullable(),
  backBy: z.string().nullable(),
  /** The site's time zone (Site settings), for the back-by line. */
  timeZone: z.string(),
});
export type ShownSiteStatus = z.infer<typeof shownSiteStatusSchema>;

/**
 * Where a whole-site preview link opens: it sets the visitor's cookie and
 * sends them to the home page, so the token never stays in the address.
 */
export const sitePreviewPath = (token: string) => `/api/site/preview/${token}`;

/** A whole-site preview link. Its token is shown once, when it's made. */
export const sitePreviewLinkSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  createdBy: z.string().nullable(),
});
export type SitePreviewLink = z.infer<typeof sitePreviewLinkSchema>;
export const sitePreviewLinkCreatedSchema = sitePreviewLinkSchema.extend({
  /** The link, on this site: the only time its token is ever sent. */
  path: z.string(),
});
export type SitePreviewLinkCreated = z.infer<
  typeof sitePreviewLinkCreatedSchema
>;
export const sitePreviewLinksSchema = z.object({
  links: z.array(sitePreviewLinkSchema),
});

/** Keeping a page open while the site isn't live (owners and admins). */
export const pageKeepOpenInputSchema = z.strictObject({
  keepOpen: z.boolean(),
});
export const pageKeepOpenSchema = z.object({
  id: z.string(),
  slug: z.string(),
  keepOpen: z.boolean(),
});
