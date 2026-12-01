/*
 * Your code, wired in (PRD 105). This folder is yours: starter updates
 * never change anything here but this example file. Register a hook under
 * an event's name and it runs after that thing happens, retried for about
 * a day if it throws. A guard runs before sign-up (or a new organisation)
 * and can say no. Admin → Developers shows every run.
 *
 * The examples below are switched off. To switch one on, add it to
 * `hooks` or `guards` at the bottom (the comment there shows how), set the
 * environment variable it reads, and restart the server. Try one with
 *   pnpm hooks:fire user.signed_up
 *
 * Hooks run at least once: use `ctx.event.id` to skip work you've already
 * done. Pass `ctx.signal` to `fetch` and stop when it fires: at its time
 * limit a hook is retried, and one that keeps going can overlap its retry.
 * Docs: /docs/hooks, and docs/handbook/41-hooks.md.
 */
import { defineApp, type Guard, type Hook } from "../modules/hooks/index.js";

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

export default defineApp({
  hooks: {
    // "user.signed_up": [welcomeEmail],
    // "payment.first": [slackFirstPayment],
    // "form.submitted": [tagFormSender],
  },
  guards: {
    // beforeSignUp: listedDomainsOnly,
  },
});
