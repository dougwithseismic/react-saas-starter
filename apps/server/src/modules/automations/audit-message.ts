/*
 * What the site audit sends (PRD 82, part B): the counts, the pages with the
 * most problems and the pages to refresh, in each channel's shape. The full
 * list lives in Admin → Automations; messages link there.
 */
import {
  ageText,
  type EmailBlock,
  type SiteAudit,
  type SiteAuditPage,
  siteAuditPhrases,
  siteAuditProblems,
  siteAuditSkippedText,
  siteAuditSummaryText,
  staleDaysText,
} from "@repo/contracts";
import { slackText } from "./report.js";

/** Pages and problems a message shows before "and N more". */
const shownPages = 5;
const shownIssues = 3;
const shownStale = 5;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/** "Pricing (/pricing)", "Header", "Pricing in French (/fr/pricing)". */
function pageName(page: SiteAuditPage) {
  const title = clip(page.title || page.path || "Untitled", 80);
  const language = page.language ? ` (${page.language.toUpperCase()})` : "";
  return page.path && page.path !== page.title
    ? `${title}${language}, ${page.path}`
    : `${title}${language}`;
}

const problemCount = (page: SiteAuditPage) => page.issues.length + page.more;

/**
 * Text for Slack's mrkdwn: escaped, with the characters that start bold,
 * italics, strikes and code swapped for look-alikes, so a page called
 * "*New* pricing" can't break its bold heading.
 */
const slackPlain = (text: string) =>
  slackText(
    text
      .replaceAll("*", "∗")
      .replaceAll("_", "ˍ")
      .replaceAll("~", "∼")
      .replaceAll("`", "ˋ"),
  );

/** Text inside a Slack code span, where only a backtick ends it early. */
const slackCode = (text: string) => slackText(text.replaceAll("`", "ˋ"));

/** Cuts Slack text to `max` without leaving half an `&amp;` behind. */
export function slackSlice(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const amp = cut.lastIndexOf("&");
  return amp > cut.lastIndexOf(";") ? cut.slice(0, amp) : cut;
}

export function auditSubject(audit: SiteAudit, site: string, test: boolean) {
  const problems = siteAuditProblems(audit.counts);
  return `${test ? "Test: " : ""}${site}: ${
    problems
      ? `site audit found ${plural(problems, "thing", "things")} to fix`
      : "site audit, all clear"
  }`;
}

export const auditSummary = (audit: SiteAudit) => siteAuditSummaryText(audit);

/** The opening line: what was found, or that nothing was. */
function headline(audit: SiteAudit) {
  const phrases = siteAuditPhrases(audit.counts);
  return phrases.length
    ? `${phrases.join(", ")} across ${plural(audit.pages.length + audit.pagesLeftOut, "page")}.`
    : `Nothing broken on ${plural(audit.checked.pages, "page")}: every link lands and every image has alt text.`;
}

function staleLine(audit: SiteAudit) {
  return audit.counts.stale
    ? `${plural(audit.counts.stale, "page hasn't", "pages haven't")} changed in ${staleDaysText(audit.staleDays)}.`
    : null;
}

export function auditText(
  audit: SiteAudit,
  { site, url, test }: { site: string; url: string; test: boolean },
) {
  const lines = [
    `${test ? "Test: " : ""}${site}, site audit.`,
    "",
    headline(audit),
  ];
  for (const page of audit.pages.slice(0, shownPages)) {
    lines.push("", pageName(page));
    for (const issue of page.issues.slice(0, shownIssues))
      lines.push(`- ${issue.message}`);
    const rest = problemCount(page) - Math.min(page.issues.length, shownIssues);
    if (rest > 0) lines.push(`- and ${plural(rest, "more")}`);
  }
  const morePages = audit.pages.length + audit.pagesLeftOut - shownPages;
  if (morePages > 0) lines.push("", `And ${plural(morePages, "more page")}.`);
  const stale = staleLine(audit);
  if (stale) {
    lines.push("", stale);
    for (const page of audit.stale.slice(0, shownStale))
      lines.push(
        `- ${clip(page.title, 80)}, ${page.path}: ${ageText(page.days)}`,
      );
  }
  const skipped = siteAuditSkippedText(audit);
  if (skipped) lines.push("", skipped);
  lines.push("", `See every problem: ${url}`);
  return lines.join("\n");
}

/**
 * The audit as the email brand draws it (PRD 145): the notice's title is
 * its subject and its button opens the full list, so these are the words
 * between.
 */
export function auditBlocks(audit: SiteAudit): EmailBlock[] {
  const blocks: EmailBlock[] = [{ type: "paragraph", text: headline(audit) }];
  for (const page of audit.pages.slice(0, shownPages)) {
    const rest = problemCount(page) - Math.min(page.issues.length, shownIssues);
    blocks.push(
      { type: "heading", text: pageName(page) },
      {
        type: "list",
        items: [
          ...page.issues
            .slice(0, shownIssues)
            .map((issue) => ({ text: issue.message })),
          ...(rest > 0
            ? [{ text: `and ${plural(rest, "more")}`, quiet: true }]
            : []),
        ],
      },
    );
  }
  const morePages = audit.pages.length + audit.pagesLeftOut - shownPages;
  if (morePages > 0)
    blocks.push({
      type: "paragraph",
      text: `And ${plural(morePages, "more page")}.`,
      quiet: true,
    });
  const stale = staleLine(audit);
  if (stale)
    blocks.push(
      { type: "heading", text: "Pages to refresh" },
      { type: "paragraph", text: stale, quiet: true },
      {
        type: "list",
        items: audit.stale.slice(0, shownStale).map((page) => ({
          text: `${clip(page.title, 80)}, ${page.path}: ${ageText(page.days)}`,
        })),
      },
    );
  const skipped = siteAuditSkippedText(audit);
  if (skipped) blocks.push({ type: "paragraph", text: skipped, quiet: true });
  return blocks;
}

/** An audit to show before the first has run: Admin → Emails' sample (PRD 145). */
export function sampleAudit(): SiteAudit {
  return {
    checkedAt: new Date().toISOString(),
    staleDays: 180,
    checked: { pages: 12, links: 140, images: 36 },
    counts: {
      links: 1,
      alt: 2,
      descriptions: 0,
      speed: 0,
      unreachable: 0,
      unchecked: 0,
      stale: 1,
    },
    externalLinks: 18,
    externalChecked: 18,
    externalSkipped: 0,
    pages: [
      {
        kind: "page",
        pageId: "sample",
        language: null,
        title: "Pricing",
        path: "/pricing",
        editPath: null,
        issues: [
          {
            kind: "broken-link",
            message: "The link to /pricing-old goes nowhere",
            block: null,
            target: "/pricing-old",
          },
          {
            kind: "missing-alt",
            message: "An image has no alt text",
            block: null,
            target: null,
          },
        ],
        more: 1,
      },
    ],
    stale: [
      {
        pageId: "sample-about",
        title: "About",
        path: "/about",
        editPath: "/admin/pages",
        changedAt: new Date(Date.now() - 200 * 86_400_000).toISOString(),
        days: 200,
      },
    ],
    truncated: false,
    pagesLeftOut: 0,
  };
}

/** Slack's Block Kit, each section kept under Slack's 3,000 characters. */
export function auditSlack(
  audit: SiteAudit,
  { site, url, test }: { site: string; url: string; test: boolean },
) {
  const title = `${test ? "Test: " : ""}${site}, site audit`;
  const pages = audit.pages.slice(0, shownPages).map((page) => {
    const rest = problemCount(page) - Math.min(page.issues.length, shownIssues);
    return [
      `*${slackPlain(pageName(page))}*`,
      ...page.issues
        .slice(0, shownIssues)
        .map((issue) => `• ${slackPlain(clip(issue.message, 200))}`),
      ...(rest > 0 ? [`_and ${plural(rest, "more")}_`] : []),
    ].join("\n");
  });
  const stale = staleLine(audit);
  const skipped = siteAuditSkippedText(audit);
  return {
    text: slackText(`${title}: ${auditSummary(audit)}`),
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: title.slice(0, 150) },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: slackSlice(slackPlain(headline(audit)), 3000),
        },
      },
      ...pages.map((text) => ({
        type: "section",
        text: { type: "mrkdwn", text: slackSlice(text, 3000) },
      })),
      ...(stale
        ? [
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: slackSlice(
                  [
                    `*Pages to refresh*  _${slackPlain(stale)}_`,
                    ...audit.stale
                      .slice(0, shownStale)
                      .map(
                        (page) =>
                          `• ${slackPlain(clip(page.title, 80))}, \`${slackCode(clip(page.path, 80))}\`: ${ageText(page.days)}`,
                      ),
                  ].join("\n"),
                  3000,
                ),
              },
            },
          ]
        : []),
      {
        type: "context",
        elements: [
          { type: "mrkdwn", text: `<${url}|See every problem>` },
          ...(skipped ? [{ type: "mrkdwn", text: slackPlain(skipped) }] : []),
        ],
      },
    ],
  };
}
