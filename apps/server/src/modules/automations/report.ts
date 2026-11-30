/*
 * The weekly report (PRD 82, part A): the last 7 whole UTC days against the
 * 7 before, from the data the app already keeps. Admin → Automations'
 * preview and every send use `weeklyReport`, so they always agree.
 */
import {
  automationLimits,
  formatAmount,
  formatChange,
  formatReportDay,
  type WeeklyReport,
  weeklyChange,
  weeklyMetricKeys,
  weeklyMetricLabels,
} from "@repo/contracts";
import { type Database, sql } from "@repo/db";
import { isAppPath } from "../analytics/metrics.js";

const dayMs = 24 * 60 * 60 * 1000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const int = (value: unknown) => Number(value ?? 0);

/** The report's week: the 7 days ending yesterday (UTC), and the 7 before. */
export function reportWindow(now: Date) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const span = automationLimits.days * dayMs;
  return {
    from: new Date(today - span),
    to: new Date(today),
    previousFrom: new Date(today - 2 * span),
  };
}

export async function weeklyReport(
  db: Database,
  now: Date,
): Promise<WeeklyReport> {
  const { from, to, previousFrom } = reportWindow(now);
  // Each count for both weeks in one pass: `current` from `from`, `previous`
  // before it.
  const split = (column: ReturnType<typeof sql.raw>) => ({
    current: sql`${column} >= ${from}`,
    window: sql`${column} >= ${previousFrom} and ${column} < ${to}`,
  });
  const views = split(sql.raw("occurred_at"));
  const created = split(sql.raw("created_at"));
  const paid = split(sql.raw("paid_at"));
  const [visitors, pages, answers, signUps, revenue] = await Promise.all([
    db.execute<{ current: unknown; previous: unknown }>(sql`
      select
        count(distinct visitor_id) filter (where ${views.current}) as current,
        count(distinct visitor_id) filter (where not (${views.current})) as previous
      from analytics_events
      where name = 'page_viewed' and source = 'client' and ${views.window}`),
    // App screens are filtered out after, so ask for more than five.
    db.execute<{ path: string; current: unknown; previous: unknown }>(sql`
      select path,
        count(*) filter (where ${views.current}) as current,
        count(*) filter (where not (${views.current})) as previous
      from analytics_events
      where name = 'page_viewed' and source = 'client' and path is not null
        and ${views.window}
      group by path
      having count(*) filter (where ${views.current}) > 0
      order by 2 desc, 1
      limit 50`),
    db.execute<{ current: unknown; previous: unknown }>(sql`
      select
        count(*) filter (where ${created.current}) as current,
        count(*) filter (where not (${created.current})) as previous
      from form_submissions
      where source = 'visitor' and status <> 'spam' and ${created.window}`),
    db.execute<{ current: unknown; previous: unknown }>(sql`
      select
        count(*) filter (where ${created.current}) as current,
        count(*) filter (where not (${created.current})) as previous
      from "user"
      where ${created.window}`),
    db.execute<{ currency: string; current: unknown; previous: unknown }>(sql`
      select lower(currency) as currency,
        coalesce(sum(amount_paid - tax) filter (where ${paid.current}), 0) as current,
        coalesce(sum(amount_paid - tax) filter (where not (${paid.current})), 0) as previous
      from paid_invoices
      where ${paid.window}
      group by 1
      order by 2 desc, 1`),
  ]);
  const counts = {
    visitors: visitors.rows[0],
    formAnswers: answers.rows[0],
    signUps: signUps.rows[0],
  };
  return {
    period: {
      from: day(from.getTime()),
      to: day(to.getTime() - dayMs),
      previousFrom: day(previousFrom.getTime()),
      previousTo: day(from.getTime() - dayMs),
    },
    metrics: weeklyMetricKeys.map((key) => {
      const current = int(counts[key]?.current);
      const previous = int(counts[key]?.previous);
      return {
        key,
        label: weeklyMetricLabels[key],
        current,
        previous,
        change: weeklyChange(current, previous),
      };
    }),
    revenue: revenue.rows.map((row) => {
      const current = int(row.current);
      const previous = int(row.previous);
      return {
        currency: row.currency,
        current,
        previous,
        change: weeklyChange(current, previous),
      };
    }),
    topPages: pages.rows
      .filter((row) => !isAppPath(row.path))
      .slice(0, automationLimits.topPages)
      .map((row) => {
        const views = int(row.current);
        const previousViews = int(row.previous);
        return {
          path: row.path,
          views,
          previousViews,
          change: weeklyChange(views, previousViews),
        };
      }),
  };
}

/* What each channel gets ------------------------------------------------ */

const number = (value: number) => value.toLocaleString("en");
const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
/** Slack's mrkdwn treats these three as control characters. */
export const slackText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function reportRange(report: WeeklyReport) {
  const { from, to, previousFrom, previousTo } = report.period;
  return {
    week: `${formatReportDay(from)} – ${formatReportDay(to, true)}`,
    before: `${formatReportDay(previousFrom)} – ${formatReportDay(previousTo)}`,
  };
}

/** Each figure as a line: label, value and change. */
export function reportFigures(report: WeeklyReport) {
  return [
    ...report.metrics.map((metric) => ({
      label: metric.label,
      value: number(metric.current),
      change: formatChange(metric.current, metric.change),
    })),
    ...(report.revenue.length
      ? report.revenue.map((row) => ({
          label:
            report.revenue.length > 1
              ? `Revenue (${row.currency.toUpperCase()})`
              : "Revenue",
          value: formatAmount(row.current, row.currency),
          change: formatChange(row.current, row.change),
        }))
      : [{ label: "Revenue", value: "None", change: "No change" }]),
  ];
}

/** One line for the run log: "Visitors 1,240 (+12%) · Sign-ups 12 (New) …". */
export function reportSummary(report: WeeklyReport) {
  return reportFigures(report)
    .map((figure) => `${figure.label} ${figure.value} (${figure.change})`)
    .join(" · ");
}

export function reportSubject(report: WeeklyReport, site: string) {
  return `${site}: your week, ${reportRange(report).week}`;
}

export function reportText(
  report: WeeklyReport,
  { site, url, test }: { site: string; url: string; test: boolean },
) {
  const range = reportRange(report);
  return [
    `${test ? "Test: " : ""}${site}, ${range.week}, against ${range.before}.`,
    "",
    ...reportFigures(report).map(
      (figure) => `${figure.label}: ${figure.value} (${figure.change})`,
    ),
    "",
    "Top pages",
    ...(report.topPages.length
      ? report.topPages.map(
          (page, index) =>
            `${index + 1}. ${page.path}: ${number(page.views)} ${page.views === 1 ? "view" : "views"} (${formatChange(page.views, page.change)})`,
        )
      : ["No page views this week."]),
    "",
    `Analytics: ${url}`,
  ].join("\n");
}

export function reportHtml(
  report: WeeklyReport,
  { site, url, test }: { site: string; url: string; test: boolean },
) {
  const range = reportRange(report);
  const cell = "padding:6px 12px 6px 0;border-bottom:1px solid #eee;";
  const row = (cells: string[]) =>
    `<tr>${cells.map((value, index) => `<td style="${cell}${index ? "text-align:right;" : ""}">${value}</td>`).join("")}</tr>`;
  return [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;line-height:1.5;color:#111;max-width:560px">`,
    `<p style="margin:0 0 4px;color:#666">${test ? "Test · " : ""}${escapeHtml(site)}</p>`,
    `<h1 style="margin:0 0 4px;font-size:18px">Your week, ${escapeHtml(range.week)}</h1>`,
    `<p style="margin:0 0 16px;color:#666">Against ${escapeHtml(range.before)}.</p>`,
    `<table style="border-collapse:collapse;width:100%">`,
    ...reportFigures(report).map((figure) =>
      row([
        escapeHtml(figure.label),
        `<strong>${escapeHtml(figure.value)}</strong>`,
        escapeHtml(figure.change),
      ]),
    ),
    "</table>",
    `<h2 style="margin:20px 0 4px;font-size:15px">Top pages</h2>`,
    report.topPages.length
      ? [
          `<table style="border-collapse:collapse;width:100%">`,
          ...report.topPages.map((page) =>
            row([
              escapeHtml(page.path),
              `${number(page.views)} ${page.views === 1 ? "view" : "views"}`,
              escapeHtml(formatChange(page.views, page.change)),
            ]),
          ),
          "</table>",
        ].join("")
      : `<p style="margin:0;color:#666">No page views this week.</p>`,
    `<p style="margin:20px 0 0"><a href="${escapeHtml(url)}">Open analytics</a></p>`,
    "</div>",
  ].join("");
}

/** Slack's Block Kit, with `text` for notifications and old clients. */
export function reportSlack(
  report: WeeklyReport,
  { site, url, test }: { site: string; url: string; test: boolean },
) {
  const range = reportRange(report);
  const title = `${test ? "Test: " : ""}${site}, your week`;
  const figures = reportFigures(report);
  return {
    text: slackText(`${title}: ${reportSummary(report)}`),
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: title.slice(0, 150) },
      },
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `${slackText(range.week)}, against ${slackText(range.before)}`,
          },
        ],
      },
      {
        type: "section",
        fields: figures.slice(0, 10).map((figure) => ({
          type: "mrkdwn",
          text: `*${slackText(figure.label)}*\n${slackText(figure.value)}  _${slackText(figure.change)}_`,
        })),
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          // Paths come from visitors' browsers: shortened, and the section
          // kept under Slack's 3,000 characters so it can't be refused.
          text: report.topPages.length
            ? `*Top pages*\n${report.topPages
                .map(
                  (page, index) =>
                    `${index + 1}. \`${slackText(clip(page.path, 80))}\`  ${number(page.views)} ${page.views === 1 ? "view" : "views"}  _${formatChange(page.views, page.change)}_`,
                )
                .join("\n")}`.slice(0, 3000)
            : "*Top pages*\nNo page views this week.",
        },
      },
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: `<${url}|Open analytics>` }],
      },
    ],
  };
}
