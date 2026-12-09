/*
 * The weekly report (PRD 82, part A): the last 7 whole UTC days against the
 * 7 before, from the data the app already keeps. Admin → Automations'
 * preview and every send use `weeklyReport`, so they always agree.
 */
import {
  automationLimits,
  type EmailBlock,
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
  const [visitors, pages, answers, signUps, revenue, broken] =
    await Promise.all([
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
      // Short links whose destination failed the daily check (PRD 148).
      db.execute<{
        key: string;
        destination: string;
        reason: string | null;
      }>(sql`
      select key, destination, health_reason as reason
      from short_links
      where health_state = 'broken' and archived_at is null
      order by key
      limit ${automationLimits.topPages * 2}`),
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
    ...(broken.rows.length
      ? {
          brokenLinks: broken.rows.map((row) => ({
            key: row.key,
            destination: row.destination,
            reason: row.reason ?? "Broken",
          })),
        }
      : {}),
  };
}

/** A broken short link as a line: "/go/menu → /spring-menu (Not published)". */
const brokenLine = (link: NonNullable<WeeklyReport["brokenLinks"]>[number]) =>
  `/go/${link.key} → ${clip(link.destination, 80)} (${link.reason})`;

/* What each channel gets ------------------------------------------------ */

const number = (value: number) => value.toLocaleString("en");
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
    ...(report.brokenLinks?.length
      ? ["", "Broken short links", ...report.brokenLinks.map(brokenLine)]
      : []),
    "",
    `Analytics: ${url}`,
  ].join("\n");
}

/**
 * The report as the email brand draws it (PRD 145): the notice's title is
 * its subject and its button opens analytics, so these are the words between.
 */
export function reportBlocks(report: WeeklyReport): EmailBlock[] {
  const range = reportRange(report);
  return [
    { type: "paragraph", text: `Against ${range.before}.`, quiet: true },
    {
      type: "table",
      rows: reportFigures(report).map((figure) => [
        figure.label,
        figure.value,
        figure.change,
      ]),
      strong: 1,
    },
    { type: "heading", text: "Top pages" },
    report.topPages.length
      ? {
          type: "table",
          rows: report.topPages.map((page) => [
            page.path,
            `${number(page.views)} ${page.views === 1 ? "view" : "views"}`,
            formatChange(page.views, page.change),
          ]),
        }
      : { type: "paragraph", text: "No page views this week.", quiet: true },
    ...(report.brokenLinks?.length
      ? ([
          { type: "heading", text: "Broken short links" },
          {
            type: "table",
            rows: report.brokenLinks.map((link) => [
              `/go/${link.key}`,
              clip(link.destination, 60),
              link.reason,
            ]),
          },
        ] satisfies EmailBlock[])
      : []),
  ];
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
      ...(report.brokenLinks?.length
        ? [
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: `*Broken short links*\n${report.brokenLinks
                  .map((link) => slackText(brokenLine(link)))
                  .join("\n")}`.slice(0, 3000),
              },
            },
          ]
        : []),
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: `<${url}|Open analytics>` }],
      },
    ],
  };
}
