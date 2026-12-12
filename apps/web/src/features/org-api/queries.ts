import {
  orgApiKeyListSchema,
  orgWebhookDeliveryListSchema,
  orgWebhookEndpointListSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const orgApiKey = (organizationId: string) =>
  ["org-api", organizationId] as const;

export const orgApiBasePath = (organizationId: string) =>
  `/api/organizations/${encodeURIComponent(organizationId)}`;

export const orgApiKeysOptions = (organizationId: string) =>
  queryOptions({
    queryKey: [...orgApiKey(organizationId), "keys"] as const,
    queryFn: ({ signal }) =>
      api(
        `${orgApiBasePath(organizationId)}/api-keys`,
        orgApiKeyListSchema,
        signal,
      ),
    enabled: Boolean(organizationId),
    retry: false,
  });

export const orgWebhooksOptions = (organizationId: string) =>
  queryOptions({
    queryKey: [...orgApiKey(organizationId), "webhooks"] as const,
    queryFn: ({ signal }) =>
      api(
        `${orgApiBasePath(organizationId)}/webhooks`,
        orgWebhookEndpointListSchema,
        signal,
      ),
    enabled: Boolean(organizationId),
    retry: false,
  });

export const orgWebhookDeliveriesOptions = (
  organizationId: string,
  endpointId?: string,
) =>
  queryOptions({
    queryKey: [
      ...orgApiKey(organizationId),
      "deliveries",
      endpointId ?? "all",
    ] as const,
    queryFn: ({ signal }) =>
      api(
        endpointId
          ? `${orgApiBasePath(organizationId)}/webhooks/${encodeURIComponent(endpointId)}/deliveries`
          : `${orgApiBasePath(organizationId)}/webhooks/deliveries`,
        orgWebhookDeliveryListSchema,
        signal,
      ),
    enabled: Boolean(organizationId),
    retry: false,
  });
