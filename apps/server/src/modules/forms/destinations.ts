/*
 * Form destinations (PRD 74): where each answer goes the moment it arrives.
 * Webhooks are PRD 67's endpoints limited to the form (signed, retried,
 * logged there). Email, Slack, the auto-reply and the newsletter are kept
 * per form and queued per submission in form_deliveries, which a worker
 * sends with retries, so the inbox can show where each answer went.
 */
import { randomUUID } from "node:crypto";
import {
  type FormConnect,
  type FormDefinition,
  type FormDelivery,
  type FormDeliveryList,
  type FormDestination,
  type FormDestinationConfig,
  type FormDestinationCreate,
  type FormDestinationTest,
  type FormDestinationUpdate,
  type FormField,
  type FormWebhookCreate,
  fillFormAddress,
  fillFormTemplate,
  formAnswerLines,
  formatFormValue,
  formDestinationConfigSchema,
  formDestinationCreateSchema,
  formDestinationLabel,
  formDestinationLimits,
  formDestinationUpdateSchema,
  formFields,
  formWebhookCreateSchema,
  isContentField,
  isMarkdownFormat,
  markdownEmailHtml,
  type SubmissionContext,
  type SubscribeInput,
  type SubscribeResult,
  shortMarkdownText,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  lte,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import type { AudienceVisit, SendDownloadInput } from "../audience/service.js";
import {
  createEmailSender,
  emailConfigured,
  emailSetupHint,
  type TransactionalEmail,
} from "../auth/email.js";
import { createStockAlerts, type StockAlerts } from "../store/promos.js";
import { createStore } from "../store/service.js";
import {
  type AddressPolicy,
  resolveTarget,
  WebhookAddressError,
} from "../webhooks/address.js";
import { sendWebhook } from "../webhooks/send.js";
import {
  maskWebhookUrl,
  type SubmittedForm,
  type Webhooks,
} from "../webhooks/service.js";
import { linkedFiles } from "./files.js";
import { type FormSubmitted, liveDefinition } from "./service.js";

const {
  forms,
  formSubmissions: submissions,
  formDestinations: destinations,
  formDeliveries: deliveries,
} = schema;

/** Waits after each failed attempt; the fifth attempt is the last. */
const backoff = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
const lease = sql.raw(`now() + interval '120 seconds'`);
const claimable = sql`(${deliveries.leaseUntil} is null or ${deliveries.leaseUntil} < now())`;
// Small enough that a run's sends (each up to 10 seconds, an email to
// several people in parallel) finish well inside the 2-minute lease.
const batch = 5;

type DestinationRow = typeof destinations.$inferSelect;
type Outcome = {
  status: "sent" | "failed" | "skipped";
  error: string | null;
  // A failure worth trying again later (a timeout, a 5xx, a provider hiccup).
  retry?: boolean;
};
/** What a send works from: the answer, and the form as it is now. */
type Answer = {
  form: { id: string; name: string; slug: string; definition: FormDefinition };
  submission: {
    id: string;
    answers: Record<string, unknown>;
    context: SubmissionContext;
    email: string | null;
  };
};

/** Where the answer came from, as the audience records a visit. */
const visitOf = ({ form, submission: { context } }: Answer): AudienceVisit => ({
  source: `form:${form.slug}`.slice(0, 60),
  page: context.page ?? undefined,
  referrer: context.referrer ?? undefined,
  utm: {
    source: context.utm?.source,
    medium: context.utm?.medium,
    campaign: context.utm?.campaign,
    term: context.utm?.term,
    content: context.utm?.content,
  },
});
const downloadGone = (slug: string) =>
  `No download is called “${slug}” any more`;

const sent: Outcome = { status: "sent", error: null };
const skipped = (error: string): Outcome => ({ status: "skipped", error });
const failed = (error: string, retry = true): Outcome => ({
  status: "failed",
  error,
  retry,
});
const notFound = () =>
  new HTTPException(404, { message: "That destination doesn't exist" });

/** Slack's mrkdwn treats these three as control characters. */
const slackText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** The answers people read first: long text, then choices, then the rest. */
function tellingAnswers(fields: FormField[], answers: Record<string, unknown>) {
  const rank = (field: FormField) =>
    field.type === "textarea"
      ? 0
      : ["select", "radio", "checkboxes", "rating"].includes(field.type)
        ? 1
        : 2;
  return fields
    .filter(
      (field) =>
        !isContentField(field.type) &&
        !["email", "hidden", "checkbox"].includes(field.type) &&
        !/name/i.test(field.key) &&
        formatFormValue(field, answers[field.key]),
    )
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 2);
}

/** The first short-text answer whose key says it's a name. */
function nameOf(fields: FormField[], answers: Record<string, unknown>) {
  const field = fields.find(
    (item) => item.type === "text" && /name/i.test(item.key),
  );
  return field ? formatFormValue(field, answers[field.key]) : "";
}

/** The answer as `form.submitted` carries it. */
export function submittedForm(
  event: Pick<FormSubmitted, "form"> & {
    submission: Pick<
      FormSubmitted["submission"],
      "id" | "answers" | "context" | "createdAt"
    >;
  },
): SubmittedForm {
  const { form, submission } = event;
  return {
    form: { id: form.id, name: form.name, slug: form.slug },
    submission: {
      id: submission.id,
      answers: submission.answers,
      fields: formFields(form.definition)
        .filter((field) => !isContentField(field.type))
        .map((field) => ({
          key: field.key,
          label: field.label,
          type: field.type,
          value: formatFormValue(field, submission.answers[field.key]),
          ...(field.type === "file"
            ? { files: linkedFiles(submission.answers[field.key]) }
            : {}),
        })),
      context: submission.context as unknown as Record<string, unknown>,
      createdAt: submission.createdAt,
    },
  };
}

export type DestinationsOptions = {
  webhooks: Webhooks;
  audience?: {
    subscribe(input: SubscribeInput): Promise<SubscribeResult>;
    sendDownload(
      input: SendDownloadInput,
    ): Promise<"sent" | "missing" | "unsent">;
  };
  alerts?: { channel(): Promise<string | null> };
  sendEmail?: (message: TransactionalEmail) => Promise<void>;
  policy?: AddressPolicy;
  logger?: Pick<Logger, "warn" | "info">;
  now?: () => Date;
  /** Back in stock (PRD 95, part C): saves the address for the product. */
  stockAlerts?: Pick<StockAlerts, "save">;
};

export function createDestinations(
  db: Database,
  env: Environment,
  options: DestinationsOptions,
) {
  const { webhooks, policy = {} } = options;
  const sendEmail = options.sendEmail ?? createEmailSender(env);
  const logger = options.logger ?? { warn() {}, info() {} };
  const now = options.now ?? (() => new Date());
  const origin = env.APP_ORIGIN.replace(/\/$/, "");
  // Saving needs only the catalogue: the emails go from the server's sweep.
  const stockAlerts =
    options.stockAlerts ??
    createStockAlerts(db, {
      products: createStore(db),
      appOrigin: env.APP_ORIGIN,
    });
  const inboxLink = (formId: string, submissionId: string) =>
    `${origin}/admin/forms/${formId}?tab=submissions&open=${submissionId}`;
  const downloadEmailUnset = () =>
    `Email isn't set up: add ${emailSetupHint(env)} to send downloads`;
  const stockEmailUnset = () =>
    `Addresses are saved, but email isn't set up: add ${emailSetupHint(env)} to send back in stock emails`;

  async function formRow(formId: string) {
    const [form] = await db.select().from(forms).where(eq(forms.id, formId));
    if (!form) throw new HTTPException(404, { message: "Form not found" });
    return form;
  }

  async function destinationRow(formId: string, id: string) {
    const [row] = await db
      .select()
      .from(destinations)
      .where(and(eq(destinations.id, id), eq(destinations.formId, formId)));
    if (!row) throw notFound();
    return row;
  }

  async function ownSubmission(formId: string, submissionId: string) {
    const [found] = await db
      .select({ id: submissions.id })
      .from(submissions)
      .where(
        and(eq(submissions.id, submissionId), eq(submissions.formId, formId)),
      );
    if (!found)
      throw new HTTPException(404, { message: "Submission not found" });
  }

  function configOf(row: DestinationRow): FormDestinationConfig {
    return formDestinationConfigSchema.parse(row.config);
  }

  function dto(row: DestinationRow): FormDestination {
    const config = configOf(row);
    return {
      id: row.id,
      formId: row.formId,
      enabled: row.enabled,
      config:
        config.kind === "slack"
          ? {
              kind: "slack",
              channel: config.channel,
              urlHint:
                config.channel === "own" && config.url
                  ? maskWebhookUrl(config.url)
                  : null,
            }
          : config,
      lastStatus: row.lastStatus as FormDestination["lastStatus"],
      lastError: row.lastError,
      lastAt: row.lastAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /**
   * Checks a config against the form and fills in what editing leaves out:
   * a Slack address that isn't re-entered keeps the saved one.
   */
  async function settle(
    form: typeof forms.$inferSelect,
    config: FormDestinationConfig,
    previous?: FormDestinationConfig,
  ): Promise<FormDestinationConfig> {
    if (previous && previous.kind !== config.kind)
      throw new HTTPException(400, {
        message: "A destination can't change kind; add a new one",
      });
    if (config.kind === "slack") {
      if (config.channel === "alerts")
        return { kind: "slack", channel: "alerts" };
      const url =
        config.url ??
        (previous?.kind === "slack" && previous.channel === "own"
          ? previous.url
          : undefined);
      if (!url)
        throw new HTTPException(400, {
          message: "Paste the channel's incoming webhook address",
        });
      if (url !== (previous?.kind === "slack" ? previous.url : undefined))
        try {
          await resolveTarget(url, policy);
        } catch (error) {
          throw new HTTPException(400, {
            message:
              error instanceof WebhookAddressError
                ? error.message
                : "That address can't be reached",
          });
        }
      return { kind: "slack", channel: "own", url };
    }
    if (config.kind === "download" && config.slug) {
      if (!(await downloadNamed(config.slug)))
        throw new HTTPException(400, {
          message: `No download is called “${config.slug}”. Add it in Admin → Audience → Downloads first.`,
        });
    }
    if (config.kind === "newsletter") {
      const fields = formFields(liveDefinition(form));
      const field = fields.find((item) => item.key === config.field);
      if (field?.type !== "checkbox")
        throw new HTTPException(400, {
          message: "Pick a checkbox from this form for the consent",
        });
    }
    return config;
  }

  /** The download with this slug (Admin → Audience → Downloads), if any. */
  async function downloadNamed(slug: string) {
    const [found] = await db
      .select({ id: schema.downloads.id })
      .from(schema.downloads)
      .where(eq(schema.downloads.slug, slug))
      .limit(1);
    return found ?? null;
  }

  async function record(id: string, outcome: Outcome) {
    await db
      .update(destinations)
      .set({
        lastStatus: outcome.status,
        lastError: outcome.error,
        lastAt: now(),
      })
      .where(eq(destinations.id, id));
  }

  async function adminEmails() {
    const rows = await db
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.role, "admin"));
    return rows.map((row) => row.email.toLowerCase());
  }

  /** Sends one email; a provider failure is worth retrying. */
  async function email(message: TransactionalEmail): Promise<Outcome> {
    try {
      await sendEmail(message);
      return sent;
    } catch (error) {
      logger.warn(
        {
          kind: message.kind,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "A form email failed",
      );
      return failed("The email provider didn't accept the email");
    }
  }

  async function postSlack(url: string, text: string): Promise<Outcome> {
    const result = await sendWebhook({
      url,
      body: JSON.stringify({ text }),
      headers: { "user-agent": "SaaS-Starter-Forms/1.0" },
      policy,
    });
    if (result.detail)
      logger.info({ detail: result.detail }, "A Slack address was refused");
    if (result.ok) return sent;
    const code = result.statusCode;
    const why = code
      ? `Slack answered ${code}${result.responseSnippet ? ` (${clip(result.responseSnippet, 80)})` : ""}`
      : (result.error ?? "Slack couldn't be reached");
    // A revoked or wrong address won't start working on its own.
    const permanent =
      code !== null &&
      code >= 400 &&
      code < 500 &&
      code !== 408 &&
      code !== 429;
    return failed(why, !permanent);
  }

  function slackSummary({ form, submission }: Answer, test: boolean) {
    const fields = formFields(form.definition);
    const who = [nameOf(fields, submission.answers), submission.email]
      .filter(Boolean)
      .join(" · ");
    const answers = tellingAnswers(fields, submission.answers).map(
      (field) =>
        `> *${slackText(field.label)}:* ${slackText(clip(formatFormValue(field, submission.answers[field.key]).replace(/\s+/g, " "), 300))}`,
    );
    const context = submission.context;
    const from = [
      context.page,
      context.overlay ? `overlay ${context.overlay.title}` : null,
      context.referrer,
      context.utm?.campaign ? `campaign ${context.utm.campaign}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return [
      `*${test ? "Test: " : ""}New answer to ${slackText(form.name)}*`,
      who ? slackText(who) : null,
      ...answers,
      from ? `From ${slackText(from)}` : null,
      `<${inboxLink(form.id, submission.id)}|Open it in the inbox>`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  /** Sends one answer to one destination. */
  async function send(
    destination: DestinationRow,
    answer: Answer,
    { test = false, actorEmail }: { test?: boolean; actorEmail?: string } = {},
  ): Promise<Outcome> {
    const config = configOf(destination);
    const { form, submission } = answer;
    const fields = formFields(form.definition);
    const context = {
      formName: form.name,
      fields,
      answers: submission.answers,
    };
    const merge = (template: string) => fillFormTemplate(template, context);
    // In a formatted reply's link addresses, each answer URL-encoded.
    const mergeAddress = (address: string) => fillFormAddress(address, context);
    switch (config.kind) {
      case "email": {
        if (!emailConfigured(env, "formNotification"))
          return skipped(`Email isn't set up: add ${emailSetupHint(env)}`);
        const recipients = [
          ...new Set([
            ...config.to,
            ...(config.admins ? await adminEmails() : []),
          ]),
        ];
        if (!recipients.length) return skipped("There's no one to send it to");
        const body = [
          ...formAnswerLines(fields, submission.answers),
          submission.context.page ? `Page: ${submission.context.page}` : null,
          submission.context.overlay
            ? `Overlay: ${submission.context.overlay.title}`
            : null,
        ]
          .filter(Boolean)
          .join("\n");
        // Each address once: a retry after one address failed would send
        // the others a second copy, so a partial send counts as sent and
        // names who missed it.
        const outcomes = await Promise.all(
          recipients.map((to) =>
            email({
              kind: "formNotification",
              email: to,
              name: "",
              subject: `${test ? "Test: " : ""}${merge(config.subject)}`,
              body,
              url: inboxLink(form.id, submission.id),
              ...(submission.email ? { replyTo: submission.email } : {}),
            }),
          ),
        );
        const missed = recipients.filter(
          (_, index) => outcomes[index]?.status !== "sent",
        );
        const firstFailure = outcomes.find(
          (outcome) => outcome.status !== "sent",
        );
        if (!missed.length) return sent;
        if (firstFailure && missed.length === recipients.length)
          return firstFailure;
        return {
          status: "sent",
          error: clip(`Not sent to ${missed.join(", ")}`, 300),
        };
      }
      case "reply": {
        const to = test ? actorEmail : submission.email;
        if (!to) return skipped("The answer has no email address");
        if (!emailConfigured(env, "formReply"))
          return skipped(
            `Email isn't set up: add ${emailSetupHint(env)} to send auto-replies`,
          );
        if (!test) {
          const since = new Date(
            now().getTime() - formDestinationLimits.replyWindowMinutes * 60_000,
          );
          const [recent] = await db
            .select({ id: deliveries.id })
            .from(deliveries)
            .innerJoin(submissions, eq(submissions.id, deliveries.submissionId))
            .where(
              and(
                eq(deliveries.destinationId, destination.id),
                eq(deliveries.status, "sent"),
                eq(submissions.email, to),
                gt(deliveries.sentAt, since),
                ne(deliveries.submissionId, submission.id),
              ),
            )
            .limit(1);
          if (recent)
            return skipped("Already replied to this address in the last hour");
        }
        // Formatted (PRD 97 part B): the words as text, and as HTML for a
        // template that shows it. The answers go in as words only.
        const formatted = isMarkdownFormat(config.format);
        return email({
          kind: "formReply",
          email: to,
          name: nameOf(fields, submission.answers),
          subject: merge(config.subject),
          body: merge(
            formatted
              ? shortMarkdownText(config.body, {
                  links: true,
                  origin,
                  fillAddress: mergeAddress,
                })
              : config.body,
          ),
          ...(formatted
            ? {
                html: markdownEmailHtml(config.body, {
                  origin,
                  fill: merge,
                  fillAddress: mergeAddress,
                }),
              }
            : {}),
          url: origin,
        });
      }
      case "slack": {
        const url =
          config.channel === "alerts"
            ? await options.alerts?.channel()
            : config.url;
        if (!url)
          return skipped(
            config.channel === "alerts"
              ? "No alerts channel yet: set one in Admin → Alerts"
              : "Add the channel's webhook address",
          );
        return postSlack(url, slackSummary(answer, test));
      }
      case "newsletter": {
        const field = fields.find((item) => item.key === config.field);
        if (field?.type !== "checkbox")
          return skipped("The consent box isn't on the form any more");
        if (test)
          return emailConfigured(env, "confirmSubscription")
            ? sent
            : skipped(
                `Ticked boxes are saved, but email isn't set up to confirm them: add ${emailSetupHint(env)}`,
              );
        if (submission.answers[field.key] !== true)
          return skipped("Didn't tick the box");
        if (!submission.email)
          return skipped("The answer has no email address");
        if (!options.audience) return skipped("The newsletter isn't available");
        await options.audience.subscribe({
          ...visitOf(answer),
          email: submission.email,
          consent: field.label,
          // The form already passed its own bot checks.
          elapsedMs: 60_000,
          referral: submission.context.referral ?? undefined,
        });
        return sent;
      }
      case "download": {
        if (!config.slug) return skipped("Choose the download to send");
        // A test checks it would go, without emailing a visitor's link to
        // the admin or adding them to the audience.
        if (test) {
          if (!(await downloadNamed(config.slug)))
            return skipped(downloadGone(config.slug));
          return emailConfigured(env, "download")
            ? sent
            : skipped(downloadEmailUnset());
        }
        if (!submission.email)
          return skipped("The answer has no email address");
        if (!options.audience) return skipped("Downloads aren't available");
        const result = await options.audience.sendDownload({
          ...visitOf(answer),
          slug: config.slug,
          email: submission.email,
        });
        if (result === "missing") return skipped(downloadGone(config.slug));
        if (result === "unsent")
          return emailConfigured(env, "download")
            ? failed("The download email didn't go")
            : skipped(downloadEmailUnset());
        return sent;
      }
      case "stock": {
        // A test says whether the email would go, without saving anyone.
        if (test)
          return emailConfigured(env, "order")
            ? sent
            : skipped(stockEmailUnset());
        if (!submission.email)
          return skipped("The answer has no email address");
        const saved = await stockAlerts.save({
          page: submission.context.page,
          email: submission.email,
        });
        if (saved === "not-a-product")
          return skipped("It wasn't sent from a product's page");
        if (saved === "in-stock") return skipped("The product is in stock");
        return sent;
      }
    }
  }

  /** The answer and its form, as a send needs them. */
  async function answerFor(submissionId: string): Promise<Answer | null> {
    const [found] = await db
      .select({ form: forms, submission: submissions })
      .from(submissions)
      .innerJoin(forms, eq(forms.id, submissions.formId))
      .where(eq(submissions.id, submissionId));
    if (!found) return null;
    return {
      form: {
        id: found.form.id,
        name: found.form.name,
        slug: found.form.slug,
        definition: liveDefinition(found.form),
      },
      submission: {
        id: found.submission.id,
        answers: found.submission.answers,
        context: found.submission.context as SubmissionContext,
        email: found.submission.email,
      },
    };
  }

  /** A sample answer for a test: the latest real one, else made-up values. */
  async function sampleFor(form: typeof forms.$inferSelect): Promise<Answer> {
    const definition = liveDefinition(form);
    const [latest] = await db
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.formId, form.id),
          ne(submissions.status, "spam"),
          eq(submissions.source, "visitor"),
        ),
      )
      .orderBy(desc(submissions.createdAt))
      .limit(1);
    const base = { id: form.id, name: form.name, slug: form.slug, definition };
    if (latest)
      return {
        form: base,
        submission: {
          id: latest.id,
          answers: latest.answers,
          context: latest.context as SubmissionContext,
          email: latest.email,
        },
      };
    const answers: Record<string, unknown> = {};
    for (const field of formFields(definition)) {
      if (isContentField(field.type)) continue;
      answers[field.key] =
        field.type === "email"
          ? "sample@example.com"
          : field.type === "file"
            ? [`${"0".repeat(32)}/sample.pdf`]
            : field.type === "checkbox"
              ? true
              : field.options?.length
                ? field.type === "checkboxes"
                  ? [field.options[0]?.value]
                  : field.options[0]?.value
                : field.type === "number" || field.type === "rating"
                  ? (field.max ?? 5)
                  : `Sample ${field.label.toLowerCase()}`;
    }
    return {
      form: base,
      submission: {
        id: "sample",
        answers,
        context: {
          page: "/",
          title: null,
          referrer: null,
          utm: {},
          clickIds: {},
          firstTouch: null,
          locale: null,
          device: null,
          country: null,
          variants: [],
          userId: null,
          userEmail: null,
          spamReason: null,
        },
        email: "sample@example.com",
      },
    };
  }

  /** Claims the deliveries due now, skipping rows another run holds. */
  async function claimDue() {
    const token = randomUUID();
    const due = db
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.status, "pending"),
          lte(deliveries.nextAttemptAt, now()),
          claimable,
        ),
      )
      .orderBy(asc(deliveries.nextAttemptAt))
      .limit(batch)
      .for("update", { skipLocked: true });
    const rows = await db
      .update(deliveries)
      .set({ claimToken: token, leaseUntil: lease })
      .where(inArray(deliveries.id, due))
      .returning();
    return { token, rows };
  }

  async function attempt(row: typeof deliveries.$inferSelect, token: string) {
    const held = and(
      eq(deliveries.id, row.id),
      eq(deliveries.claimToken, token),
    );
    const release = { claimToken: null, leaseUntil: null };
    const [destination] = await db
      .select()
      .from(destinations)
      .where(eq(destinations.id, row.destinationId));
    const answer = await answerFor(row.submissionId);
    let outcome: Outcome;
    if (!destination || !answer) outcome = skipped("It was deleted");
    else if (!destination.enabled)
      outcome = skipped("Turned off before it was sent");
    else
      try {
        outcome = await send(destination, answer);
      } catch (error) {
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A form destination failed",
        );
        outcome = failed("Something went wrong; it will be tried again");
      }
    const attempts = row.attempts + 1;
    const wait = backoff[attempts - 1];
    const giveUp =
      outcome.status === "failed" &&
      (!outcome.retry ||
        attempts >= formDestinationLimits.attempts ||
        wait === undefined);
    // Written back only while the claim holds; a worker that outlived its
    // lease records nothing over the new one.
    const [kept] = await db
      .update(deliveries)
      .set({
        attempts,
        lastError: outcome.error,
        ...release,
        ...(outcome.status === "sent"
          ? { status: "sent", sentAt: now(), nextAttemptAt: null }
          : outcome.status === "skipped"
            ? { status: "skipped", nextAttemptAt: null }
            : giveUp
              ? { status: "failed", nextAttemptAt: null }
              : {
                  status: "pending",
                  nextAttemptAt: new Date(now().getTime() + (wait ?? 0)),
                }),
      })
      .where(held)
      .returning({ id: deliveries.id });
    if (kept && destination) await record(destination.id, outcome);
  }

  // One worker run at a time per process; a nudge during a run runs again.
  let running: Promise<void> | null = null;
  let again = false;
  function kick() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await service.deliver();
        } catch (error) {
          logger.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Delivering form answers failed; the next run retries",
          );
        }
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  const service = {
    kick,

    /** Sends what's due, retries included. */
    async deliver() {
      for (;;) {
        const { token, rows } = await claimDue();
        for (const row of rows) await attempt(row, token);
        if (rows.length < batch) return;
      }
    },

    /**
     * Forms' listener: queues the answer for each destination that's on (an
     * answer goes to each once) and starts the worker without waiting for
     * it. The form's webhooks hear it from the app's event outbox
     * (`form.submitted`, PRD 105).
     */
    async submitted(event: FormSubmitted) {
      const targets = await db
        .select({ id: destinations.id })
        .from(destinations)
        .where(
          and(
            eq(destinations.formId, event.form.id),
            eq(destinations.enabled, true),
          ),
        );
      if (targets.length) {
        await db
          .insert(deliveries)
          .values(
            targets.map((target) => ({
              id: randomUUID(),
              destinationId: target.id,
              submissionId: event.submission.id,
              nextAttemptAt: event.submission.createdAt,
            })),
          )
          .onConflictDoNothing();
        void kick();
      }
    },

    /** Viewers (`full: false`) get webhook addresses masked, as on Integrations. */
    async connect(
      formId: string,
      { full = true }: { full?: boolean } = {},
    ): Promise<FormConnect> {
      await formRow(formId);
      const [rows, hooks, channel] = await Promise.all([
        db
          .select()
          .from(destinations)
          .where(eq(destinations.formId, formId))
          .orderBy(asc(destinations.createdAt), asc(destinations.id)),
        webhooks.forForm(formId, { full }),
        options.alerts?.channel() ?? null,
      ]);
      return {
        destinations: rows.map(dto),
        webhooks: hooks,
        setup: {
          email: emailConfigured(env, "formNotification"),
          reply: emailConfigured(env, "formReply"),
          newsletter: emailConfigured(env, "confirmSubscription"),
          download: emailConfigured(env, "download"),
          stock: emailConfigured(env, "order"),
          alertsChannel: Boolean(channel),
        },
      };
    },

    async create(
      formId: string,
      raw: FormDestinationCreate,
      actorId: string | null,
    ): Promise<FormDestination> {
      const form = await formRow(formId);
      const input = formDestinationCreateSchema.parse(raw);
      const [{ total = 0 } = {}] = await db
        .select({ total: count() })
        .from(destinations)
        .where(eq(destinations.formId, formId));
      if (total >= formDestinationLimits.perForm)
        throw new HTTPException(409, {
          message: `A form can have up to ${formDestinationLimits.perForm} destinations`,
        });
      const config = await settle(form, input.config);
      const at = now();
      const [row] = await db
        .insert(destinations)
        .values({
          id: randomUUID(),
          formId,
          kind: config.kind,
          enabled: input.enabled,
          config,
          createdBy: actorId,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (!row) throw new Error("Adding a destination returned nothing");
      return dto(row);
    },

    async update(
      formId: string,
      id: string,
      raw: FormDestinationUpdate,
    ): Promise<FormDestination> {
      const form = await formRow(formId);
      const current = await destinationRow(formId, id);
      const input = formDestinationUpdateSchema.parse(raw);
      const config = input.config
        ? await settle(form, input.config, configOf(current))
        : undefined;
      const [row] = await db
        .update(destinations)
        .set({
          ...(config ? { config } : {}),
          ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
          updatedAt: now(),
        })
        .where(eq(destinations.id, current.id))
        .returning();
      if (!row) throw notFound();
      return dto(row);
    },

    async remove(formId: string, id: string) {
      const row = await destinationRow(formId, id);
      await db.delete(destinations).where(eq(destinations.id, row.id));
    },

    /**
     * Sends the latest real answer (or a made-up one) now. An auto-reply's
     * test goes to the admin who asked, never to a visitor.
     */
    async test(
      formId: string,
      id: string,
      actorEmail: string,
    ): Promise<FormDestinationTest> {
      const form = await formRow(formId);
      const row = await destinationRow(formId, id);
      const outcome = await send(row, await sampleFor(form), {
        test: true,
        actorEmail,
      });
      await record(row.id, outcome);
      return {
        status: outcome.status,
        error: outcome.error,
        destination: dto(await destinationRow(formId, id)),
      };
    },

    /** A webhook for this form only, made from its Connect tab. */
    async addWebhook(formId: string, raw: FormWebhookCreate, actorId: string) {
      const form = await formRow(formId);
      const input = formWebhookCreateSchema.parse(raw);
      return webhooks.create(
        {
          url: input.url,
          description: input.description || `${form.name} form`,
          events: ["form.submitted"],
          formIds: [formId],
        },
        actorId,
      );
    },

    /** A sample `form.submitted` to one of the form's webhooks, now. */
    async sampleWebhook(formId: string, endpointId: string) {
      const form = await formRow(formId);
      const hooks = await webhooks.forForm(formId);
      if (!hooks.some((hook) => hook.id === endpointId))
        throw new HTTPException(404, {
          message: "That webhook doesn't hear this form",
        });
      const sample = await sampleFor(form);
      return webhooks.sampleForm(
        endpointId,
        submittedForm({
          form: sample.form,
          submission: { ...sample.submission, createdAt: now() },
        }),
      );
    },

    /** Where one answer went: each destination, then each webhook. */
    async forSubmission(
      formId: string,
      submissionId: string,
    ): Promise<FormDeliveryList> {
      await ownSubmission(formId, submissionId);
      const [rows, hooks] = await Promise.all([
        db
          .select({ delivery: deliveries, destination: destinations })
          .from(deliveries)
          .innerJoin(
            destinations,
            eq(destinations.id, deliveries.destinationId),
          )
          .where(eq(deliveries.submissionId, submissionId))
          .orderBy(asc(deliveries.createdAt)),
        webhooks.forSubmission(submissionId),
      ]);
      const list: FormDelivery[] = rows.map(({ delivery, destination }) => ({
        id: delivery.id,
        kind: destination.kind as FormDelivery["kind"],
        label: formDestinationLabel(dto(destination).config),
        status: delivery.status as FormDelivery["status"],
        attempts: delivery.attempts,
        error: delivery.lastError,
        at: (delivery.sentAt ?? delivery.createdAt).toISOString(),
        retryable:
          delivery.status === "failed" || delivery.status === "skipped",
      }));
      for (const hook of hooks)
        list.push({
          id: hook.id,
          kind: "webhook",
          label: hook.description || maskWebhookUrl(hook.url),
          status:
            hook.status === "delivered"
              ? "sent"
              : (hook.status as FormDelivery["status"]),
          attempts: hook.attempts,
          error:
            hook.status === "delivered"
              ? null
              : (hook.lastError ??
                (hook.lastStatusCode
                  ? `The endpoint answered ${hook.lastStatusCode}`
                  : null)),
          at: (hook.deliveredAt ?? hook.createdAt).toISOString(),
          retryable: false,
        });
      return { deliveries: list };
    },

    /** Sends a failed or skipped destination again, now. */
    async retry(formId: string, submissionId: string, deliveryId: string) {
      await ownSubmission(formId, submissionId);
      // Claimed here and sent once now, so the answer waits for one send,
      // not for whatever else the worker has queued.
      const token = randomUUID();
      const [row] = await db
        .update(deliveries)
        .set({
          status: "pending",
          attempts: 0,
          lastError: null,
          nextAttemptAt: now(),
          claimToken: token,
          leaseUntil: lease,
        })
        .where(
          and(
            eq(deliveries.id, deliveryId),
            eq(deliveries.submissionId, submissionId),
            or(
              eq(deliveries.status, "failed"),
              eq(deliveries.status, "skipped"),
            ),
            claimable,
          ),
        )
        .returning();
      if (!row)
        throw new HTTPException(409, {
          message: "That delivery isn't waiting to be sent again",
        });
      await attempt(row, token);
      return service.forSubmission(formId, submissionId);
    },
  };
  return service;
}
export type Destinations = ReturnType<typeof createDestinations>;
