import { APIError } from "better-auth/api";
import type { Environment } from "../../config/env.js";
export type TransactionalEmail = {
  kind:
    | "resetPassword"
    | "verifyEmail"
    | "invitation"
    | "affiliate"
    // Notices to admins (the daily experiment flags, PRD 26).
    | "notice"
    | "magicLink"
    // The audience (PRD 35).
    | "confirmSubscription"
    | "download"
    | "enquiry"
    // A free tool's result (PRD 42).
    | "toolResult"
    // "Free with your email" (PRD 94, part B): the link that opens a
    // browser for good for an address already confirmed.
    | "paywallLink"
    // Forms (PRD 74): the team's notice and the auto-reply to the sender.
    | "formNotification"
    | "formReply"
    // The store's order confirmation (PRD 93).
    | "order"
    // Courses' emails to students (PRD 99, part B1).
    | "course";
  email: string;
  url: string;
  name: string;
  organizationName?: string;
  // The affiliate program's notices share one template that shows these.
  subject?: string;
  body?: string;
  // Audience emails: the one-click unsubscribe link for the footer, the
  // download's or tool's title, and the address a reply to an enquiry goes to.
  unsubscribeUrl?: string;
  title?: string;
  replyTo?: string;
  // The weekly report's HTML version (PRD 82), for a notice template that
  // shows it; `body` stays the plain text.
  html?: string;
};
const emailSettings = [
  "LOOPS_API_KEY",
  "LOOPS_RESET_PASSWORD_TEMPLATE_ID",
  "LOOPS_VERIFY_EMAIL_TEMPLATE_ID",
  "LOOPS_INVITATION_TEMPLATE_ID",
] as const;
export function missingEmailSettings(
  env: Pick<Environment, (typeof emailSettings)[number]>,
) {
  return emailSettings.filter((name) => !env[name]);
}
function templateIds(
  env: Environment,
): Record<TransactionalEmail["kind"], string | undefined> {
  return {
    resetPassword: env.LOOPS_RESET_PASSWORD_TEMPLATE_ID,
    verifyEmail: env.LOOPS_VERIFY_EMAIL_TEMPLATE_ID,
    invitation: env.LOOPS_INVITATION_TEMPLATE_ID,
    affiliate: env.LOOPS_AFFILIATE_TEMPLATE_ID,
    // The affiliate template shows the same subject, body, link and name.
    notice: env.LOOPS_NOTICE_TEMPLATE_ID ?? env.LOOPS_AFFILIATE_TEMPLATE_ID,
    magicLink: env.LOOPS_MAGIC_LINK_TEMPLATE_ID,
    confirmSubscription: env.LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID,
    download: env.LOOPS_DOWNLOAD_TEMPLATE_ID,
    enquiry: env.LOOPS_ENQUIRY_TEMPLATE_ID,
    toolResult:
      env.LOOPS_TOOL_RESULT_TEMPLATE_ID ?? env.LOOPS_DOWNLOAD_TEMPLATE_ID,
    // No fallback: the link opens the browser that asked, so its email
    // says "if this wasn't you" in its own template.
    paywallLink: env.LOOPS_PAYWALL_LINK_TEMPLATE_ID,
    // The notice template shows the same subject, body, link and name.
    formNotification:
      env.LOOPS_FORM_NOTIFICATION_TEMPLATE_ID ??
      env.LOOPS_NOTICE_TEMPLATE_ID ??
      env.LOOPS_AFFILIATE_TEMPLATE_ID,
    formReply: env.LOOPS_FORM_REPLY_TEMPLATE_ID,
    order: env.LOOPS_ORDER_TEMPLATE_ID,
    // No fallback: a student gets course emails only from their own template.
    course: env.LOOPS_COURSE_TEMPLATE_ID,
  };
}
// Whether an email of this kind can be sent: the API key and its template
// id are both set.
export function emailConfigured(
  env: Environment,
  kind: TransactionalEmail["kind"],
) {
  return Boolean(env.LOOPS_API_KEY && templateIds(env)[kind]);
}
// Whether the affiliate program's notices can be delivered.
export function affiliateEmailConfigured(env: Environment) {
  return emailConfigured(env, "affiliate");
}
/** Loops answered, but not with a sent email: its HTTP status. */
class EmailRefused extends Error {
  constructor(readonly status: number) {
    super("Email provider rejected request");
  }
}

/**
 * Whether a failed send is worth trying again: Loops was busy (429), had a
 * fault (5xx), or never answered (a timeout or a dropped connection). Any
 * other refusal (a bad address, a missing template) fails the same way
 * every time.
 */
function retryableFailure(error: unknown) {
  if (!(error instanceof EmailRefused)) return true;
  return error.status === 429 || error.status >= 500;
}

/** Whether a sender's error says trying again later could work. */
export function emailFailureRetryable(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { retryable?: unknown }).retryable === true
  );
}

/** Posts one Loops transactional email; throws if Loops refuses it. */
async function postTransactional(
  apiKey: string,
  transport: typeof fetch,
  body: {
    transactionalId: string;
    email: string;
    dataVariables: Record<string, string | number | boolean>;
  },
  { signal, idempotencyKey }: TemplateEmailOptions = {},
) {
  const timeout = AbortSignal.timeout(10_000);
  const response = await transport(
    "https://app.loops.so/api/v1/transactional",
    {
      method: "POST",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        // Loops sends a key's email once, however often it's posted.
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      body: JSON.stringify({ ...body, addToAudience: false }),
    },
  );
  if (!response.ok) throw new EmailRefused(response.status);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("success" in result) ||
    result.success !== true
  )
    throw new EmailRefused(response.status);
}
export function createEmailSender(
  env: Environment,
  transport: typeof fetch = fetch,
) {
  const templates = templateIds(env);
  return async (
    message: TransactionalEmail,
    options: TemplateEmailOptions = {},
  ) => {
    const transactionalId = templates[message.kind];
    if (!env.LOOPS_API_KEY || !transactionalId)
      throw new APIError("SERVICE_UNAVAILABLE", {
        message:
          "Email delivery is not configured. Contact your administrator.",
      });
    try {
      await postTransactional(
        env.LOOPS_API_KEY,
        transport,
        {
          transactionalId,
          email: message.email,
          dataVariables: {
            url: message.url,
            name: message.name,
            ...(message.organizationName
              ? { organizationName: message.organizationName }
              : {}),
            ...(message.subject ? { subject: message.subject } : {}),
            ...(message.body ? { body: message.body } : {}),
            ...(message.unsubscribeUrl
              ? { unsubscribeUrl: message.unsubscribeUrl }
              : {}),
            ...(message.title ? { title: message.title } : {}),
            ...(message.replyTo ? { replyTo: message.replyTo } : {}),
            ...(message.html ? { html: message.html } : {}),
          },
        },
        options,
      );
    } catch (error) {
      // `retryable` tells a caller that retries (the course emails)
      // whether to; the message stays the same either way.
      throw Object.assign(
        new APIError("SERVICE_UNAVAILABLE", {
          message: "Email delivery failed. Please try again later.",
        }),
        { retryable: retryableFailure(error) },
      );
    }
  };
}
type TemplateEmailOptions = {
  /** Stops the request (a hook's deadline). */
  signal?: AbortSignal;
  /** The same on every retry of one email, up to 100 characters. */
  idempotencyKey?: string;
};
/**
 * Any Loops transactional email, by its template id, with the template's
 * data variables: `email.send` in the buyer's hooks (PRD 105). Throws when
 * Loops isn't set up or refuses it, so the hook's run is retried.
 */
export function createTemplateEmail(
  env: Environment,
  transport: typeof fetch = fetch,
) {
  return async (
    template: string,
    to: string,
    data: Record<string, string | number | boolean> = {},
    options: TemplateEmailOptions = {},
  ) => {
    if (!env.LOOPS_API_KEY)
      throw new Error("Email isn't set up: add LOOPS_API_KEY");
    await postTransactional(
      env.LOOPS_API_KEY,
      transport,
      { transactionalId: template, email: to, dataVariables: data },
      options,
    );
  };
}
