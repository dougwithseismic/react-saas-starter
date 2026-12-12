/*
 * Admin alerts (PRD 48): the moments that need an admin, posted to a Slack
 * incoming webhook or any HTTPS webhook. Producers call `enqueue` with a key
 * that makes each event go out once; `deliver` posts what's due and retries
 * failures with backoff until the last attempt.
 */
import { randomUUID } from "node:crypto";
import {
  type AlertDelivery,
  type AlertEvent,
  type AlertSettings,
  type AlertSettingsUpdate,
  type AlertTest,
  alertEventIds,
  alertEvents,
  alertLimits,
} from "@repo/contracts";
import { and, type Database, desc, eq, lte, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { BillingHooks } from "../billing/hooks.js";

const settingsId = "alerts";
/** Waits after each failed attempt; the last attempt marks it failed. */
const backoff = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
/** How long a claimed delivery is held before another run may try it. */
const claimFor = 5 * 60_000;
const timeout = 8_000;

export type AlertMessage = {
  /** Makes the event go out once, e.g. `experiment.ready:<id>`. */
  key: string;
  title: string;
  body?: string;
  /** A path in the app (`/admin/...`) or a full address. */
  url?: string | null;
};

type Options = {
  appOrigin: string;
  fetch?: typeof fetch;
  now?: () => Date;
  logger?: Pick<Logger, "warn" | "info">;
  /** Private and local addresses are refused unless this is set (tests). */
  allowPrivateHosts?: boolean;
};

const quiet = { warn() {}, info() {} };

/** Slack's incoming webhooks live here; anything else gets plain JSON. */
function kind(url: string) {
  return new URL(url).hostname === "hooks.slack.com" ? "slack" : "webhook";
}

/** The host and the last characters: enough to recognise, never to use. */
export function maskWebhook(url: string) {
  const parsed = new URL(url);
  const path = `${parsed.pathname}${parsed.search}`;
  return `${parsed.host}/…${path.length > 4 ? path.slice(-4) : ""}`;
}

/** Refuses local and private addresses, so alerts can't probe the network. */
function privateHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  )
    return true;
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  return (
    host === "::" ||
    host === "::1" ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80")
  );
}

/** Slack's mrkdwn treats these three as control characters. */
const slackText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** An amount in the currency's smallest unit, as Stripe sends it. */
function money(amount: number, currency: string) {
  const format = new Intl.NumberFormat("en", {
    style: "currency",
    currency: currency.toUpperCase(),
  });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(amount / 10 ** digits);
}

function iso(value: Date | null) {
  return value ? value.toISOString() : null;
}

const applied = " applied to be an affiliate";

/**
 * An alert's title as the caller reads it: a read-only account sees the
 * applicant of a real affiliate application by their initials and any
 * email masked (PRD 114).
 */
function shownTitle(
  row: { event: string; key: string; title: string },
  privacy: Privacy,
) {
  const affiliateId = row.key.split(":")[1];
  if (row.event === "affiliate.applied" && !privacy.shows(affiliateId))
    return row.title.endsWith(applied)
      ? `${privacy.name(row.title.slice(0, -applied.length))}${applied}`
      : `Someone${applied}`;
  return privacy.emailsIn(row.title);
}

export function createAlerts(db: Database, options: Options) {
  const send = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const logger = options.logger ?? quiet;
  const link = (url: string | null | undefined) =>
    url ? new URL(url, options.appOrigin).toString() : null;

  async function current() {
    const [row] = await db
      .select({
        webhookUrl: schema.alertSettings.webhookUrl,
        muted: schema.alertSettings.muted,
      })
      .from(schema.alertSettings)
      .where(eq(schema.alertSettings.id, settingsId))
      .limit(1);
    return row ?? { webhookUrl: "", muted: [] as string[] };
  }

  /** Posts one message; resolves with an error to show, or null. */
  async function post(
    webhookUrl: string,
    message: { event: string; title: string; body: string; url: string | null },
  ): Promise<string | null> {
    const text = [
      `*${slackText(message.title)}*`,
      message.body ? slackText(message.body) : null,
      message.url ? `<${message.url}|Open it>` : null,
    ]
      .filter(Boolean)
      .join("\n");
    const payload =
      kind(webhookUrl) === "slack"
        ? { text }
        : {
            event: message.event,
            title: message.title,
            body: message.body,
            url: message.url,
            text,
          };
    try {
      const response = await send(webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        redirect: "manual",
        signal: AbortSignal.timeout(timeout),
      });
      if (response.ok) return null;
      const detail = (await response.text().catch(() => ""))
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
      return `The webhook answered ${response.status}${detail ? `: ${detail}` : ""}`;
    } catch (error) {
      return error instanceof Error && error.name === "TimeoutError"
        ? "The webhook didn't answer within 8 seconds"
        : "The webhook couldn't be reached";
    }
  }

  const alerts = {
    /**
     * Queues an alert unless no webhook is set or the event is turned off,
     * then posts it straight away. Never throws: alerts must not fail the
     * work that raised them.
     */
    async enqueue(event: AlertEvent, message: AlertMessage) {
      try {
        const settings = await current();
        if (!settings.webhookUrl || settings.muted.includes(event)) return;
        const [queued] = await db
          .insert(schema.alertDeliveries)
          .values({
            id: randomUUID(),
            key: message.key,
            event,
            title: message.title,
            body: message.body ?? "",
            url: link(message.url),
            nextAttemptAt: now(),
          })
          .onConflictDoNothing({ target: schema.alertDeliveries.key })
          .returning({ id: schema.alertDeliveries.id });
        if (queued) await alerts.deliver();
      } catch (error) {
        logger.warn(
          { event, errorName: error instanceof Error ? error.name : "Error" },
          "Queueing an admin alert failed",
        );
      }
    },

    /** Posts every due delivery once; failures wait and try again. */
    async deliver() {
      const at = now();
      const { webhookUrl } = await current();
      const due = await db
        .select({ id: schema.alertDeliveries.id })
        .from(schema.alertDeliveries)
        .where(
          and(
            eq(schema.alertDeliveries.status, "pending"),
            lte(schema.alertDeliveries.nextAttemptAt, at),
          ),
        )
        .orderBy(schema.alertDeliveries.nextAttemptAt)
        .limit(20);
      let sent = 0;
      for (const { id } of due) {
        // Claim it, so another run or replica doesn't post it too.
        const [row] = await db
          .update(schema.alertDeliveries)
          .set({ nextAttemptAt: new Date(at.getTime() + claimFor) })
          .where(
            and(
              eq(schema.alertDeliveries.id, id),
              eq(schema.alertDeliveries.status, "pending"),
              lte(schema.alertDeliveries.nextAttemptAt, at),
            ),
          )
          .returning();
        if (!row) continue;
        const error = webhookUrl
          ? await post(webhookUrl, row)
          : "No webhook is set";
        const attempts = row.attempts + 1;
        const done = now();
        await db
          .update(schema.alertDeliveries)
          .set(
            error === null
              ? { status: "sent", attempts, sentAt: done, lastError: null }
              : {
                  status:
                    attempts >= alertLimits.attempts ? "failed" : "pending",
                  attempts,
                  lastError: error,
                  nextAttemptAt: new Date(
                    done.getTime() +
                      (backoff[attempts - 1] ?? backoff.at(-1) ?? 0),
                  ),
                },
          )
          .where(eq(schema.alertDeliveries.id, id));
        if (error === null) sent += 1;
        else
          logger.warn(
            { event: row.event, attempts, error },
            "An admin alert didn't send",
          );
      }
      return { due: due.length, sent };
    },

    /** The channel's address, for forms' Slack destinations (PRD 74). */
    async channel() {
      return (await current()).webhookUrl || null;
    },

    async settings(privacy: Privacy = fullView): Promise<AlertSettings> {
      const [settings, deliveries, [failed]] = await Promise.all([
        current(),
        db
          .select()
          .from(schema.alertDeliveries)
          .orderBy(desc(schema.alertDeliveries.createdAt))
          .limit(alertLimits.recent),
        db
          .select({ n: sql<number>`count(*)::int` })
          .from(schema.alertDeliveries)
          .where(eq(schema.alertDeliveries.status, "failed")),
      ]);
      return {
        webhook: settings.webhookUrl
          ? {
              masked: maskWebhook(settings.webhookUrl),
              kind: kind(settings.webhookUrl),
            }
          : null,
        events: alertEventIds.map((id) => ({
          id,
          ...alertEvents[id],
          on: !settings.muted.includes(id),
        })),
        deliveries: deliveries.map(
          (row): AlertDelivery => ({
            id: row.id,
            event: row.event as AlertEvent,
            title: shownTitle(row, privacy),
            url: row.url,
            status: row.status as AlertDelivery["status"],
            attempts: row.attempts,
            lastError: row.lastError,
            createdAt: row.createdAt.toISOString(),
            sentAt: iso(row.sentAt),
            nextAttemptAt: row.nextAttemptAt.toISOString(),
          }),
        ),
        failed: failed?.n ?? 0,
      };
    },

    async update(input: AlertSettingsUpdate, userId: string) {
      if (input.webhookUrl) {
        const { hostname } = new URL(input.webhookUrl);
        if (!options.allowPrivateHosts && privateHost(hostname))
          throw new HTTPException(400, {
            message: "Use a public https:// address",
          });
      }
      const change = {
        ...(input.webhookUrl === undefined
          ? {}
          : { webhookUrl: input.webhookUrl }),
        ...(input.muted === undefined ? {} : { muted: input.muted }),
        updatedAt: now(),
        updatedBy: userId,
      };
      await db
        .insert(schema.alertSettings)
        .values({ id: settingsId, ...change })
        .onConflictDoUpdate({ target: schema.alertSettings.id, set: change });
      return alerts.settings();
    },

    /** Sends a test message now, without queueing it. */
    async test(): Promise<AlertTest> {
      const { webhookUrl } = await current();
      if (!webhookUrl) return { ok: false, error: "No webhook is set" };
      const error = await post(webhookUrl, {
        event: "test",
        title: "Alerts are working",
        body: "This is a test from Admin → Alerts. Alerts you leave on will arrive here.",
        url: link("/admin/alerts"),
      });
      return { ok: error === null, error };
    },

    /** Tries a failed delivery again from the start. */
    async retry(id: string) {
      const [row] = await db
        .update(schema.alertDeliveries)
        .set({ status: "pending", attempts: 0, nextAttemptAt: now() })
        .where(
          and(
            eq(schema.alertDeliveries.id, id),
            eq(schema.alertDeliveries.status, "failed"),
          ),
        )
        .returning({ id: schema.alertDeliveries.id });
      if (!row)
        throw new HTTPException(404, {
          message: "That alert isn't waiting to be retried",
        });
      await alerts.deliver();
      return alerts.settings();
    },

    /** Billing's listener: a failed payment, once per invoice. */
    hooks: {
      invoicePaymentFailed: [
        async (failed, _tx, context) => {
          context.afterCommit(() => {
            void alerts.enqueue("payment.failed", {
              key: `payment.failed:${failed.invoiceId}`,
              title: "A customer's payment failed",
              body: `${failed.organizationName ?? "An organisation"} owes ${money(failed.amountDue, failed.currency)}. Your payment provider is retrying the payment.`,
              url: "/admin/subscriptions",
            });
          });
        },
      ],
    } satisfies BillingHooks,
  };
  return alerts;
}
export type Alerts = ReturnType<typeof createAlerts>;
