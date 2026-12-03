// The status page (PRD 72): the public status, its overall line for the
// footer's dot, and Admin → Status. The checks run once a minute, so the
// public reads are fresh for half a minute and polled each minute while the
// page is open.
import {
  adminStatusSchema,
  statusSchema,
  statusSummarySchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const statusKey = ["status"] as const;

export const statusOptions = queryOptions({
  queryKey: statusKey,
  queryFn: ({ signal }) => api("/api/status", statusSchema, signal),
  staleTime: 30_000,
  refetchInterval: 60_000,
  retry: false,
});

export const statusSummaryOptions = queryOptions({
  queryKey: [...statusKey, "summary"],
  queryFn: ({ signal }) =>
    api("/api/status/summary", statusSummarySchema, signal),
  staleTime: 60_000,
  retry: false,
});

export const adminStatusOptions = queryOptions({
  queryKey: ["admin", "status"],
  queryFn: ({ signal }) => api("/api/admin/status", adminStatusSchema, signal),
  refetchInterval: 60_000,
});
