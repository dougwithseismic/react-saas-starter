/*
 * Event reports (PRD 147, part C3): an event's Report tab and Admin →
 * Analytics → Events. Counts and money only, the same for the demo viewer.
 */
import {
  type AnalyticsWindow,
  eventReportSchema,
  eventsReportSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

const eventApi = (id: string) =>
  `/api/admin/community/events/${encodeURIComponent(id)}`;

/** Where an event's report downloads as CSV. */
export const eventReportCsvHref = (id: string) => `${eventApi(id)}/report.csv`;

export const eventReportOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin", "community", "events", id, "report"],
    queryFn: ({ signal }) =>
      api(`${eventApi(id)}/report`, eventReportSchema, signal),
    refetchInterval: 60_000,
  });

export const eventsReportOptions = (days: AnalyticsWindow) =>
  queryOptions({
    queryKey: ["admin", "analytics", "events", days],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/analytics/events?days=${days}`,
        eventsReportSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
