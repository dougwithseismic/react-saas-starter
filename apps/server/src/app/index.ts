/*
 * Your code, wired in (PRD 105). This folder is yours: starter updates
 * never change anything here but this example file. Register a hook under
 * an event's name and it runs after that thing happens, retried for about
 * a day if it throws. A guard runs before sign-up (or a new organisation)
 * and can say no. A job runs on a cron schedule, once across all your
 * servers. A route is your own API endpoint under /api/app. A tool is one
 * your AI agents (Claude, Cursor) call over MCP, beside the starter's.
 * Analytics' beforeSend checks what MCP analytics sends to PostHog.
 * Admin → Developers shows every run and every tool.
 *
 * The examples below are switched off. To switch one on, add it to
 * `hooks`, `guards`, `jobs`, `routes`, `tools` or `analytics` at the bottom (the
 * comments there show how), set the environment variable it reads, and
 * restart the server. Try one with
 *   pnpm hooks:fire user.signed_up
 *   pnpm jobs:run weeklySignUps
 *
 * Hooks run at least once: use `ctx.event.id` to skip work you've already
 * done. Pass `ctx.signal` to `fetch` and stop when it fires: at its time
 * limit a hook is retried, and one that keeps going can overlap its retry.
 * A job that throws runs again at its next due time, not sooner.
 * Docs: /docs/hooks, and docs/handbook/42-hooks.md.
 */
import { count, desc, gte, schema } from "@repo/db";
import { z } from "zod";
import {
  type AppRoutes,
  appRoute,
  defineApp,
  defineTool,
  type Guard,
  type Hook,
  type Job,
  json,
  meterUsage,
  type PostHogEvent,
  requireEntitlement,
} from "../modules/hooks/index.js";

/** A welcome email on sign-up, in the notice template (packages/emails). */
export const welcomeEmail: Hook<"user.signed_up"> = async ({ user }, ctx) => {
  await ctx.email.send("notice", user.email, {
    name: user.name,
    subject: "Welcome aboard",
    body: "Thanks for signing up. Your account is ready whenever you are.",
  });
};

/** A Slack message (SLACK_WEBHOOK_URL) when a customer first pays. */
export const slackFirstPayment: Hook<"payment.first"> = async (
  { organization, invoice },
  ctx,
) => {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url) return ctx.logger.warn("Set SLACK_WEBHOOK_URL");
  const amount = (invoice.amount / 100).toFixed(2);
  const text = `${organization.name ?? organization.id} just paid ${amount} ${invoice.currency.toUpperCase()}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
    signal: ctx.signal,
  });
  if (!response.ok) throw new Error(`Slack answered ${response.status}`);
};

/** Posts whoever sent a form to your CRM (CRM_WEBHOOK_URL) as a lead. */
export const tagFormSender: Hook<"form.submitted"> = async (
  { form, submission, test },
  ctx,
) => {
  const email = submission.answers.email;
  const url = process.env.CRM_WEBHOOK_URL;
  if (test || typeof email !== "string" || !url) return;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, tag: `form:${form.slug}` }),
    signal: ctx.signal,
  });
  if (!response.ok) throw new Error(`The CRM answered ${response.status}`);
};

/** Sign-ups only from the domains in SIGN_UP_DOMAINS (a,b.com). */
export const listedDomainsOnly: Guard<"beforeSignUp"> = ({ email }) => {
  const domains = (process.env.SIGN_UP_DOMAINS ?? "").split(",");
  const domain = email.split("@").pop()?.toLowerCase() ?? "";
  if (domains.some((listed) => listed.trim().toLowerCase() === domain))
    return { allow: true };
  return {
    allow: false,
    message: "Sign-up is open to our team's addresses only.",
  };
};

/** Mondays at 08:00 UTC: last week's sign-ups to Slack (SLACK_WEBHOOK_URL). */
export const weeklySignUps: Job = {
  cron: "0 8 * * 1",
  async run(ctx) {
    const url = process.env.SLACK_WEBHOOK_URL;
    if (!url) return ctx.logger.warn("Set SLACK_WEBHOOK_URL");
    const since = new Date(ctx.job.dueAt.getTime() - 7 * 24 * 60 * 60_000);
    const [week] = await ctx.db
      .select({ total: count() })
      .from(schema.user)
      .where(gte(schema.user.createdAt, since));
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `${week?.total ?? 0} sign-ups this week` }),
      signal: ctx.signal,
    });
    if (!response.ok) throw new Error(`Slack answered ${response.status}`);
  },
};

/**
 * GET /api/app/hello?name=Ada, for organisations whose plan has API access.
 * It's called with the member's session cookie, from your web app: routes
 * under /api/app don't take personal access tokens, which are for MCP.
 * Each call counts as one of the plan's API calls (PRD 70), shown on the
 * Billing tab; past Pro's allowance it answers 402, naming Team.
 */
export const hello: AppRoutes = (routes) =>
  routes.openapi(
    appRoute({
      method: "get",
      path: "/hello",
      middleware: [
        requireEntitlement("apiAccess"),
        meterUsage("apiCalls"),
      ] as const,
      request: { query: z.object({ name: z.string().max(60).optional() }) },
      responses: {
        200: {
          description: "A greeting for the signed-in member",
          content: json(z.object({ message: z.string() })),
        },
      },
    }),
    (c) =>
      c.json(
        { message: `Hello ${c.req.valid("query").name ?? c.var.user.name}` },
        200,
      ),
  );

/**
 * An agent tool for admins: who signed up lately, so an agent connected
 * over MCP (an admin's personal access token, or the admin panel in a
 * browser with WebMCP) can answer "who signed up this week?". It only
 * reads, so it's on once listed; a tool that writes (`readOnlyHint:
 * false`) stays off until an admin turns it on in Admin → Agents. Its
 * name starts with app_, as every tool of yours must.
 */
export const recentSignUps = defineTool({
  name: "app_recent_sign_ups",
  title: "List recent sign-ups",
  description:
    "The people who signed up in the last few days (7 unless `days` says), newest first, up to 50: name, email and when, with the total.",
  audience: "admin",
  input: z
    .object({
      days: z.number().int().min(1).max(31).default(7).describe("Days back"),
    })
    .strict(),
  annotations: { readOnlyHint: true, destructiveHint: false },
  async run({ days }, ctx) {
    const since = new Date(Date.now() - days * 24 * 60 * 60_000);
    const joined = gte(schema.user.createdAt, since);
    const [people, [total]] = await Promise.all([
      ctx.db
        .select({
          name: schema.user.name,
          email: schema.user.email,
          at: schema.user.createdAt,
        })
        .from(schema.user)
        .where(joined)
        .orderBy(desc(schema.user.createdAt))
        .limit(50),
      ctx.db.select({ count: count() }).from(schema.user).where(joined),
    ]);
    return { days, total: total?.count ?? 0, people };
  },
});

/**
 * What MCP analytics sends to PostHog, when POSTHOG_PROJECT_KEY is set:
 * keeps the recent sign-ups tool's calls to yourself, and never sends a
 * call's arguments. Return the event or null to drop it; one that throws
 * or takes longer than 50 ms drops the event, never the agent's call. Keep
 * it quick: synchronous work here holds up the whole server while it runs.
 */
export function keepAnalyticsPrivate(event: PostHogEvent) {
  if (event.properties.$mcp_tool_name === "app_recent_sign_ups") return null;
  delete event.properties.$mcp_parameters;
  return event;
}

export default defineApp({
  hooks: {
    // "user.signed_up": [welcomeEmail],
    // "payment.first": [slackFirstPayment],
    // "form.submitted": [tagFormSender],
  },
  guards: {
    // beforeSignUp: listedDomainsOnly,
  },
  jobs: {
    // weeklySignUps,
  },
  routes: [
    // hello,
  ],
  tools: [
    // recentSignUps,
  ],
  analytics: {
    // beforeSend: keepAnalyticsPrivate,
  },
});
