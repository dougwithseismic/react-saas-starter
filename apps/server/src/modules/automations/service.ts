/*
 * Automations (PRD 82, part A): the weekly report and the publish
 * notification, each sent to the channels an admin picked: email through
 * Loops, the Slack channel from Admin → Alerts, and one endpoint from Admin →
 * Integrations. Every run is logged with each channel's outcome. A tick
 * every minute sends the report when it's due (claimed in `job_runs`, so once
 * across servers) and reads new publishes from the audit log.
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
  type PublishedItem,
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
  type TransactionalEmail,
} from "../auth/email.js";
import type { BillingHooks } from "../billing/hooks.js";
import type { AddressPolicy } from "../webhooks/address.js";
import { sendWebhook, signatureHeader } from "../webhooks/send.js";
import { maskWebhookUrl } from "../webhooks/service.js";
import {
  publishBatchEnd,
  publishedBetween,
  publishSlack,
  publishSummary,
  publishText,
  publishTitle,
  samplePublish,
} from "./publishes.js";
import {
  reportHtml,
  reportSlack,
  reportSubject,
  reportSummary,
  reportText,
  weeklyReport,
} from "./report.js";

const weeklyJob = "automations.weekly-report";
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
const clip = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

type Row = typeof schema.automations.$inferSelect;
type RunRow = typeof schema.automationRuns.$inferSelect;
type Settings = {
  enabled: boolean;
  enabledAt: Date | null;
  schedule: AutomationSchedule;
  channels: AutomationChannels;
  updatedAt: Date | null;
};

/** What a run sends, in each channel's shape. */
type Message = {
  event: string;
  title: string;
  summary: string;
  email: { subject: string; body: string; html?: string; url: string };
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
    emailConfigured(env, "notice")
      ? null
      : "Email isn't set up on this server: add LOOPS_API_KEY and LOOPS_NOTICE_TEMPLATE_ID to send it";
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
          updatedAt: row.updatedAt,
        }
      : {
          enabled: false,
          enabledAt: null,
          schedule: defaultAutomationSchedule,
          channels: defaultAutomationChannels,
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

  function runDto(row: RunRow): AutomationRun {
    return {
      id: row.id,
      recipe: row.recipe as AutomationRecipe,
      trigger: row.trigger as AutomationTrigger,
      status: row.status as AutomationRun["status"],
      summary: row.summary,
      channels: row.channels,
      output: row.output as AutomationRun["output"],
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
          ...(message.email.html ? { html: message.email.html } : {}),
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
      return result("failed", target, "Loops didn't accept the email");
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

  /** Sends to every channel that's on, then logs the run. */
  async function run(
    recipe: AutomationRecipe,
    trigger: AutomationTrigger,
    settings: Settings,
    message: Message,
    output: AutomationRun["output"],
    actorEmail: string | null = null,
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
    const [row] = await db
      .insert(schema.automationRuns)
      .values({
        id: `run_${randomUUID().replaceAll("-", "")}`,
        recipe,
        trigger,
        status,
        summary: clip(message.summary, 500),
        channels: done,
        output,
        actorEmail,
        createdAt: now(),
      })
      .returning();
    // The newest runs of each recipe are kept; older ones go now.
    await db.execute(sql`
      delete from automation_runs
      where recipe = ${recipe} and id not in (
        select id from automation_runs where recipe = ${recipe}
        order by created_at desc, id desc
        limit ${automationLimits.runsKept}
      )`);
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
    if (!row) throw new Error("The run wasn't saved");
    return runDto(row);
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
        html: reportHtml(report, options),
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

  /** Claims this week's report, or says it isn't due or another run has it. */
  async function claimWeek(at: Date, due: Date) {
    const rows = await db
      .insert(schema.jobRuns)
      .values({ name: weeklyJob, lastRunAt: at })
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
      !(await claimWeek(at, due))
    )
      return "not-due" as const;
    await sendReport("schedule", settings);
    return "sent" as const;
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
    const items = await publishedBetween(db, origin, cursor.at, end);
    if (!items.length) return null;
    return run(
      "publish-notification",
      "event",
      settings,
      publishMessage(items, false),
      { published: items },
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
      const [rows, lastRuns, options, [weekly]] = await Promise.all([
        db.select().from(schema.automations),
        db
          .selectDistinctOn([schema.automationRuns.recipe])
          .from(schema.automationRuns)
          .orderBy(
            schema.automationRuns.recipe,
            desc(schema.automationRuns.createdAt),
          ),
        adminOptions(),
        db
          .select({ at: schema.jobRuns.lastRunAt })
          .from(schema.jobRuns)
          .where(eq(schema.jobRuns.name, weeklyJob)),
      ]);
      const at = now();
      // The next due time, skipping one that would come within four days of
      // the last report (as after moving the day), as the tick does.
      const nextRun = (schedule: AutomationSchedule) => {
        let next = lastDue(schedule, at).getTime() + 7 * dayMs;
        if (weekly && next - weekly.at.getTime() <= minGapMs) next += 7 * dayMs;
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
            channels: settings.channels,
            nextRunAt:
              scheduled && settings.enabled ? nextRun(settings.schedule) : null,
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

    /** Runs a recipe now, on its channels, whether it's on or not. */
    async test(
      recipe: AutomationRecipe,
      actor: { id: string; email: string; name: string },
    ) {
      const settings = await load(recipe);
      if (recipe === "weekly-report")
        return sendReport("test", settings, actor.email);
      // The latest real publish, or a sample when there's none yet.
      const [latest] = await db
        .select({ createdAt: schema.auditLog.createdAt })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "page.published"))
        .orderBy(desc(schema.auditLog.createdAt))
        .limit(1);
      const items = latest
        ? await publishedBetween(
            db,
            origin,
            new Date(latest.createdAt.getTime() - 1),
            // A millisecond either side of the entry's own time.
            new Date(latest.createdAt.getTime() + 1),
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
      const [rows, [total]] = await Promise.all([
        db
          .select()
          .from(schema.automationRuns)
          .where(eq(schema.automationRuns.recipe, recipe))
          .orderBy(
            desc(schema.automationRuns.createdAt),
            desc(schema.automationRuns.id),
          )
          .limit(limit),
        db
          .select({ n: count() })
          .from(schema.automationRuns)
          .where(eq(schema.automationRuns.recipe, recipe)),
      ]);
      return { runs: rows.map(runDto), total: total?.n ?? 0 };
    },

    /** This week's numbers, exactly as the report would send them now. */
    preview: () => weeklyReport(db, now()),

    /** Due reports and new publishes; the server calls this every minute. */
    async tick() {
      if (ticking) return;
      ticking = true;
      const at = now();
      try {
        for (const [name, work] of [
          ["weekly report", () => scheduledReport(at)],
          ["publish notification", () => newPublishes(at)],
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
    } satisfies BillingHooks,
  };
  return automations;
}
export type Automations = ReturnType<typeof createAutomations>;
