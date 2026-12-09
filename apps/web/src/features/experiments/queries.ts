import {
  describeGoal,
  type Experiment,
  type ExperimentAudience,
  type ExperimentContext,
  type ExperimentGoal,
  type ExperimentReward,
  type ExperimentStatus,
  type ExperimentVariant,
  type ExperimentVariantInput,
  experimentDashboardSchema,
  experimentLimits,
  experimentLinkResultsSchema,
  experimentListSchema,
  experimentResultsSchema,
  experimentSchema,
  experimentSegmentResultsSchema,
  growthOpportunitiesSchema,
  pageExperimentListSchema,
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

// The tests on a live page, for its preview bar (PRD 84).
export const pageExperimentsOptions = (slug: string) =>
  queryOptions({
    queryKey: [...experimentsKey, "on-page", slug],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/experiments/on-page?slug=${encodeURIComponent(slug)}`,
        pageExperimentListSchema,
        signal,
      ),
    // Changing a test invalidates the experiments key, so this can sit.
    staleTime: 60_000,
  });

export const dashboardOptions = queryOptions({
  queryKey: [...experimentsKey, "dashboard"],
  queryFn: ({ signal }) =>
    api("/api/admin/experiments/dashboard", experimentDashboardSchema, signal),
  // Live tests move; refresh while the page is open.
  refetchInterval: 60_000,
});

// What to test next (PRD 65), ranked on the server. A key of its own, so
// the many experiment edits that refresh experimentsKey don't re-read it:
// the server keeps the list for five minutes anyway.
export const opportunitiesKey = ["growth-opportunities"] as const;
export const opportunitiesOptions = queryOptions({
  queryKey: opportunitiesKey,
  queryFn: ({ signal }) =>
    api(
      "/api/admin/experiments/opportunities",
      growthOpportunitiesSchema,
      signal,
    ),
  // Thirty days of traffic barely moves in a few minutes.
  staleTime: 5 * 60_000,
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

/** Results by link (PRD 149): who each short link brought, and who it pinned. */
export const experimentLinksOptions = (id: string, status: ExperimentStatus) =>
  queryOptions({
    queryKey: [...experimentsKey, id, "links"],
    queryFn: ({ signal }) =>
      api(`${experimentPath(id)}/links`, experimentLinkResultsSchema, signal),
    refetchInterval: status === "running" ? 60_000 : false,
  });

export const segmentsOptions = (
  id: string,
  segment: ExperimentAudience,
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

export function goalCopy(
  goal: ExperimentGoal,
  formNames: Record<string, string> = {},
) {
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
      return describeGoal(goal, formNames);
  }
}

// A bandit's reward and audience (PRD 53), in the words the pages use.
export const rewardCopy: Record<
  ExperimentReward,
  { label: string; line: string }
> = {
  conversions: {
    label: "Conversions",
    line: "Favours the variant whose visitors reach the goal most often.",
  },
  revenue: {
    label: "Revenue",
    line: "Favours the variant that brings in the most money per visitor, from each new customer's first payment (after tax).",
  },
};
export const contextOptions = [
  "everyone",
  "device",
  "source",
  "country",
  "link",
] as const;
export type ContextOption = (typeof contextOptions)[number];
export const contextOption = (context: ExperimentContext): ContextOption =>
  context ?? "everyone";
export const contextCopy: Record<
  ContextOption,
  { label: string; line: string }
> = {
  everyone: {
    label: "Everyone",
    line: "Learns one best variant for all visitors.",
  },
  device: {
    label: "Device",
    line: "Learns a best variant for desktop, phone and tablet separately, each splitting its own visitors until every variant has enough of them.",
  },
  source: {
    label: "Source",
    line: "Learns a best variant for visitors from search, social, other sites and direct, each splitting its own visitors until every variant has enough of them.",
  },
  country: {
    label: "Country",
    line: "Learns a best variant for each country, from the country header named in Site settings. Visitors without one learn from everyone.",
  },
  link: {
    label: "Link",
    line: "Learns a best variant for each short link or QR code that sends people here, each splitting its own visitors until every variant has enough of them. Visitors who came another way learn from everyone.",
  },
};

export const percent = (value: number, digits = 1) =>
  `${(value * 100).toFixed(digits)}%`;

/**
 * The verdict of a running, paused or completed test that has no winner to
 * suggest, in the tense its status says: a completed test is over, so it
 * isn't "waiting" or "yet".
 */
export function noWinnerCopy(
  status: ExperimentStatus,
  short: number,
  leader: (Pick<ExperimentVariant, "name"> & { best: number }) | undefined,
) {
  const { minVisitors, winnerChance } = experimentLimits;
  const needs = `${percent(winnerChance, 0)} likely to be best`;
  if (status === "completed") {
    const why =
      short > 0
        ? `It ended before every variant had ${minVisitors} visitors (${short} had fewer), so no winner was suggested.`
        : `No variant reached ${needs}${leader ? `: ${leader.name} ended with ${percent(leader.best, 0)}` : ""}.`;
    return `No clear winner. ${why} You can still promote any variant with Promote.`;
  }
  if (short > 0)
    return `Waiting for data: ${short} variant${short === 1 ? " has" : "s have"} fewer than ${minVisitors} visitors. A winner is suggested once every variant has ${minVisitors} and one is ${needs}.`;
  return `No clear winner yet.${leader ? ` ${leader.name} leads with a ${percent(leader.best, 0)} chance to be best; a winner is suggested at ${percent(winnerChance, 0)}.` : ""}`;
}

export const signedPercent = (value: number) =>
  `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;

export const count = (value: number) => value.toLocaleString("en-GB");
/** "1 page", "1,200 pages". */
export const plural = (value: number, one: string, many = `${one}s`) =>
  `${count(value)} ${value === 1 ? one : many}`;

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
