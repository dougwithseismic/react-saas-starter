/*
 * Account mail (PRD 116): every kind the product sends, rendered from its
 * React Email template in packages/emails, drawn in the email brand (PRD
 * 145), and sent from EMAIL_FROM through the same provider as the
 * newsletter, tagged `stream=account`. Without a provider or a from
 * address, nothing is sent and features say email isn't set up.
 */
import { randomUUID } from "node:crypto";
import {
  type EmailData,
  type EmailKind,
  emailKinds,
  usesEventFields,
} from "@repo/contracts";
import { type EmailEdit, renderEmail } from "@repo/emails";
import { APIError } from "better-auth/api";
import type { Environment } from "../../config/env.js";
import { currentEmailDesign } from "../email/brand.js";
import { editFailed, templateEdit } from "../email/edits.js";
import {
  missingProviderSettings,
  type ProviderEnv,
  providerFromEnv,
  providerKind,
  type Transport,
  TransportError,
} from "../email/transport.js";

export type TransactionalEmail = EmailData & {
  kind: EmailKind;
  /** Who it goes to. */
  email: string;
  /**
   * Where a mail client's own unsubscribe button posts (RFC 8058): sent as
   * List-Unsubscribe, with List-Unsubscribe-Post. Without it, the header
   * holds `unsubscribeUrl`.
   */
  oneClickUrl?: string;
};

export type EmailEnv = ProviderEnv &
  Pick<Environment, "APP_NAME" | "APP_ORIGIN" | "EMAIL_FROM">;

/**
 * The provider account mail goes through: Resend or SES, set up. The
 * newsletter's development log isn't one: a reset link nobody can read
 * would only look sent.
 */
function accountTransport(env: EmailEnv): Transport | null {
  const provider = providerFromEnv(env, () => {});
  return provider.kind === "resend" || provider.kind === "ses"
    ? provider.transport
    : null;
}

/**
 * The settings account mail still needs, by name; empty when it sends.
 * Only Resend and SES send it: the newsletter's development log would make
 * a reset link nobody can read look sent, so NEWSLETTER_PROVIDER=log (the
 * old development setting) needs EMAIL_PROVIDER to choose a real one.
 */
export function missingEmailSettings(env: EmailEnv) {
  const kind = providerKind(env);
  const missing: string[] = missingProviderSettings(
    env,
    kind === "ses" ? "ses" : "resend",
  );
  if (kind === "log" && env.NEWSLETTER_PROVIDER === "log")
    missing.push("EMAIL_PROVIDER");
  if (!env.EMAIL_FROM) missing.push("EMAIL_FROM");
  return missing;
}

/**
 * The settings to add, as a phrase for the chosen provider: "RESEND_API_KEY
 * and EMAIL_FROM", or SES's keys and region.
 */
export function emailSetupHint(env: EmailEnv) {
  return missingEmailSettings(env).join(" and ");
}

/**
 * Whether account mail can be sent: a provider (Resend or SES) and
 * EMAIL_FROM are set. Every kind has its template, so they're ready together.
 */
export function emailConfigured(env: EmailEnv) {
  const kind = providerKind(env);
  return (
    (kind === "resend" || kind === "ses") &&
    missingEmailSettings(env).length === 0
  );
}

/** Whether a sender's error says trying again later could work. */
export function emailFailureRetryable(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { retryable?: unknown }).retryable === true
  );
}

type SendOptions = {
  /** Stops the request (a hook's deadline). */
  signal?: AbortSignal;
  /**
   * The same on every retry of one email, up to 256 characters: the
   * provider sends a key's email once (Resend keeps keys for 24 hours).
   */
  idempotencyKey?: string;
  /**
   * Send this edit of the kind's template (a test of a draft), or null for
   * the template in code. Without it, the edit an admin saved is used.
   */
  edit?: EmailEdit | null;
  /**
   * The fields of the event it's about (`event.title`…, PRD 155 part E),
   * looked up only when the edit that sends holds one.
   */
  fields?: () => Promise<Record<string, string>>;
};

function notConfigured() {
  return new APIError("SERVICE_UNAVAILABLE", {
    message: "Email delivery is not configured. Contact your administrator.",
  });
}

/**
 * The provider refused or never answered. `retryable` tells a caller that
 * retries (the course emails) whether to: it was busy (429), had a fault
 * (5xx) or didn't answer. Any other refusal fails the same way every time.
 */
function failed(retryable: boolean) {
  return Object.assign(
    new APIError("SERVICE_UNAVAILABLE", {
      message: "Email delivery failed. Please try again later.",
    }),
    { retryable },
  );
}

/**
 * Sends one account email of a kind. Throws when email isn't set up or the
 * provider refuses it. Tests pass a fake transport.
 */
export function createEmailSender(
  env: EmailEnv,
  transport: Transport | null = accountTransport(env),
) {
  return async (message: TransactionalEmail, options: SendOptions = {}) => {
    if (!transport || !env.EMAIL_FROM) throw notConfigured();
    const { kind, email, oneClickUrl, ...data } = message;
    const brand = {
      name: env.APP_NAME,
      origin: env.APP_ORIGIN,
      design: await currentEmailDesign(),
    };
    const saved = options.edit === undefined;
    const edit = saved ? await templateEdit(kind) : options.edit;
    // An event's fields are read only for a design that holds one; a
    // lookup that fails is worth trying again, as an outage is.
    if (options.fields && edit && usesEventFields(edit))
      data.fields = {
        ...(await options.fields().catch(() => {
          throw failed(true);
        })),
        ...data.fields,
      };
    let rendered: Awaited<ReturnType<typeof renderEmail>>;
    try {
      rendered = await renderEmail(kind, data, brand, edit);
    } catch {
      // A template that won't render fails the same way every time. A saved
      // edit that won't falls back to the template in code, so it never
      // stops a password reset.
      if (!saved || !edit) throw failed(false);
      editFailed(kind);
      try {
        rendered = await renderEmail(kind, data, brand, null);
      } catch {
        throw failed(false);
      }
    }
    let outcome: Awaited<ReturnType<Transport["send"]>>[number] | undefined;
    try {
      [outcome] = await transport.send(
        [
          {
            from: env.EMAIL_FROM,
            to: email,
            ...(message.replyTo ? { replyTo: message.replyTo } : {}),
            ...rendered,
            headers: oneClickUrl
              ? {
                  "List-Unsubscribe": `<${oneClickUrl}>`,
                  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
                }
              : message.unsubscribeUrl
                ? { "List-Unsubscribe": `<${message.unsubscribeUrl}>` }
                : {},
            stream: "account",
          },
        ],
        options.idempotencyKey ?? randomUUID(),
        { signal: options.signal },
      );
    } catch (error) {
      throw failed(error instanceof TransportError ? error.retry : true);
    }
    if (!outcome?.ok) throw failed(outcome?.retry ?? false);
  };
}

export type SendEmail = ReturnType<typeof createEmailSender>;

/**
 * Any kind of account email by its template's name, with its fields:
 * `email.send` in the buyer's hooks (PRD 105). Throws when email isn't set
 * up, the name isn't a template, or the provider refuses it, so the hook's
 * run is retried.
 */
export function createTemplateEmail(
  env: EmailEnv,
  transport: Transport | null = accountTransport(env),
) {
  const send = createEmailSender(env, transport);
  return async (
    template: string,
    to: string,
    data: Partial<EmailData> = {},
    options: SendOptions = {},
  ) => {
    if (!emailKinds.includes(template as EmailKind))
      throw new Error(
        `"${template}" isn't an email template: use one of ${emailKinds.join(", ")}`,
      );
    if (!transport || !env.EMAIL_FROM)
      throw new Error(`Email isn't set up: add ${emailSetupHint(env)}`);
    await send(
      {
        url: env.APP_ORIGIN,
        name: "",
        ...data,
        kind: template as EmailKind,
        email: to,
      },
      options,
    );
  };
}
