import { evaluatedFlagsSchema, featureFlagListSchema } from "@repo/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { adminKey } from "../admin/queries";

export const flagsKey = ["flags"] as const;
export const adminFlagsKey = [...adminKey, "flags"] as const;

/** Evaluated runtime feature flags for the current visitor/session/org/plan. */
export const flagsOptions = queryOptions({
  queryKey: flagsKey,
  queryFn: ({ signal }) => api("/api/flags", evaluatedFlagsSchema, signal),
  staleTime: 30_000,
});

/** Admin list of every runtime feature flag and its targeting configuration. */
export const adminFlagsOptions = queryOptions({
  queryKey: adminFlagsKey,
  queryFn: ({ signal }) =>
    api("/api/admin/flags", featureFlagListSchema, signal),
});

/** TanStack Query hook returning all evaluated flags for the current caller. */
export function useFlags() {
  return useQuery(flagsOptions);
}

/**
 * Evaluates a single runtime feature flag by key, returning `fallback`
 * (`false` by default) while loading or if the flag does not exist.
 */
export function useFlag(key: string, fallback = false): boolean {
  const { data } = useFlags();
  return data?.flags[key] ?? fallback;
}
