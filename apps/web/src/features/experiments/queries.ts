import {
  describeGoal,
  type Experiment,
  type ExperimentGoal,
  type ExperimentSegment,
  type ExperimentStatus,
  type ExperimentVariant,
  type ExperimentVariantInput,
  experimentDashboardSchema,
  experimentListSchema,
  experimentResultsSchema,
  experimentSchema,
  experimentSegmentResultsSchema,
  variantKeys,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api, post } from "../../lib/api";
import { adminKey } from "../admin/queries";

export const experimentsKey = [...adminKey, "experiments"] as const;

export const experimentsOptions = queryOptions({
  queryKey: experimentsKey,
  queryFn: ({ signal }) =>
    api("/api/admin/experiments", experimentListSchema, signal),
});

export const dashboardOptions = queryOptions({
  queryKey: [...experimentsKey, "dashboard"],
  queryFn: ({ signal }) =>
    api("/api/admin/experiments/dashboard", experimentDashboardSchema, signal),
  // Live tests move; refresh while the page is open.
  refetchInterval: 60_000,
});

export const experimentPath = (id: string) =>
  `/api/admin/experiments/${encodeURIComponent(id)}`;

export const experimentOptions = (id: string) =>
  queryOptions({
    queryKey: [...experimentsKey, id],
    queryFn: ({ signal }) => api(experimentPath(id), experimentSchema, signal),
  });

export const resultsOptions = (id: string, status: ExperimentStatus) =>
  queryOptions({
    queryKey: [...experimentsKey, id, "results"],
    queryFn: ({ signal }) =>
      api(`${experimentPath(id)}/results`, experimentResultsSchema, signal),
    // Running tests move; refresh while the page is open.
    refetchInterval: status === "running" ? 30_000 : false,
  });

export const segmentsOptions = (
  id: string,
  segment: ExperimentSegment,
  status: ExperimentStatus,
) =>
  queryOptions({
    queryKey: [...experimentsKey, id, "segments", segment],
    queryFn: ({ signal }) =>
      api(
        `${experimentPath(id)}/segments?segment=${segment}`,
        experimentSegmentResultsSchema,
        signal,
      ),
    refetchInterval: status === "running" ? 60_000 : false,
  });

/**
 * Variants as the detail page edits them. Trees are left out: the server keeps
 * each variant's tree, and a new page variant starts from the page.
 */
export function variantInputs(
  variants: ExperimentVariant[],
): ExperimentVariantInput[] {
  return variants.map(({ id, key, name, weight }) => ({
    id,
    key,
    name,
    weight,
  }));
}

export function saveVariants(
  experiment: Experiment,
  variants: ExperimentVariantInput[],
) {
  return post(
    experimentPath(experiment.id),
    experimentSchema,
    { variants },
    "PATCH",
  );
}

export const statusCopy: Record<ExperimentStatus, string> = {
  draft: "Draft",
  running: "Running",
  paused: "Paused",
  completed: "Completed",
};

export function goalCopy(goal: ExperimentGoal) {
  switch (goal.type) {
    case "click":
      return `Clicks a link to ${goal.value}`;
    case "visit":
      return `Visits ${goal.value}`;
    case "signup":
      return "Creates an account";
    case "subscribe":
      return "Starts a paid subscription";
    case "events":
      return describeGoal(goal);
  }
}

export const percent = (value: number, digits = 1) =>
  `${(value * 100).toFixed(digits)}%`;

export const signedPercent = (value: number) =>
  `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;

export const count = (value: number) => value.toLocaleString("en-GB");

/** How long a test ran, or has run so far: "Under an hour", "3 days". */
export function durationCopy(startedAt: string | null, endedAt: string | null) {
  if (!startedAt) return "—";
  const elapsed =
    (endedAt ? Date.parse(endedAt) : Date.now()) - Date.parse(startedAt);
  const hours = Math.floor(elapsed / 36e5);
  const days = Math.floor(hours / 24);
  return hours < 1
    ? "Under an hour"
    : hours < 24
      ? `${hours} hour${hours === 1 ? "" : "s"}`
      : `${days} day${days === 1 ? "" : "s"}`;
}

/** The series position of a variant, from its key (a is 0). */
export const keyIndex = (key: string) => variantKeys.indexOf(key);

/** A scheduled start or stop in the admin's own time zone: "Mon 2 Dec, 09:00". */
export const scheduleTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** What happens next on its own: "Starts Tue 3 Mar, 09:00" or "Stops …". */
export function scheduleCopy(test: {
  status: ExperimentStatus;
  startsAt: string | null;
  endsAt: string | null;
}) {
  if (test.status === "draft" && test.startsAt)
    return `Starts ${scheduleTime(test.startsAt)}`;
  if (test.status === "running" && test.endsAt)
    return `Stops ${scheduleTime(test.endsAt)}`;
  return null;
}

/** "28 Nov" from a YYYY-MM-DD day. */
export const shortDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
