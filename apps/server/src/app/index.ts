/*
 * Your code, wired in (PRD 105). This folder is yours: starter updates
 * never change anything here but this example file. Register a hook under
 * an event's name and it runs after that thing happens, retried for about
 * a day if it throws. A guard runs before sign-up (or a new organisation)
 * and can say no. A job runs on a cron schedule, once across all your
 * servers. A route is your own API endpoint under /api/app. Admin →
 * Developers shows every run.
 *
 * The examples below are switched off. To switch one on, add it to
 * `hooks`, `guards`, `jobs` or `routes` at the bottom (the comments there
 * show how), set the environment variable it reads, and restart the
 * server. Try one with
 *   pnpm hooks:fire user.signed_up
 *   pnpm jobs:run weeklySignUps
 *
 * Hooks run at least once: use `ctx.event.id` to skip work you've already
 * done. Pass `ctx.signal` to `fetch` and stop when it fires: at its time
 * limit a hook is retried, and one that keeps going can overlap its retry.
 * A job that throws runs again at its next due time, not sooner.
 * Docs: /docs/hooks, and docs/handbook/42-hooks.md.
 */
import { count, gte, schema } from "@repo/db";
import { z } from "zod";
import {
  type AppRoutes,
  appRoute,
  defineApp,
  type Guard,
  type Hook,
  type Job,
  json,
  requireEntitlement,
} from "../modules/hooks/index.js";

/** A welcome email from Loops (LOOPS_WELCOME_TEMPLATE_ID) on sign-up. */
export const welcomeEmail: Hook<"user.signed_up"> = async ({ user }, ctx) => {
  const template = process.env.LOOPS_WELCOME_TEMPLATE_ID;
  if (!template) return ctx.logger.warn("Set LOOPS_WELCOME_TEMPLATE_ID");
  await ctx.email.send(template, user.email, { name: user.name });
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

/** Tags whoever sent a form in Loops, by the form, as a lead. */
export const tagFormSender: Hook<"form.submitted"> = async (
  { form, submission, test },
  ctx,
) => {
  const email = submission.answers.email;
  const key = process.env.LOOPS_API_KEY;
  if (test || typeof email !== "string" || !key) return;
  const response = await fetch("https://app.loops.so/api/v1/contacts/update", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ email, userGroup: `form:${form.slug}` }),
    signal: ctx.signal,
  });
  if (!response.ok) throw new Error(`Loops answered ${response.status}`);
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
 */
export const hello: AppRoutes = (routes) =>
  routes.openapi(
    appRoute({
      method: "get",
      path: "/hello",
      middleware: [requireEntitlement("apiAccess")] as const,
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
});
