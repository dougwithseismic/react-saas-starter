import { ssoSettingsSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const ssoPath = (organisationId: string) =>
  `/api/organizations/${encodeURIComponent(organisationId)}/sso`;
export const ssoKey = (organisationId: string) =>
  ["sso", organisationId] as const;
export const ssoOptions = (organisationId: string) =>
  queryOptions({
    queryKey: ssoKey(organisationId),
    queryFn: ({ signal }) =>
      api(ssoPath(organisationId), ssoSettingsSchema, signal),
    enabled: !!organisationId,
    // A 403 (not an owner) won't change by asking again.
    retry: false,
  });
