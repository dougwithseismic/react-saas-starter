/*
 * Members' home (PRD 101, part A): its system page, its address and where
 * members land after signing in from the site. The page has no address of
 * its own: it answers at the one Site settings → Members' home names.
 * Imports nothing but the site's reserved paths, so pages.ts can read it.
 */
import { z } from "zod";
import { reservedPaths } from "./site.js";

/**
 * The editor-designed page members' home shows. It's kept under `account/`,
 * a first segment no page has ever been able to take (reserved since slugs
 * could have more than one part), so it never takes over a site's own page.
 */
export const membersHomePageSlug = "account/members-home";
export function isMembersHomePageSlug(slug: string) {
  return slug === membersHomePageSlug;
}

/**
 * The editor-designed page every member's profile shows, at
 * /members/<handle> (part A2). Kept under `account/` like members' home.
 */
export const memberProfilePageSlug = "account/member-profile";
export function isMemberProfilePageSlug(slug: string) {
  return slug === memberProfilePageSlug;
}
/** Members' system pages: members' home and the profile page. */
export function isMembersPageSlug(slug: string) {
  return isMembersHomePageSlug(slug) || isMemberProfilePageSlug(slug);
}

/**
 * Where a member lands after signing in from the site: members' home, the
 * app, or the page they came from. A sign-in that names a page to go back
 * to (a locked lesson, a paywall, the cart) always goes back there.
 */
export const membersLandings = ["home", "app", "back"] as const;
export const membersLandingSchema = z.enum(membersLandings);
export type MembersLanding = z.infer<typeof membersLandingSchema>;

const segment = "[a-z0-9]+(?:-[a-z0-9]+)*";
/** Members' home's address: "/home", or one to three parts like a page's. */
export const membersHomePathSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => `/${value.replace(/^\/+|\/+$/g, "")}`)
  .pipe(
    z
      .string()
      .max(100)
      .regex(
        new RegExp(`^/${segment}(?:/${segment}){0,2}$`),
        "Use lowercase letters, numbers and single hyphens, like /home",
      )
      .refine(
        (value) =>
          !(reservedPaths as readonly string[]).includes(
            value.slice(1).split("/")[0] ?? "",
          ),
        "The app already uses that address",
      ),
  );

export const membersHomeSettingsSchema = z.object({
  path: membersHomePathSchema,
  landing: membersLandingSchema,
});
export type MembersHomeSettings = z.infer<typeof membersHomeSettingsSchema>;
export const defaultMembersHome: MembersHomeSettings = {
  path: "/home",
  landing: "home",
};

/**
 * The settings as the site reads them, with whether members' home is ready:
 * its page exists and is published. Until it is, sign-ins land in the app.
 */
export const membersHomeSiteSchema = membersHomeSettingsSchema.extend({
  ready: z.boolean(),
});
export type MembersHomeSite = z.infer<typeof membersHomeSiteSchema>;

/** A saved value read back: anything a later build refuses is the default. */
export function readMembersHome(value: unknown): MembersHomeSettings {
  return membersHomeSettingsSchema.safeParse(value).data ?? defaultMembersHome;
}

/** Whether an address (no query) is members' home's: "/Home/" is "/home". */
export function atMembersHome(settings: MembersHomeSettings, path: string) {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  return clean === settings.path;
}

/**
 * The app's own first path segments: a sign-in reached from one of these
 * didn't come from the site.
 */
export const appPathSegments: readonly string[] = [
  "account",
  "admin",
  "affiliates",
  "dashboard",
  "email",
  "forgot-password",
  "invitations",
  "onboarding",
  "organisation",
  "organisations",
  "preview",
  "reset-password",
  "sign-in",
  "sign-up",
  "two-factor",
];

/**
 * Where a sign-in from the site goes, by the owner's choice: `from` is the
 * site page they came from (a path), or null. Members' home only once it's
 * ready, else the app.
 */
export function membersLandingPath(
  settings: MembersHomeSite,
  from: string | null,
) {
  if (settings.landing === "app") return "/dashboard";
  if (settings.landing === "back" && from) return from;
  return settings.ready ? settings.path : "/dashboard";
}
