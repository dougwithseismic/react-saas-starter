import {
  type Experiment,
  type ExperimentGoal,
  type ExperimentStatus,
  type ExperimentVariant,
  type ExperimentVariantInput,
  experimentListSchema,
  experimentResultsSchema,
  experimentSchema,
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
  }
}

export const percent = (value: number, digits = 1) =>
  `${(value * 100).toFixed(digits)}%`;

export const signedPercent = (value: number) =>
  `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;

export const count = (value: number) => value.toLocaleString("en-GB");
