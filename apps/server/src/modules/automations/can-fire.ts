/*
 * Whether anything on this site can set a trigger off as the site is now.
 * Plan, payment and store-purchase triggers read events only billing's
 * webhook writes (the store's checkout runs on billing's keys), so with
 * billing off (no Stripe keys) they never come. Course triggers need a
 * course to enrol in: the one named, or any. Every other trigger reads
 * something a site has from its first day (accounts, tags, visits) or its
 * own feature's state, and is left alone here.
 *
 * It's a warning, never a refusal: an automation can be drafted and turned
 * on before billing is, and starts people once it can.
 */
import type { FlowTrigger } from "@repo/contracts";

export type FlowSiteState = {
  /** Billing is on: the server has its Stripe keys. */
  billing: boolean;
  /** The ids of every course there is, drafts included. */
  courseIds: ReadonlySet<string>;
};

const needsBilling: Partial<Record<FlowTrigger["type"], string>> = {
  bought: "nobody can buy from the store",
  checkout_abandoned: "nobody can check out from the store",
  plan_started: "nobody can start a paid plan",
  plan_cancelled: "nobody has a paid plan to cancel",
  plan_changed: "nobody can change plan",
  payment_failed: "no payments are taken",
};

/** Why nothing can set this trigger off yet, in a sentence; null when it can. */
export function triggerCantFire(
  trigger: FlowTrigger,
  site: FlowSiteState,
): string | null {
  const billing = needsBilling[trigger.type];
  if (billing && !site.billing)
    return `Billing is switched off, so ${billing} yet. Add your Stripe keys to switch it on.`;
  if (
    trigger.type === "course_enrolled" ||
    trigger.type === "course_finished"
  ) {
    const verb = trigger.type === "course_enrolled" ? "enrol in" : "finish";
    if (trigger.courseId)
      return site.courseIds.has(trigger.courseId)
        ? null
        : `Its course is gone, so nobody can ${verb} it. Pick another course.`;
    if (site.courseIds.size === 0)
      return `There are no courses yet, so nobody can ${verb} one. Make a course first.`;
  }
  return null;
}
