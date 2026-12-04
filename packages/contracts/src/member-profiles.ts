/*
 * Member profiles (PRD 101, part A2): a member's display name, photo, short
 * bio, location and links, who sees them, and their page at
 * /members/<handle>. Profiles also show beside a member's posts in the
 * community (PRD 102), and later in its directory. Imports only zod, so
 * pages.ts can read it.
 */
import { z } from "zod";

/** Who sees a profile. Members only is the default. */
export const profileVisibilities = ["members", "public", "hidden"] as const;
export const profileVisibilitySchema = z.enum(profileVisibilities);
export type ProfileVisibility = z.infer<typeof profileVisibilitySchema>;
export const profileVisibilityLabels: Record<ProfileVisibility, string> = {
  members: "Members only",
  public: "Public",
  hidden: "Hidden",
};
/** What each choice means, in the member's words. */
export const profileVisibilityHints: Record<ProfileVisibility, string> = {
  members:
    "Signed-in members see your page and your photo beside your posts. Search engines and visitors don't.",
  public:
    "Anyone with the link sees your page. It's kept out of search engines.",
  hidden:
    "No page. Your name shows beside your posts, with no photo and no link.",
};

export const profileLimits = {
  displayName: 60,
  bio: 300,
  location: 60,
  links: 5,
  linkLabel: 40,
  url: 300,
  handleMin: 3,
  handleMax: 30,
  // A handle can change once in this many days (admins aren't held to it).
  handleDays: 30,
  // The largest photo the server reads, under the API's 1 MB body limit:
  // the browser shrinks a picked one first.
  avatarBytes: 900 * 1024,
  // The longest side the browser shrinks a picked photo to.
  avatarSendSize: 1024,
  // The square the server crops a photo to, in pixels.
  avatarSize: 512,
} as const;

/** The photos a member can upload: no SVG, which can carry scripts. */
export const profileAvatarTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

/**
 * Handles nobody takes, so no member passes for the site's staff or for one
 * of the app's own words.
 */
const reservedHandles: readonly string[] = [
  "about",
  "account",
  "admin",
  "administrator",
  "admins",
  "api",
  "edit",
  "help",
  "home",
  "me",
  "member",
  "members",
  "moderator",
  "moderators",
  "new",
  "official",
  "owner",
  "profile",
  "root",
  "settings",
  "staff",
  "support",
  "system",
  "team",
];

const handlePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A handle: lowercase letters, numbers and single hyphens, 3 to 30. */
export const profileHandleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^@/, ""))
  .pipe(
    z
      .string()
      .min(
        profileLimits.handleMin,
        `Use at least ${profileLimits.handleMin} characters`,
      )
      .max(
        profileLimits.handleMax,
        `Keep it to ${profileLimits.handleMax} characters`,
      )
      .regex(
        handlePattern,
        "Use lowercase letters, numbers and single hyphens, like sam-rivera",
      )
      .refine(
        (value) => !reservedHandles.includes(value),
        "That handle is kept for the site",
      ),
  );

/** Whether a string is a handle someone could have (no transform). */
export function isProfileHandle(value: string) {
  return (
    value.length >= profileLimits.handleMin &&
    value.length <= profileLimits.handleMax &&
    handlePattern.test(value) &&
    !reservedHandles.includes(value)
  );
}

/**
 * The start of a handle made from a name: "Sam Rivera" is "sam-rivera".
 * Short enough to add "-" and six characters to; "member" when the name
 * makes none (the server adds a number to that).
 */
export function handleFromName(name: string) {
  const made = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, profileLimits.handleMax - 7)
    .replace(/-+$/, "");
  return isProfileHandle(made) ? made : "member";
}

/** Profiles' addresses: /members/<handle>. */
export const profilesBase = "/members";
export const profilePath = (handle: string) => `${profilesBase}/${handle}`;

/** The handle an address (no query) asks for, or null. "/Members/Sam/" is "sam". */
export function profileAddress(path: string): string | null {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  if (!clean.startsWith(`${profilesBase}/`)) return null;
  const handle = clean.slice(profilesBase.length + 1);
  return isProfileHandle(handle) ? handle : null;
}

/** A link on a profile: https only, with an optional label. */
export const profileLinkSchema = z.object({
  label: z.string().trim().max(profileLimits.linkLabel).default(""),
  url: z
    .string()
    .trim()
    .max(profileLimits.url)
    .regex(/^https:\/\/[^/?#\s]+\.[^/?#\s]+/i, "Use an https:// address"),
});
export type ProfileLink = z.infer<typeof profileLinkSchema>;

/** One line: no line breaks, no control characters. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it to ${max} characters`)
    .refine((value) => !/\p{Cc}/u.test(value), "Keep it to one line");

const profileFields = {
  // Empty: the account's name.
  displayName: line(profileLimits.displayName),
  bio: z
    .string()
    .trim()
    .max(profileLimits.bio, `Keep it to ${profileLimits.bio} characters`)
    .transform((value) =>
      value.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n"),
    ),
  location: line(profileLimits.location),
  links: z
    .array(profileLinkSchema)
    .max(profileLimits.links, `Add up to ${profileLimits.links} links`)
    .refine(
      (links) =>
        new Set(links.map((link) => link.url.toLowerCase())).size ===
        links.length,
      "Add each link once",
    ),
  visibility: profileVisibilitySchema,
};

/** A member saving their own profile. */
export const memberProfileInputSchema = z.strictObject({
  handle: profileHandleSchema,
  ...profileFields,
});
export type MemberProfileInput = z.infer<typeof memberProfileInputSchema>;

/** An admin changing a profile that breaks the rules: any of its fields. */
export const adminProfileInputSchema = memberProfileInputSchema
  .partial()
  .extend({
    // Takes the photo off (it's deleted).
    removeAvatar: z.literal(true).optional(),
  });
export type AdminProfileInput = z.infer<typeof adminProfileInputSchema>;

/** The fields' names, to say which one a problem is in. */
const profileFieldLabels: Record<string, string> = {
  handle: "Handle",
  displayName: "Display name",
  bio: "Bio",
  location: "Location",
  links: "Links",
};
/** A profile's first problem, as "Field: what's wrong". */
export function profileProblem(error: z.ZodError) {
  const issue = error.issues[0];
  const field = profileFieldLabels[String(issue?.path[0])] ?? "Profile";
  return `${field}: ${issue?.message ?? "check it"}`;
}

/** What a profile shows: on its page, and to the member editing it. */
export const publicProfileSchema = z.object({
  handle: z.string(),
  displayName: z.string(),
  // A link to the photo that works for a day or two, or null for initials.
  avatar: z.string().nullable(),
  bio: z.string(),
  location: z.string(),
  links: z.array(profileLinkSchema),
  // When the account was made.
  memberSince: z.string(),
});
export type PublicProfile = z.infer<typeof publicProfileSchema>;

/**
 * `GET /api/members/profiles/{handle}`: the profile this visitor may see,
 * or where an old handle went now.
 */
export const profileViewSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("profile"),
    profile: publicProfileSchema,
    visibility: profileVisibilitySchema,
    // The visitor's own profile.
    mine: z.boolean(),
    // For admins: where to change or reset it in Admin.
    manage: z.string().nullable(),
    // Their community level and its name (PRD 102, part C).
    level: z.object({ level: z.number().int(), name: z.string() }).optional(),
  }),
  z.object({ kind: z.literal("moved"), handle: z.string() }),
]);
export type ProfileView = z.infer<typeof profileViewSchema>;

/** The member's own profile, saved or not yet. */
export const myProfileSchema = publicProfileSchema.extend({
  // Whether they've saved it yet; until then the handle is a suggestion.
  saved: z.boolean(),
  visibility: profileVisibilitySchema,
  // The account's name, which an empty display name shows.
  accountName: z.string(),
  // The display name as saved: empty means the account's name.
  ownDisplayName: z.string(),
  // When the handle can change again; null when it can now.
  handleFreeAt: z.string().nullable(),
  // Read-only accounts (the demo) can look but not save.
  readOnly: z.boolean(),
});
export type MyProfile = z.infer<typeof myProfileSchema>;

/** A profile in Admin → Users. */
export const adminProfileSchema = z.object({
  userId: z.string(),
  // No profile saved yet: the rest is empty.
  saved: z.boolean(),
  handle: z.string().nullable(),
  ownDisplayName: z.string(),
  accountName: z.string(),
  bio: z.string(),
  location: z.string(),
  links: z.array(profileLinkSchema),
  avatar: z.string().nullable(),
  visibility: profileVisibilitySchema,
  handleChangedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  // A read-only account (the demo) sees a real member masked (PRD 114):
  // names by their initials, the handle by its first letter, and the bio,
  // location, links and photo empty.
  masked: z.boolean(),
});
export type AdminProfile = z.infer<typeof adminProfileSchema>;

/**
 * How a member shows beside what they wrote (a community post, later a
 * comment): the name, the photo and a link to their page, each only as
 * their profile allows the viewer.
 */
export type ProfileCard = {
  name: string;
  avatar: string | null;
  path: string | null;
};
