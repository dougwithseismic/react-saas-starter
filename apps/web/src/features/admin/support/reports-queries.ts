/*
 * Admin → Support → Reports' read (PRD 143, part B1): how the team did over
 * the last 7, 30 or 90 days, and the same figures as a CSV. The routes and
 * shapes are in packages/contracts/src/support-reports.ts.
 */
import { type SupportReportDays, supportReportSchema } from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { supportKey } from "./queries";

const reports = "/api/admin/support/reports";

export const reportsKey = [...supportKey, "reports"] as const;

export const supportReportOptions = (days: SupportReportDays) =>
  queryOptions({
    queryKey: [...reportsKey, days],
    queryFn: ({ signal }) =>
      api(`${reports}?days=${days}`, supportReportSchema, signal),
    // A new range keeps the last one on screen, dimmed, until it comes.
    placeholderData: keepPreviousData,
  });

/** The CSV of the same range: a row per day, then a row per person. */
export const supportReportCsvHref = (days: SupportReportDays) =>
  `${reports}.csv?days=${days}`;

/**
 * Every conversation as a zip (PRD 143, part B2), built like a person's own
 * export (../../data-export) and downloaded by the admin who asked.
 */
export const supportExportPath = "/api/admin/support/export";
