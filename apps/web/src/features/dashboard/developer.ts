/**
 * Whether the dashboard shows notes for whoever builds the site ("Your
 * product goes here", "Add Stripe keys"): in dev builds, and to the
 * site's admins. A member never sees them.
 */
export function seesDeveloperNotes(
  role: string | null | undefined,
  dev: boolean = import.meta.env.DEV,
) {
  return dev || role === "admin";
}
