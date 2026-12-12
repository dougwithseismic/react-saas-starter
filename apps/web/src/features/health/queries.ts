import {
  type ActivationStepKey,
  activationStateSchema,
  adminHealthOverviewSchema,
  adminHealthRefreshResponseSchema,
  type NpsDismissInput,
  type NpsRespondInput,
  npsPromptSchema,
  npsSubmitResultSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api, post } from "../../lib/api";

export const activationKey = (organizationId: string) =>
  ["activation", organizationId] as const;

export function activationOptions(organizationId: string) {
  return queryOptions({
    queryKey: activationKey(organizationId),
    queryFn: ({ signal }) =>
      api(
        `/api/organizations/${encodeURIComponent(organizationId)}/activation`,
        activationStateSchema,
        signal,
      ),
    enabled: Boolean(organizationId),
    retry: false,
  });
}

export function completeActivationStep(
  organizationId: string,
  stepKey: ActivationStepKey,
) {
  return post(
    `/api/organizations/${encodeURIComponent(organizationId)}/activation/${encodeURIComponent(stepKey)}/complete`,
    activationStateSchema,
    {},
  );
}

export function dismissActivation(organizationId: string, dismissed = true) {
  return post(
    `/api/organizations/${encodeURIComponent(organizationId)}/activation/dismiss`,
    activationStateSchema,
    { dismissed },
  );
}

export const npsPromptKey = ["nps", "prompt"] as const;

export const npsPromptOptions = queryOptions({
  queryKey: npsPromptKey,
  queryFn: ({ signal }) => api("/api/nps/prompt", npsPromptSchema, signal),
  retry: false,
  staleTime: 60_000,
});

export function respondNps(input: NpsRespondInput) {
  return post("/api/nps/respond", npsSubmitResultSchema, input);
}

export function dismissNps(input: NpsDismissInput = {}) {
  return post("/api/nps/dismiss", npsSubmitResultSchema, input);
}

export const adminHealthKey = ["admin", "health"] as const;

export const adminHealthOptions = queryOptions({
  queryKey: adminHealthKey,
  queryFn: ({ signal }) =>
    api("/api/admin/health", adminHealthOverviewSchema, signal),
  retry: false,
});

export function refreshAdminHealth() {
  return post(
    "/api/admin/health/refresh",
    adminHealthRefreshResponseSchema,
    {},
  );
}
