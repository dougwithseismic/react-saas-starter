/*
 * What the automations list and editor (PRD 123) share: the status badge,
 * a trigger and a step in words, and the email notice.
 */
import {
  type FlowOptions,
  type FlowPlace,
  type FlowStatus,
  type FlowSummary,
  type FlowTrigger,
  flowStepLabels,
  flowTriggerLabels,
  type PlanId,
  plans,
  waitText,
} from "@repo/contracts";
import { Alert, Badge } from "@repo/ui";
import { TriangleAlert } from "lucide-react";

export const emptyOptions: FlowOptions = {
  plans: [],
  courses: [],
  products: [],
  tags: [],
  segments: [],
  events: [],
};

const statusBadges: Record<
  FlowStatus,
  { label: string; variant: "outline" | "success" | "neutral" }
> = {
  draft: { label: "Draft", variant: "outline" },
  on: { label: "On", variant: "success" },
  off: { label: "Off", variant: "neutral" },
};

export function StatusBadge({ status }: { status: FlowStatus }) {
  const badge = statusBadges[status];
  return <Badge variant={badge.variant}>{badge.label}</Badge>;
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

/** A plan's name from the editor's choices, or the plan list's. */
export function planName(id: PlanId, options: FlowOptions) {
  return (
    options.plans.find((plan) => plan.id === id)?.name ?? plans[id]?.name ?? id
  );
}

/** What narrows a trigger, in words: "Pro", "Any course", "30 days". */
export function triggerDetail(trigger: FlowTrigger, options: FlowOptions) {
  switch (trigger.type) {
    case "bought":
      return trigger.product
        ? (options.products.find((each) => each.slug === trigger.product)
            ?.title ?? trigger.product)
        : "Any product";
    case "checkout_abandoned":
      return trigger.product
        ? `With ${options.products.find((each) => each.slug === trigger.product)?.title ?? trigger.product}`
        : null;
    case "plan_started":
    case "plan_cancelled":
      return trigger.plan ? planName(trigger.plan, options) : "Any paid plan";
    case "course_enrolled":
    case "course_finished":
      return trigger.courseId
        ? (options.courses.find((each) => each.id === trigger.courseId)
            ?.title ?? "A course that's gone")
        : "Any course";
    case "plan_changed":
      return trigger.from || trigger.to
        ? `${trigger.from ? planName(trigger.from, options) : "Any plan"} to ${trigger.to ? planName(trigger.to, options) : "any plan"}`
        : null;
    case "tag_added":
      return trigger.tag || null;
    case "inactive":
      return plural(trigger.days, "day");
    case "ticket_bought":
    case "ticket_checked_in":
      return trigger.eventId
        ? (options.events.find((each) => each.id === trigger.eventId)?.title ??
            "An event that's gone")
        : "Any event";
    default:
      return null;
  }
}

/** "Starts a paid plan: Pro". */
export function triggerText(trigger: FlowTrigger, options: FlowOptions) {
  const detail = triggerDetail(trigger, options);
  return `${flowTriggerLabels[trigger.type]}${detail ? `: ${detail}` : ""}`;
}

/** "4 in it now · 10 done · 1 left". */
export const countsText = (counts: FlowSummary["counts"]) =>
  `${counts.active.toLocaleString()} in it now · ${counts.done.toLocaleString()} done · ${counts.left.toLocaleString()} left`;

/**
 * "Step 2: Send an email", with an email's subject or a wait's length; a
 * step in a branch is "Step 2's yes path, step 1: …".
 */
export function stepName({ step, name }: Pick<FlowPlace, "step" | "name">) {
  const base = `${name}: ${flowStepLabels[step.type]}`;
  if (step.type === "wait") return `${base} (${waitText(step)})`;
  if ((step.type === "email" || step.type === "notify") && step.subject)
    return `${base} (“${step.subject}”)`;
  if (step.type === "tag" && step.tag)
    return `${base} (${step.action === "add" ? "add" : "remove"} ${step.tag})`;
  return base;
}

/**
 * Nothing on the site can set the trigger off as it is now (billing is
 * off, there's no course): the server's sentence (`cantFire`), on a
 * starter before it's used and on an automation in the list.
 */
export function CantFireNote({ reason }: { reason: string }) {
  return (
    <p className="flex items-start gap-1.5 text-(--fr-warning) leading-[1.5]">
      <TriangleAlert aria-hidden className="mt-[3px] size-3 shrink-0" />
      <span>{reason}</span>
    </p>
  );
}

/**
 * Sending isn't ready: each email step is recorded as skipped, with why,
 * and the person moves on to the next step.
 */
export function EmailNotice({
  email,
}: {
  email: { ready: boolean; reason: string | null };
}) {
  if (email.ready) return null;
  const reason = email.reason?.trim().replace(/[.\s]+$/, "");
  return (
    <Alert tone="warning">
      {reason
        ? `Emails are skipped until sending is ready: ${reason}. Other steps still run.`
        : "Emails are skipped until sending is ready. Other steps still run."}
    </Alert>
  );
}
