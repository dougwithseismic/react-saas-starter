/*
 * Automations (PRD 82): the weekly report, the publish notification (part A)
 * and the site audit (part B), each sent to the channels an admin picked:
 * email through the account sender, the Slack channel from Admin → Alerts, and one
 * endpoint from Admin → Integrations. Every run is logged with each
 * channel's outcome. A tick every minute sends the report and starts the
 * audit when they're due (claimed in `job_runs`, so once across servers) and
 * reads new publishes from the audit log. An audit in progress is a
 * "running" row in `automation_runs`, one per recipe across servers, with its
 * progress; it becomes the run when it ends.
 */
import { randomUUID } from "node:crypto";
import {
  type Automation,
  type AutomationChannelResult,
  type AutomationChannels,
  type AutomationList,
  type AutomationRecipe,
  type AutomationRun,
  type AutomationRunList,
  type AutomationSchedule,
  type AutomationTrigger,
  type AutomationUpdate,
  automationLimits,
  automationRecipeIds,
  automationRecipes,
  automationRunStatus,
  automationUpdateSchema,
  defaultAutomationChannels,
  defaultAutomationSchedule,
  type EmailBlock,
  type PublishedItem,
  type SiteAudit,
  type SiteAuditProgress,
  type SiteAuditStart,
  type SiteAuditState,
  type SiteAuditSummary,
  siteAuditLimits,
  siteAuditProgressSchema,
  siteAuditSchema,
  type WeeklyReport,
  webhookHeaders,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  lt,
  ne,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { maskWebhook } from "../alerts/service.js";
import {
  createEmailSender,
  emailConfigured,
  emailSetupHint,
  type TransactionalEmail,
} from "../auth/email.js";
import type { BillingHooks } from "../billing/hooks.js";
import type { AddressPolicy } from "../webhooks/address.js";
import { sendWebhook, signatureHeader } from "../webhooks/send.js";
import { maskWebhookUrl } from "../webhooks/service.js";
import { SiteAuditTimeout, siteAudit } from "./audit.js";
import {
  auditBlocks,
  auditSlack,
  auditSubject,
  auditSummary,
  auditText,
  sampleAudit,
} from "./audit-message.js";
import { createLinkProbe, type LinkProbe } from "./links.js";
import {
  publishBatchEnd,
  publishedBetween,
  publishesBetween,
  publishSlack,
  publishSummary,
  publishText,
  publishTitle,
  samplePublish,
} from "./publishes.js";
import {
  reportBlocks,
  reportSlack,
  reportSubject,
  reportSummary,
  reportText,
  weeklyReport,
} from "./report.js";

const weeklyJob = "automations.weekly-report";
const auditJob = "automations.site-audit";
/** Each scheduled recipe's claim in `job_runs`. */
const scheduleJobs: Partial<Record<AutomationRecipe, string>> = {
  "weekly-report": weeklyJob,
  "site-audit": auditJob,
};
const cursorJob = "automations.publish-cursor";
const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;
/** A report a server missed goes this late at most. */
const graceMs = dayMs;
/** Never two scheduled reports this close, however the schedule changes. */
const minGapMs = 4 * dayMs;
/** Publishes are read this far behind the clock, so none commit late. */
const settleMs = 5_000;
const userAgent = "SaaS-Starter-Automations/1.0";

const quiet = { warn() {}, info() {} };
/** What a run that couldn't finish says, in the run log and on the page. */
const auditFailed =
  "The audit stopped before it finished, so nothing was sent. Run it again; if it keeps stopping, the server log says why.";
const auditTimedOut = `The audit took longer than ${siteAuditLimits.timeLimitMinutes} minutes, so it stopped and nothing was sent. Run it again; if it keeps stopping, the server log says why.`;
const auditAbandoned =
  "The audit stopped answering, perhaps because the server restarted, so nothing was sent. Run it again.";
/** The run status of an audit in progress; never in the run log. */
const running = "running";
const minuteMs = 60_000;
const clip = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;
/** An error's message for the server log, never shown to visitors. */
const reasonOf = (error: unknown) =>
  clip(error instanceof Error ? error.message : String(error), 300);

type Row = typeof schema.automations.$inferSelect;
type RunRow = typeof schema.automationRuns.$inferSelect;
type Settings = {
  enabled: boolean;
  enabledAt: Date | null;
  schedule: AutomationSchedule;
  channels: AutomationChannels;
  /** The site audit's stale-content nudge, in days. */
  staleDays: number;
  updatedAt: Date | null;
};

/** What a run sends, in each channel's shape. */
type Message = {
  event: string;
  title: string;
  summary: string;
  /** Blocks for the email brand to draw (PRD 145); the body is the text part. */
  email: { subject: string; body: string; blocks?: EmailBlock[]; url: string };
  slack: { text: string; blocks: unknown[] };
  data: Record<string, unknown>;
};

/** The latest time the schedule fell due at or before `at`. */
export function lastDue(schedule: AutomationSchedule, at: Date) {
  const due = new Date(
    Date.UTC(
      at.getUTCFullYear(),
      at.getUTCMonth(),
      at.getUTCDate(),
      schedule.hour,
    ),
  );
  due.setUTCDate(
    due.getUTCDate() - ((at.getUTCDay() - schedule.weekday + 7) % 7),
  );
  if (due > at) due.setUTCDate(due.getUTCDate() - 7);
  return due;
}

export type AutomationsDeps = {
  alerts: { channel(): Promise<string | null> };
  sendEmail?: (message: TransactionalEmail) => Promise<void>;
  /** The HTTP post to Slack and webhooks; replaced in tests. */
  post?: typeof sendWebhook;
  policy?: AddressPolicy;
  /** The site audit's check of a link to another site; replaced in tests. */
  probe?: LinkProbe;
  now?: () => Date;
  logger?: Pick<Logger, "warn" | "info">;
};

export function createAutomations(
  db: Database,
  env: Environment,
  deps: AutomationsDeps,
) {
  const now = deps.now ?? (() => new Date());
  const logger = deps.logger ?? quiet;
  const post = deps.post ?? sendWebhook;
  const policy = deps.policy ?? {};
  const probe = deps.probe ?? createLinkProbe(policy);
  const sendEmail = deps.sendEmail ?? createEmailSender(env);
  const origin = env.APP_ORIGIN;
  /** The name from Admin → Site settings, or the product's. */
  async function siteName() {
    const [row] = await db
      .select({ name: schema.siteSettings.name })
      .from(schema.siteSettings)
      .limit(1);
    return row?.name.trim() || env.APP_NAME;
  }
  const emailReady = () =>
    emailConfigured(env)
      ? null
      : `Email isn't set up on this server: add ${emailSetupHint(env)} to send it`;
  const link = (path: string) => new URL(path, origin).toString();

  function settingsOf(row: Row | undefined): Settings {
    return row
      ? {
          enabled: row.enabled,
          enabledAt: row.enabledAt,
          schedule: { weekday: row.weekday, hour: row.hour },
          channels: {
            email: {
              ...defaultAutomationChannels.email,
              ...row.channels.email,
            },
            slack: {
              ...defaultAutomationChannels.slack,
              ...row.channels.slack,
            },
            webhook: {
              ...defaultAutomationChannels.webhook,
              ...row.channels.webhook,
            },
          },
          staleDays: row.options.staleDays ?? siteAuditLimits.staleDays,
          updatedAt: row.updatedAt,
        }
      : {
          enabled: false,
          enabledAt: null,
          schedule: defaultAutomationSchedule,
          channels: defaultAutomationChannels,
          staleDays: siteAuditLimits.staleDays,
          updatedAt: null,
        };
  }

  async function load(
    recipe: AutomationRecipe,
    executor: Database | Transaction = db,
  ) {
    const [row] = await executor
      .select()
      .from(schema.automations)
      .where(eq(schema.automations.id, recipe));
    return settingsOf(row);
  }

  /** A saved audit, with defaults for fields added since it was saved. */
  function auditIn(saved: unknown): SiteAudit | null {
    const parsed = siteAuditSchema.safeParse(saved);
    return parsed.success ? parsed.data : ((saved as SiteAudit) ?? null);
  }

  /** An audit's counts for the run log: its problems stay on the server. */
  function auditOf(audit: SiteAudit | SiteAuditSummary): SiteAuditSummary {
    const {
      checkedAt,
      staleDays,
      checked,
      counts,
      externalLinks,
      externalChecked,
      externalSkipped,
    } = audit;
    return {
      checkedAt,
      staleDays,
      checked,
      counts,
      externalLinks,
      externalChecked,
      externalSkipped,
    };
  }

  /** A run's columns, the stored audit's problems left out: the run log shows counts. */
  const runColumns = {
    id: schema.automationRuns.id,
    recipe: schema.automationRuns.recipe,
    trigger: schema.automationRuns.trigger,
    status: schema.automationRuns.status,
    summary: schema.automationRuns.summary,
    channels: schema.automationRuns.channels,
    output: sql<
      Record<string, unknown>
    >`case when ${schema.automationRuns.output}->'audit' ? 'pages' then jsonb_set(${schema.automationRuns.output}, '{audit}', (${schema.automationRuns.output}->'audit') - 'pages' - 'stale') else ${schema.automationRuns.output} end`,
    actorEmail: schema.automationRuns.actorEmail,
    createdAt: schema.automationRuns.createdAt,
  };

  function runDto(row: Omit<RunRow, "eventIds">): AutomationRun {
    const output = row.output as AutomationRun["output"];
    return {
      id: row.id,
      recipe: row.recipe as AutomationRecipe,
      trigger: row.trigger as AutomationTrigger,
      status: row.status as AutomationRun["status"],
      summary: row.summary,
      channels: row.channels,
      output: output.audit
        ? { ...output, audit: auditOf(output.audit) }
        : output,
      actorEmail: row.actorEmail,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /* Channels ------------------------------------------------------------ */

  /** The admins picked who are still admins and not banned, by email. */
  async function recipients(adminIds: string[]) {
    if (!adminIds.length) return [];
    return db
      .select({ email: schema.user.email, name: schema.user.name })
      .from(schema.user)
      .where(
        and(
          inArray(schema.user.id, adminIds),
          eq(schema.user.role, "admin"),
          eq(schema.user.banned, false),
        ),
      );
  }

  async function viaEmail(
    channels: AutomationChannels,
    message: Message,
  ): Promise<AutomationChannelResult> {
    const result = (
      status: AutomationChannelResult["status"],
      target: string | null,
      detail: string | null,
    ): AutomationChannelResult => ({
      channel: "email",
      status,
      target,
      detail,
    });
    const people = await recipients(channels.email.adminIds);
    const target = people.map((person) => person.email).join(", ") || null;
    const missing = emailReady();
    if (missing) return result("skipped", target, missing);
    if (!people.length)
      return result(
        "skipped",
        null,
        channels.email.adminIds.length
          ? "None of the people picked is an admin any more"
          : "Pick at least one admin to email",
      );
    const missed: string[] = [];
    for (const person of people) {
      try {
        await sendEmail({
          kind: "notice",
          email: person.email,
          name: person.name,
          url: message.email.url,
          subject: message.email.subject,
          body: message.email.body,
          ...(message.email.blocks ? { blocks: message.email.blocks } : {}),
        });
      } catch (error) {
        missed.push(person.email);
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "An automation email failed",
        );
      }
    }
    if (!missed.length) return result("sent", target, null);
    if (missed.length === people.length)
      return result(
        "failed",
        target,
        "The email provider didn't accept the email",
      );
    return result(
      "sent",
      target,
      clip(`Not sent to ${missed.join(", ")}`, 300),
    );
  }

  async function viaSlack(message: Message): Promise<AutomationChannelResult> {
    const url = await deps.alerts.channel();
    if (!url)
      return {
        channel: "slack",
        status: "skipped",
        target: null,
        detail: "No Slack channel yet: set one in Admin → Alerts",
      };
    const target = maskWebhook(url);
    const slack = URL.parse(url)?.hostname === "hooks.slack.com";
    const body = slack
      ? message.slack
      : {
          event: message.event,
          title: message.title,
          text: message.summary,
          data: message.data,
        };
    const sent = await post({
      url,
      body: JSON.stringify(body),
      headers: { "user-agent": userAgent },
      policy,
    });
    if (sent.detail)
      logger.info({ detail: sent.detail }, "The alerts address was refused");
    if (sent.ok)
      return { channel: "slack", status: "sent", target, detail: null };
    const who = slack ? "Slack" : "The webhook";
    return {
      channel: "slack",
      status: "failed",
      target,
      detail: sent.statusCode
        ? `${who} answered ${sent.statusCode}${sent.responseSnippet ? `: ${clip(sent.responseSnippet.replace(/\s+/g, " "), 120)}` : ""}`
        : (sent.error ?? `${who} couldn't be reached`),
    };
  }

  async function viaWebhook(
    channels: AutomationChannels,
    message: Message,
  ): Promise<AutomationChannelResult> {
    const skipped = (detail: string, target: string | null = null) =>
      ({ channel: "webhook", status: "skipped", target, detail }) as const;
    const id = channels.webhook.endpointId;
    if (!id) return skipped("Pick an endpoint from Admin → Integrations");
    const [endpoint] = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(eq(schema.webhookEndpoints.id, id));
    if (!endpoint)
      return skipped("That endpoint was deleted in Admin → Integrations");
    const target =
      endpoint.description || (URL.parse(endpoint.url)?.host ?? "Webhook");
    if (!endpoint.enabled)
      return skipped(
        "That endpoint is turned off in Admin → Integrations",
        target,
      );
    const created = now();
    const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
    const body = JSON.stringify({
      id: eventId,
      type: message.event,
      created: Math.floor(created.getTime() / 1000),
      data: message.data,
    });
    const sent = await post({
      url: endpoint.url,
      body,
      headers: {
        "user-agent": userAgent,
        [webhookHeaders.signature]: signatureHeader(
          endpoint.secret,
          Math.floor(created.getTime() / 1000),
          body,
        ),
        [webhookHeaders.id]: eventId,
        [webhookHeaders.event]: message.event,
      },
      policy,
    });
    if (sent.detail)
      logger.info(
        { endpointId: endpoint.id, detail: sent.detail },
        "A webhook address was refused",
      );
    return sent.ok
      ? { channel: "webhook", status: "sent", target, detail: null }
      : {
          channel: "webhook",
          status: "failed",
          target,
          detail: sent.error ?? "The endpoint couldn't be reached",
        };
  }

  /** Keeps each recipe's newest runs; older ones go. */
  async function prune(recipe: AutomationRecipe) {
    await db.execute(sql`
      delete from automation_runs
      where recipe = ${recipe} and id not in (
        select id from automation_runs where recipe = ${recipe}
        order by created_at desc, id desc
        limit ${automationLimits.runsKept}
      )`);
  }

  /** Logs a run, keeping each recipe's newest. */
  async function saveRun(
    recipe: AutomationRecipe,
    trigger: AutomationTrigger,
    status: AutomationRun["status"],
    summary: string,
    channels: AutomationChannelResult[],
    output: Record<string, unknown>,
    actorEmail: string | null,
    eventIds: string[] = [],
  ) {
    const [row] = await db
      .insert(schema.automationRuns)
      .values({
        id: `run_${randomUUID().replaceAll("-", "")}`,
        recipe,
        trigger,
        status,
        summary: clip(summary, 500),
        channels,
        output,
        actorEmail,
        eventIds,
        createdAt: now(),
      })
      .returning();
    await prune(recipe);
    if (!row) throw new Error("The run wasn't saved");
    return runDto(row);
  }

  /** Sends to every channel that's on: each one's outcome. */
  async function send(
    recipe: AutomationRecipe,
    trigger: AutomationTrigger,
    settings: Settings,
    message: Message,
  ) {
    const { channels } = settings;
    const results = await Promise.all([
      channels.email.on ? viaEmail(channels, message) : null,
      channels.slack.on ? viaSlack(message) : null,
      channels.webhook.on ? viaWebhook(channels, message) : null,
    ]);
    const done = results.filter(
      (result): result is AutomationChannelResult => result !== null,
    );
    const status = automationRunStatus(done);
    if (status === "failed" || status === "partial")
      logger.warn(
        {
          recipe,
          trigger,
          failed: done
            .filter((result) => result.status === "failed")
            .map((result) => result.channel),
        },
        "An automation didn't send everywhere",
      );
    return { status, results: done };
  }

  /**
   * Sends to every channel that's on, then logs the run, with the outbox
   * events it reacted to (the delivery log lists it under each).
   */
  async function run(
    recipe: AutomationRecipe,
    trigger: AutomationTrigger,
    settings: Settings,
    message: Message,
    output: Record<string, unknown>,
    actorEmail: string | null = null,
    eventIds: string[] = [],
  ) {
    const { status, results } = await send(recipe, trigger, settings, message);
    return saveRun(
      recipe,
      trigger,
      status,
      message.summary,
      results,
      output,
      actorEmail,
      eventIds,
    );
  }

  /* Recipes ------------------------------------------------------------- */

  function reportMessage(
    report: WeeklyReport,
    site: string,
    test: boolean,
  ): Message {
    const url = link("/admin/analytics?range=7");
    const options = { site, url, test };
    return {
      event: "automation.weekly_report",
      title: `${test ? "Test: " : ""}${reportSubject(report, site)}`,
      summary: reportSummary(report),
      email: {
        subject: `${test ? "Test: " : ""}${reportSubject(report, site)}`,
        body: reportText(report, options),
        blocks: reportBlocks(report),
        url,
      },
      slack: reportSlack(report, options),
      data: { ...(test ? { test: true } : {}), report, url },
    };
  }

  function publishMessage(items: PublishedItem[], test: boolean): Message {
    const title = publishTitle(items, test);
    const url =
      items.length === 1 && items[0] ? items[0].url : link("/admin/pages");
    return {
      event: "automation.pages_published",
      title,
      summary: publishSummary(items),
      email: { subject: title, body: publishText(items, test), url },
      slack: publishSlack(items, test),
      data: { ...(test ? { test: true } : {}), published: items },
    };
  }

  function auditMessage(
    audit: SiteAudit,
    site: string,
    test: boolean,
  ): Message {
    const url = link("/admin/automations?recipe=site-audit");
    const options = { site, url, test };
    const subject = auditSubject(audit, site, test);
    return {
      event: "automation.site_audit",
      title: subject,
      summary: auditSummary(audit),
      email: {
        subject,
        body: auditText(audit, options),
        blocks: auditBlocks(audit),
        url,
      },
      slack: auditSlack(audit, options),
      data: { ...(test ? { test: true } : {}), audit, url },
    };
  }

  const auditRuns = schema.automationRuns;
  const isAudit = eq(auditRuns.recipe, "site-audit");

  /** Gives up audits still running past the limit: their server stopped. */
  async function expireAudits(at = now()) {
    const gaveUp = await db
      .update(auditRuns)
      .set({
        status: "failed",
        summary: "The audit couldn't finish",
        output: { error: auditAbandoned },
      })
      .where(
        and(
          isAudit,
          eq(auditRuns.status, running),
          lt(
            auditRuns.createdAt,
            new Date(at.getTime() - siteAuditLimits.staleRunMinutes * minuteMs),
          ),
        ),
      )
      .returning({ id: auditRuns.id });
    for (const row of gaveUp)
      logger.warn({ runId: row.id }, "A site audit stopped answering");
  }

  /** Ends the running row as the run: what it found and sent, or why it stopped. */
  async function endAudit(
    runId: string,
    end: {
      status: AutomationRun["status"];
      summary: string;
      channels: AutomationChannelResult[];
      output: Record<string, unknown>;
    },
  ) {
    const [row] = await db
      .update(auditRuns)
      .set({ ...end, summary: clip(end.summary, 500), createdAt: now() })
      .where(and(eq(auditRuns.id, runId), eq(auditRuns.status, running)))
      .returning();
    if (row?.output.audit) {
      // Only the newest audit keeps its problems; older runs keep counts.
      await db.execute(sql`
        update automation_runs
        set output = jsonb_set(output, '{audit}', (output->'audit') - 'pages' - 'stale')
        where recipe = 'site-audit' and id <> ${runId}
          and output->'audit' ? 'pages'`);
    }
    await prune("site-audit");
    if (row) return runDto(row);
    // Given up while it ran (it took far too long): the row says so.
    const [current] = await db
      .select()
      .from(auditRuns)
      .where(eq(auditRuns.id, runId));
    if (!current) throw new Error("The run wasn't saved");
    return runDto(current);
  }

  /** Reads the site, sends what it found and ends the running row. */
  async function finishAudit(
    runId: string,
    progress: SiteAuditProgress,
  ): Promise<AutomationRun> {
    const trigger = progress.trigger;
    let written = performance.now();
    const settings = await load("site-audit");
    let audit: SiteAudit;
    try {
      audit = await siteAudit(db, {
        origin,
        now: now(),
        staleDays: settings.staleDays,
        timeLimitMs: siteAuditLimits.timeLimitMinutes * minuteMs,
        probe,
        async onProgress(checked, total, links) {
          // At most once a second, and as each stage starts and ends: the
          // pages, then the links to other sites.
          const first = checked === 0 || (links && !progress.links);
          const last = links
            ? links.checked === links.total
            : checked === total;
          progress.checked = checked;
          progress.total = total;
          if (links) progress.links = links;
          const at = performance.now();
          if (!first && !last && at - written < 1000) return;
          written = at;
          await db
            .update(auditRuns)
            .set({ output: { progress } })
            .where(and(eq(auditRuns.id, runId), eq(auditRuns.status, running)));
        },
        onPageError(page, error) {
          logger.warn(
            { ...page, pageId: page.id, reason: reasonOf(error) },
            "The site audit couldn't check a page",
          );
        },
      });
    } catch (error) {
      logger.warn(
        {
          errorName: error instanceof Error ? error.name : "Error",
          reason: reasonOf(error),
        },
        "The site audit couldn't finish",
      );
      return endAudit(runId, {
        status: "failed",
        summary: "The audit couldn't finish",
        channels: [],
        output: {
          error:
            error instanceof SiteAuditTimeout ? auditTimedOut : auditFailed,
        },
      });
    }
    const message = auditMessage(audit, await siteName(), trigger === "test");
    const { status, results } = await send(
      "site-audit",
      trigger,
      settings,
      message,
    );
    return endAudit(runId, {
      status,
      summary: message.summary,
      channels: results,
      output: { audit },
    });
  }

  /** The audit this server is running, once it has the running row. */
  let auditing: Promise<AutomationRun | null> | null = null;

  /**
   * Starts the site audit unless one is running on any server: the
   * "running" row is unique per recipe, so only one start wins. Resolves
   * once it has started (true) or found one running (false); the audit goes
   * on in the background, and a failure is saved as a failed run.
   */
  async function startAuditRun(
    trigger: AutomationTrigger,
    actorEmail: string | null = null,
  ) {
    if (auditing) return false;
    await expireAudits();
    const progress: SiteAuditProgress = {
      startedAt: now().toISOString(),
      checked: 0,
      total: 0,
      startedBy: actorEmail,
      trigger,
    };
    const runId = `run_${randomUUID().replaceAll("-", "")}`;
    const [claimed] = await db
      .insert(auditRuns)
      .values({
        id: runId,
        recipe: "site-audit",
        trigger,
        status: running,
        summary: "Running",
        channels: [],
        output: { progress },
        actorEmail,
        createdAt: now(),
      })
      .onConflictDoNothing()
      .returning({ id: auditRuns.id });
    if (!claimed) return false;
    auditing = finishAudit(runId, progress)
      .catch(async (error) => {
        logger.warn(
          {
            errorName: error instanceof Error ? error.name : "Error",
            reason: reasonOf(error),
          },
          "The site audit's run wasn't saved",
        );
        await endAudit(runId, {
          status: "failed",
          summary: "The audit couldn't finish",
          channels: [],
          output: { error: auditFailed },
        }).catch(() => null);
        return null;
      })
      .finally(() => {
        auditing = null;
      });
    return true;
  }

  async function sendReport(
    trigger: AutomationTrigger,
    settings: Settings,
    actorEmail: string | null = null,
  ) {
    const [report, site] = await Promise.all([
      weeklyReport(db, now()),
      siteName(),
    ]);
    return run(
      "weekly-report",
      trigger,
      settings,
      reportMessage(report, site, trigger === "test"),
      { report },
      actorEmail,
    );
  }

  /** Claims this week's run, or says it isn't due or another run has it. */
  async function claimWeek(job: string, at: Date, due: Date) {
    const rows = await db
      .insert(schema.jobRuns)
      .values({ name: job, lastRunAt: at })
      .onConflictDoUpdate({
        target: schema.jobRuns.name,
        set: { lastRunAt: at },
        setWhere: sql`${schema.jobRuns.lastRunAt} < ${new Date(due.getTime() - minGapMs).toISOString()}`,
      })
      .returning({ name: schema.jobRuns.name });
    return rows.length > 0;
  }

  async function scheduledReport(at: Date) {
    const settings = await load("weekly-report");
    if (!settings.enabled || !settings.enabledAt) return "off" as const;
    const due = lastDue(settings.schedule, at);
    if (
      due < settings.enabledAt ||
      at.getTime() - due.getTime() > graceMs ||
      !(await claimWeek(weeklyJob, at, due))
    )
      return "not-due" as const;
    await sendReport("schedule", settings);
    return "sent" as const;
  }

  /**
   * The site audit on its schedule, claimed the way the report is. Only its
   * start is awaited: the tick goes on to the report and publishes.
   */
  async function scheduledAudit(at: Date) {
    const settings = await load("site-audit");
    if (!settings.enabled || !settings.enabledAt) return "off" as const;
    const due = lastDue(settings.schedule, at);
    if (
      due < settings.enabledAt ||
      at.getTime() - due.getTime() > graceMs ||
      !(await claimWeek(auditJob, at, due))
    )
      return "not-due" as const;
    // One already running (a Run now) stands in for this week's.
    return (await startAuditRun("schedule"))
      ? ("started" as const)
      : ("running" as const);
  }

  /**
   * Moves the publish cursor to a few seconds ago and sends what was
   * published since, when the recipe is on. The cursor moves with one
   * compare-and-set, so one server sends each batch.
   */
  async function newPublishes(at: Date) {
    const until = new Date(at.getTime() - settleMs);
    const [cursor] = await db
      .select({ at: schema.jobRuns.lastRunAt })
      .from(schema.jobRuns)
      .where(eq(schema.jobRuns.name, cursorJob));
    if (!cursor) {
      // First tick: start from now, never with old publishes.
      await db
        .insert(schema.jobRuns)
        .values({ name: cursorJob, lastRunAt: until })
        .onConflictDoNothing();
      return null;
    }
    if (until <= cursor.at) return null;
    const end = await publishBatchEnd(db, cursor.at, until);
    const moved = await db
      .update(schema.jobRuns)
      .set({ lastRunAt: end })
      .where(
        and(
          eq(schema.jobRuns.name, cursorJob),
          eq(schema.jobRuns.lastRunAt, cursor.at),
        ),
      )
      .returning({ name: schema.jobRuns.name });
    if (!moved.length) return null;
    const settings = await load("publish-notification");
    if (!settings.enabled) return null;
    const { items, eventIds } = await publishesBetween(
      db,
      origin,
      cursor.at,
      end,
    );
    if (!items.length) return null;
    return run(
      "publish-notification",
      "event",
      settings,
      publishMessage(items, false),
      { published: items },
      null,
      eventIds,
    );
  }

  async function adminOptions() {
    const [admins, slackUrl, endpoints] = await Promise.all([
      db
        .select({
          id: schema.user.id,
          name: schema.user.name,
          email: schema.user.email,
        })
        .from(schema.user)
        .where(
          and(eq(schema.user.role, "admin"), eq(schema.user.banned, false)),
        )
        .orderBy(schema.user.name, schema.user.email),
      deps.alerts.channel(),
      db
        .select({
          id: schema.webhookEndpoints.id,
          url: schema.webhookEndpoints.url,
          description: schema.webhookEndpoints.description,
          enabled: schema.webhookEndpoints.enabled,
        })
        .from(schema.webhookEndpoints)
        .orderBy(schema.webhookEndpoints.createdAt),
    ]);
    const missing = emailReady();
    return {
      admins,
      email: { ready: !missing, missing },
      slack: slackUrl
        ? {
            masked: maskWebhook(slackUrl),
            kind:
              URL.parse(slackUrl)?.hostname === "hooks.slack.com"
                ? ("slack" as const)
                : ("webhook" as const),
          }
        : { masked: null, kind: null },
      webhooks: endpoints.map((endpoint) => ({
        id: endpoint.id,
        name:
          endpoint.description || (URL.parse(endpoint.url)?.host ?? "Webhook"),
        url: maskWebhookUrl(endpoint.url),
        enabled: endpoint.enabled,
      })),
    };
  }

  let ticking = false;

  const automations = {
    async list(): Promise<AutomationList> {
      const [rows, lastRuns, options, claims] = await Promise.all([
        db.select().from(schema.automations),
        db
          .selectDistinctOn([schema.automationRuns.recipe], runColumns)
          .from(schema.automationRuns)
          .where(ne(schema.automationRuns.status, running))
          .orderBy(
            schema.automationRuns.recipe,
            desc(schema.automationRuns.createdAt),
          ),
        adminOptions(),
        db
          .select({ name: schema.jobRuns.name, at: schema.jobRuns.lastRunAt })
          .from(schema.jobRuns)
          .where(inArray(schema.jobRuns.name, [weeklyJob, auditJob])),
      ]);
      const at = now();
      // The next due time, skipping one that would come within four days of
      // the last run (as after moving the day), as the tick does.
      const nextRun = (id: AutomationRecipe, schedule: AutomationSchedule) => {
        const last = claims.find((claim) => claim.name === scheduleJobs[id]);
        let next = lastDue(schedule, at).getTime() + 7 * dayMs;
        if (last && next - last.at.getTime() <= minGapMs) next += 7 * dayMs;
        return new Date(next).toISOString();
      };
      return {
        automations: automationRecipeIds.map((id): Automation => {
          const recipe = automationRecipes[id];
          const settings = settingsOf(rows.find((row) => row.id === id));
          const scheduled = recipe.trigger === "schedule";
          const last = lastRuns.find((row) => row.recipe === id);
          return {
            id,
            label: recipe.label,
            description: recipe.description,
            trigger: recipe.trigger,
            enabled: settings.enabled,
            schedule: scheduled ? settings.schedule : null,
            staleDays: id === "site-audit" ? settings.staleDays : null,
            channels: settings.channels,
            nextRunAt:
              scheduled && settings.enabled
                ? nextRun(id, settings.schedule)
                : null,
            lastRun: last ? runDto(last) : null,
            updatedAt: settings.updatedAt?.toISOString() ?? null,
          };
        }),
        options,
      };
    },

    async update(
      recipe: AutomationRecipe,
      raw: AutomationUpdate,
      userId: string,
    ) {
      const input = automationUpdateSchema.parse(raw);
      if (input.schedule && automationRecipes[recipe].trigger !== "schedule")
        throw new HTTPException(400, {
          message:
            "This automation runs when something happens, not on a schedule",
        });
      if (input.staleDays !== undefined && recipe !== "site-audit")
        throw new HTTPException(400, {
          message: "Only the site audit lists pages to refresh",
        });
      await db.transaction(async (tx) => {
        // One change at a time per automation: two quick edits from the page
        // would otherwise each write back the other's old channels.
        await tx.execute(
          sql`select pg_advisory_xact_lock(82, hashtext(${recipe}))`,
        );
        const current = await load(recipe, tx);
        const email = { ...current.channels.email, ...input.channels?.email };
        if (input.channels?.email?.adminIds) {
          // Only admins can be picked, so a list can't hold anyone else.
          const admins = await tx
            .select({ id: schema.user.id })
            .from(schema.user)
            .where(
              and(
                inArray(schema.user.id, input.channels.email.adminIds),
                eq(schema.user.role, "admin"),
              ),
            );
          const ids = new Set(admins.map((admin) => admin.id));
          email.adminIds = input.channels.email.adminIds.filter((id) =>
            ids.has(id),
          );
        }
        const webhook = {
          ...current.channels.webhook,
          ...input.channels?.webhook,
        };
        if (input.channels?.webhook?.endpointId) {
          const [endpoint] = await tx
            .select({ id: schema.webhookEndpoints.id })
            .from(schema.webhookEndpoints)
            .where(
              eq(schema.webhookEndpoints.id, input.channels.webhook.endpointId),
            );
          if (!endpoint)
            throw new HTTPException(400, {
              message: "That webhook doesn't exist; pick one from the list",
            });
        }
        const channels: AutomationChannels = {
          email,
          slack: { ...current.channels.slack, ...input.channels?.slack },
          webhook,
        };
        const at = now();
        const enabled = input.enabled ?? current.enabled;
        const schedule = input.schedule ?? current.schedule;
        const values = {
          enabled,
          // Turning it on starts the schedule from now: no catching up.
          enabledAt:
            enabled && !current.enabled
              ? at
              : enabled
                ? current.enabledAt
                : null,
          weekday: schedule.weekday,
          hour: schedule.hour,
          channels,
          options:
            recipe === "site-audit"
              ? { staleDays: input.staleDays ?? current.staleDays }
              : {},
          updatedBy: userId,
          updatedAt: at,
        };
        await tx
          .insert(schema.automations)
          .values({ id: recipe, ...values })
          .onConflictDoUpdate({ target: schema.automations.id, set: values });
      });
      const list = await automations.list();
      const saved = list.automations.find((entry) => entry.id === recipe);
      if (!saved) throw new Error("The automation wasn't saved");
      return saved;
    },

    /**
     * What a recipe emails, marked as a test: this week's figures, the
     * latest audit (or a sample before the first) and a sample publish.
     * Admin → Emails draws it in the brand and sends a test of it (PRD 145).
     */
    async sampleEmail(
      recipe: AutomationRecipe,
      by: { id: string; email: string; name: string },
    ) {
      const site = await siteName();
      if (recipe === "weekly-report")
        return reportMessage(await weeklyReport(db, now()), site, true).email;
      if (recipe === "site-audit") {
        const { audit } = await automations.latestAudit();
        return auditMessage(audit ?? sampleAudit(), site, true).email;
      }
      return publishMessage([samplePublish(origin, by)], true).email;
    },

    /** Runs a recipe now, on its channels, whether it's on or not. */
    async test(
      recipe: AutomationRecipe,
      actor: { id: string; email: string; name: string },
    ) {
      // The audit has Run now instead, which answers before it finishes.
      if (recipe === "site-audit")
        throw new HTTPException(400, {
          message:
            "The site audit has no test send: use Run now, which runs it for real",
        });
      const settings = await load(recipe);
      if (recipe === "weekly-report")
        return sendReport("test", settings, actor.email);
      // The latest real publish, or a sample when there's none yet.
      const [latest] = await db
        .select({ at: schema.appEvents.occurredAt })
        .from(schema.appEvents)
        .where(
          and(
            eq(schema.appEvents.name, "page.published"),
            eq(schema.appEvents.test, false),
          ),
        )
        .orderBy(desc(schema.appEvents.occurredAt))
        .limit(1);
      const items = latest
        ? await publishedBetween(
            db,
            origin,
            new Date(latest.at.getTime() - 1),
            // A millisecond either side of the event's own time.
            new Date(latest.at.getTime() + 1),
          )
        : [];
      const published = items.length
        ? items.slice(-1)
        : [
            samplePublish(origin, {
              id: actor.id,
              email: actor.email,
              name: actor.name,
            }),
          ];
      return run(
        recipe,
        "test",
        settings,
        publishMessage(published, true),
        { published },
        actor.email,
      );
    },

    async runs(
      recipe: AutomationRecipe,
      limit: number,
    ): Promise<AutomationRunList> {
      const kept = and(
        eq(schema.automationRuns.recipe, recipe),
        ne(schema.automationRuns.status, running),
      );
      const [rows, [total]] = await Promise.all([
        db
          .select(runColumns)
          .from(schema.automationRuns)
          .where(kept)
          .orderBy(
            desc(schema.automationRuns.createdAt),
            desc(schema.automationRuns.id),
          )
          .limit(limit),
        db.select({ n: count() }).from(schema.automationRuns).where(kept),
      ]);
      return { runs: rows.map(runDto), total: total?.n ?? 0 };
    },

    /** This week's numbers, exactly as the report would send them now. */
    preview: () => weeklyReport(db, now()),

    /**
     * Starts the site audit for an admin's Run now and answers at once with
     * its progress, or says one is already running and who started it; the
     * page polls `latestAudit` until it's done.
     */
    async startAudit(actorEmail: string): Promise<SiteAuditStart> {
      const started = await startAuditRun("manual", actorEmail);
      return { ...(await automations.latestAudit()), alreadyRunning: !started };
    },

    /** Waits for the audit in progress on this server, if any (tests, shutdown). */
    async auditSettled() {
      await auditing;
    },

    /**
     * The latest audit that finished, with its problems; the one running
     * now on any server; and why the latest run stopped, when it did.
     */
    async latestAudit(): Promise<SiteAuditState> {
      const newest = (where: ReturnType<typeof and>) =>
        db
          .select()
          .from(auditRuns)
          .where(and(isAudit, where))
          .orderBy(desc(auditRuns.createdAt), desc(auditRuns.id))
          .limit(1);
      const ended = ne(auditRuns.status, running);
      const [[current], [latest], [finished]] = await Promise.all([
        newest(eq(auditRuns.status, running)),
        newest(ended),
        newest(and(ended, sql`${auditRuns.output}->'audit' ? 'pages'`)),
      ]);
      const progress = current
        ? siteAuditProgressSchema.safeParse(current.output.progress)
        : null;
      const error = latest?.output.error;
      return {
        // Read through the schema, so a run saved before a field was added
        // gets its default.
        audit: finished ? auditIn(finished.output.audit) : null,
        run: finished ? runDto(finished) : null,
        running: current
          ? progress?.success
            ? progress.data
            : {
                startedAt: current.createdAt.toISOString(),
                checked: 0,
                total: 0,
                startedBy: current.actorEmail,
                trigger: current.trigger as AutomationTrigger,
              }
          : null,
        failed:
          latest && !latest.output.audit && typeof error === "string"
            ? { at: latest.createdAt.toISOString(), message: error }
            : null,
      };
    },

    /** Due reports and new publishes; the server calls this every minute. */
    async tick() {
      if (ticking) return;
      ticking = true;
      const at = now();
      try {
        for (const [name, work] of [
          ["weekly report", () => scheduledReport(at)],
          ["publish notification", () => newPublishes(at)],
          ["stale site audits", () => expireAudits(at)],
          ["site audit", () => scheduledAudit(at)],
        ] as const)
          try {
            await work();
          } catch (error) {
            logger.warn(
              {
                name,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "An automation failed; the next tick tries again",
            );
          }
      } finally {
        ticking = false;
      }
    },

    /** For tests: run one part of the tick at a given time. */
    scheduledReport,
    newPublishes,
    scheduledAudit,
    expireAudits,

    /** Billing's listener: each paid invoice, once, for the report's revenue. */
    hooks: {
      invoicePaid: [
        // In a savepoint that never throws, like the other listeners: the
        // report's revenue must not fail a Stripe webhook or its commission.
        async (paid, tx) => {
          try {
            await tx.transaction(async (savepoint) => {
              await savepoint
                .insert(schema.paidInvoices)
                .values({
                  invoiceId: paid.invoiceId,
                  organizationId: paid.organizationId,
                  amountPaid: paid.amountPaid,
                  tax: paid.tax,
                  currency: paid.currency.toLowerCase(),
                  paidAt: paid.paidAt,
                })
                .onConflictDoNothing({
                  target: schema.paidInvoices.invoiceId,
                });
            });
          } catch (error) {
            logger.warn(
              {
                invoiceId: paid.invoiceId,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "Recording a paid invoice for the weekly report failed",
            );
          }
        },
      ],
      invoiceRefunded: [
        // What has come back from its payment, so return on ad spend counts
        // revenue net of it (PRD 103, part B). A refund carries Stripe's
        // running total of refunds: the highest seen wins, as events can come
        // out of order. A lost chargeback carries its own amount, added once
        // (the webhook runs each event once), up to what was paid.
        async (refund, tx) => {
          const { amountPaid, amountRefunded } = schema.paidInvoices;
          try {
            await tx.transaction(async (savepoint) => {
              await savepoint
                .update(schema.paidInvoices)
                .set({
                  amountRefunded:
                    refund.reason === "chargeback"
                      ? sql`least(${amountPaid}, ${amountRefunded} + ${refund.amountRefunded})`
                      : sql`greatest(${amountRefunded}, ${refund.amountRefunded})`,
                })
                .where(eq(schema.paidInvoices.invoiceId, refund.invoiceId));
            });
          } catch (error) {
            logger.warn(
              {
                invoiceId: refund.invoiceId,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "Recording an invoice's refund failed",
            );
          }
        },
      ],
    } satisfies BillingHooks,
  };
  return automations;
}
export type Automations = ReturnType<typeof createAutomations>;
