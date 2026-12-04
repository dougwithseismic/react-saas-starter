import { z } from "zod";

/**
 * Organisation settings (PRD 90). Better Auth's organization plugin owns
 * organisations, members and invitations; these are the few things around
 * it that the web app and the API share.
 */

// An organisation's logo: the browser sends one image (it shrinks big ones
// first), the server makes a square WebP of it and keeps that.
export const organizationLogoLimits = {
  // The largest upload the server reads, under the API's 1 MB body limit.
  bytes: 900 * 1024,
  // The square the server makes, in pixels.
  size: 256,
  // The longest side the browser shrinks a picked image to before sending.
  sendSize: 512,
} as const;
export const organizationLogoTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;
export const organizationLogoSchema = z.object({
  // The logo's address, or null for initials.
  logo: z.string().nullable(),
});
export type OrganizationLogo = z.infer<typeof organizationLogoSchema>;

// The roles Better Auth's organization plugin knows, with what each can do.
export const organizationRoles = ["owner", "admin", "member"] as const;
export type OrganizationRole = (typeof organizationRoles)[number];
export const organizationRoleCopy: Record<
  OrganizationRole,
  { label: string; description: string }
> = {
  owner: {
    label: "Owner",
    description:
      "Everything an admin can do, plus single sign-on, ownership and deleting the organisation.",
  },
  admin: {
    label: "Admin",
    description:
      "Invites and removes people, changes roles, settings and the plan.",
  },
  member: {
    label: "Member",
    description:
      "Works in the organisation. Can't change its settings or team.",
  },
};
export function isOrganizationRole(role: unknown): role is OrganizationRole {
  return (organizationRoles as readonly unknown[]).includes(role);
}
/** Owner of the organisation (Better Auth stores roles comma-separated). */
export const isOwnerRole = (role: string | null | undefined) =>
  (role ?? "").split(",").some((value) => value.trim() === "owner");
/** Owners and admins change settings, members and the plan. */
export function managesOrganization(role: string | null | undefined) {
  return role === "owner" || role === "admin";
}
