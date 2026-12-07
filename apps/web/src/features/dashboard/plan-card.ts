/*
 * The dashboard's Plan card, by what's known of the active workspace's
 * billing. "Payments aren't connected yet" is said only when billing says
 * so (`enabled: false`): never while it loads, after it fails, or with no
 * workspace to ask about.
 */

export type PlanCardState = "no-workspace" | "loading" | "error" | "off" | "on";

export function planCardState(
  workspace: boolean,
  billing: { isError: boolean; data?: { enabled: boolean } },
): PlanCardState {
  if (!workspace) return "no-workspace";
  if (billing.data?.enabled === true) return "on";
  if (billing.data?.enabled === false) return "off";
  return billing.isError ? "error" : "loading";
}

/** The line under the card's title. */
export const planCardLine: Record<PlanCardState, string> = {
  "no-workspace": "No workspace yet",
  loading: "Checking this workspace's plan",
  error: "The plan couldn't load",
  off: "Payments aren't connected yet",
  on: "Billing for this workspace",
};
