/*
 * Every email's sending provider (PRD 100, shared by account mail in PRD
 * 116), behind one interface: Resend (the default: one message through
 * /emails, a batch through /emails/batch) and Amazon SES (SESv2, one call
 * per message, signed with SigV4), plus a development log and the tests'
 * fake. Lists, suppressions and send logs stay ours; a provider only
 * delivers. `fetch` is swappable, so tests never reach one.
 */
import type { EmailStream, NewsletterProvider } from "@repo/contracts";
import { AwsClient } from "aws4fetch";
import type { Environment } from "../../config/env.js";

export type OutgoingEmail = {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  /** List-Unsubscribe and List-Unsubscribe-Post, for one-click unsubscribe. */
  headers: Record<string, string>;
  /** Our delivery's id, for matching the provider's events back. */
  deliveryId?: string;
  /** Account mail or the newsletter, tagged so events can be told apart. */
  stream?: EmailStream;
};

/** The tags a message carries: its stream and its delivery, when known. */
function tags(email: OutgoingEmail) {
  return [
    ...(email.stream ? [{ name: "stream", value: email.stream }] : []),
    ...(email.deliveryId
      ? [{ name: "delivery", value: email.deliveryId }]
      : []),
  ];
}

/** One message's outcome: the provider's id, or why it wasn't taken. */
export type SentMessage =
  | { ok: true; id: string }
  | { ok: false; error: string; retry: boolean };

/** A whole call the provider refused or couldn't take: try it again later. */
export class TransportError extends Error {
  constructor(
    message: string,
    readonly retry: boolean,
  ) {
    super(message);
  }
}

export type Transport = {
  kind: NewsletterProvider | "fake";
  /**
   * Whether the provider drops a repeated call with the same key, so a
   * batch interrupted mid-call can be sent again without emailing anyone
   * twice. Without it, an interrupted batch isn't sent again.
   */
  idempotent: boolean;
  /**
   * Sends up to 100 messages. Throws TransportError when nothing was
   * taken; otherwise one outcome per message, in order. The signal stops
   * the call (a hook's deadline).
   */
  send(
    emails: OutgoingEmail[],
    key: string,
    options?: { signal?: AbortSignal },
  ): Promise<SentMessage[]>;
};

type Fetch = (input: Request | string, init?: RequestInit) => Promise<Response>;

const retryable = (status: number) => status === 429 || status >= 500;

/** A call's deadline, and the caller's signal when there is one. */
function deadline(ms: number, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** The global fetch, looked up per call so a test's stub is the one used. */
const globalFetch: Fetch = (input, init) => fetch(input, init);

/**
 * Resend, with an idempotency key: one message through /emails (account
 * mail), up to 100 through /emails/batch (the newsletter).
 */
export function resendTransport(
  apiKey: string,
  fetchImpl: Fetch = globalFetch,
): Transport {
  return {
    kind: "resend",
    idempotent: true,
    async send(emails, key, { signal } = {}) {
      const single = emails.length === 1;
      const payload = emails.map((email) => {
        const tagged = tags(email);
        return {
          from: email.from,
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
          headers: email.headers,
          ...(email.replyTo ? { reply_to: email.replyTo } : {}),
          ...(tagged.length ? { tags: tagged } : {}),
        };
      });
      let response: Response;
      try {
        response = await fetchImpl(
          `https://api.resend.com/emails${single ? "" : "/batch"}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
              // Resend keeps a key for 24 hours: a repeat returns the first
              // call's answer and sends nothing.
              "Idempotency-Key": key,
            },
            body: JSON.stringify(single ? payload[0] : payload),
            signal: deadline(single ? 10_000 : 30_000, signal),
          },
        );
      } catch (error) {
        throw new TransportError(
          `Resend couldn't be reached (${error instanceof Error ? error.name : "error"})`,
          true,
        );
      }
      const body = (await response.json().catch(() => null)) as {
        id?: string;
        data?: { id?: string }[];
        message?: string;
        name?: string;
      } | null;
      if (!response.ok)
        throw new TransportError(
          `Resend refused the ${single ? "email" : "batch"} (${response.status}${body?.message ? `: ${body.message}` : ""})`,
          retryable(response.status),
        );
      const ids = single ? [{ id: body?.id }] : (body?.data ?? []);
      return emails.map((_, index): SentMessage => {
        const id = ids[index]?.id;
        return id
          ? { ok: true, id }
          : { ok: false, error: "Resend returned no id", retry: false };
      });
    },
  };
}

export type SesSettings = {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  configurationSet?: string;
};

/**
 * Amazon SES (SESv2 SendEmail), one call per message, a few at a time. SES
 * has no idempotency key, so an interrupted batch isn't sent again.
 */
export function sesTransport(
  settings: SesSettings,
  fetchImpl: Fetch = globalFetch,
  { concurrency = 5 }: { concurrency?: number } = {},
): Transport {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    region: settings.region,
    service: "ses",
  });
  const url = `https://email.${settings.region}.amazonaws.com/v2/email/outbound-emails`;
  async function one(
    email: OutgoingEmail,
    signal?: AbortSignal,
  ): Promise<SentMessage> {
    const tagged = tags(email);
    const request = await client.sign(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        FromEmailAddress: email.from,
        Destination: { ToAddresses: [email.to] },
        ...(email.replyTo ? { ReplyToAddresses: [email.replyTo] } : {}),
        Content: {
          Simple: {
            Subject: { Data: email.subject, Charset: "UTF-8" },
            Body: {
              Html: { Data: email.html, Charset: "UTF-8" },
              Text: { Data: email.text, Charset: "UTF-8" },
            },
            Headers: Object.entries(email.headers).map(([Name, Value]) => ({
              Name,
              Value,
            })),
          },
        },
        ...(settings.configurationSet
          ? { ConfigurationSetName: settings.configurationSet }
          : {}),
        ...(tagged.length
          ? {
              EmailTags: tagged.map((tag) => ({
                Name: tag.name,
                Value: tag.value,
              })),
            }
          : {}),
      }),
    });
    let response: Response;
    try {
      response = await fetchImpl(request, {
        signal: deadline(20_000, signal),
      });
    } catch (error) {
      return {
        ok: false,
        error: `SES couldn't be reached (${error instanceof Error ? error.name : "error"})`,
        retry: true,
      };
    }
    const body = (await response.json().catch(() => null)) as {
      MessageId?: string;
      message?: string;
    } | null;
    if (response.ok && body?.MessageId) return { ok: true, id: body.MessageId };
    return {
      ok: false,
      error: `SES refused the message (${response.status}${body?.message ? `: ${body.message}` : ""})`,
      retry: retryable(response.status),
    };
  }
  return {
    kind: "ses",
    idempotent: false,
    async send(emails, _key, { signal } = {}) {
      const results: SentMessage[] = new Array(emails.length);
      let next = 0;
      const worker = async () => {
        while (next < emails.length) {
          const index = next++;
          results[index] = await one(emails[index] as OutgoingEmail, signal);
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(concurrency, emails.length) }, worker),
      );
      // Nothing taken and every refusal retryable: the call itself failed.
      if (results.every((result) => !result.ok && result.retry))
        throw new TransportError(
          (results[0] as { error: string } | undefined)?.error ??
            "SES took nothing",
          true,
        );
      return results;
    },
  };
}

/** Development: each message goes to the log, and nothing is delivered. */
export function logTransport(log: (line: Record<string, unknown>) => void) {
  return {
    kind: "log",
    idempotent: true,
    async send(emails) {
      return emails.map((email) => {
        log({ to: email.to, subject: email.subject, bytes: email.html.length });
        return { ok: true as const, id: `log-${crypto.randomUUID()}` };
      });
    },
  } satisfies Transport;
}

/** The tests' provider: keeps every call, and fails when told to. */
export function fakeTransport({ idempotent = true } = {}) {
  const calls: { key: string; emails: OutgoingEmail[] }[] = [];
  const seen = new Map<string, SentMessage[]>();
  let failing: TransportError | null = null;
  let refuse: ((email: OutgoingEmail) => SentMessage | null) | null = null;
  const transport: Transport & {
    calls: typeof calls;
    sent: () => OutgoingEmail[];
    failNext: (error: TransportError | null) => void;
    refuseWhen: (rule: typeof refuse) => void;
  } = {
    kind: "fake",
    idempotent,
    calls,
    sent: () => calls.flatMap((call) => call.emails),
    failNext(error) {
      failing = error;
    },
    refuseWhen(rule) {
      refuse = rule;
    },
    async send(emails, key) {
      if (failing) {
        const error = failing;
        failing = null;
        throw error;
      }
      // Like Resend: a repeated key sends nothing and answers as before.
      const before = idempotent ? seen.get(key) : undefined;
      if (before) return before;
      calls.push({ key, emails });
      const results = emails.map(
        (email): SentMessage =>
          refuse?.(email) ?? { ok: true, id: `fake-${crypto.randomUUID()}` },
      );
      seen.set(key, results);
      return results;
    },
  };
  return transport;
}
export type FakeTransport = ReturnType<typeof fakeTransport>;

export type ProviderEnv = Pick<
  Environment,
  | "NODE_ENV"
  | "EMAIL_PROVIDER"
  | "NEWSLETTER_PROVIDER"
  | "RESEND_API_KEY"
  | "RESEND_WEBHOOK_SECRET"
  | "AWS_SES_REGION"
  | "AWS_SES_ACCESS_KEY_ID"
  | "AWS_SES_SECRET_ACCESS_KEY"
  | "AWS_SES_CONFIGURATION_SET"
  | "AWS_SES_SNS_TOPIC_ARN"
>;

/**
 * Which provider the environment chooses, without building it. Resend is
 * the default: its key alone chooses it. SES's keys alone choose SES.
 * Neither, outside production, logs instead of sending. NEWSLETTER_PROVIDER
 * is EMAIL_PROVIDER's old name, read for one release.
 */
export function providerKind(env: ProviderEnv): NewsletterProvider | null {
  return (
    env.EMAIL_PROVIDER ??
    env.NEWSLETTER_PROVIDER ??
    (env.RESEND_API_KEY
      ? "resend"
      : env.AWS_SES_ACCESS_KEY_ID
        ? "ses"
        : env.NODE_ENV === "production"
          ? null
          : "log")
  );
}

/** The settings a provider still needs before it can send, by name. */
export function missingProviderSettings(
  env: ProviderEnv,
  kind: NewsletterProvider | null,
) {
  if (kind === "ses")
    return (
      [
        ["AWS_SES_REGION", env.AWS_SES_REGION],
        ["AWS_SES_ACCESS_KEY_ID", env.AWS_SES_ACCESS_KEY_ID],
        ["AWS_SES_SECRET_ACCESS_KEY", env.AWS_SES_SECRET_ACCESS_KEY],
      ] as const
    )
      .filter(([, value]) => !value)
      .map(([name]) => name);
  if (kind === "resend") return env.RESEND_API_KEY ? [] : ["RESEND_API_KEY"];
  return [];
}

/** The provider the environment chooses, or why there's none. */
export function providerFromEnv(
  env: ProviderEnv,
  log: (line: Record<string, unknown>) => void,
): {
  kind: NewsletterProvider | null;
  transport: Transport | null;
  problem: string | null;
  /** Bounces and complaints can reach us. */
  webhook: boolean;
} {
  const kind = providerKind(env);
  if (kind === "resend") {
    if (!env.RESEND_API_KEY)
      return {
        kind,
        transport: null,
        problem: "Set RESEND_API_KEY to send through Resend.",
        webhook: !!env.RESEND_WEBHOOK_SECRET,
      };
    return {
      kind,
      transport: resendTransport(env.RESEND_API_KEY),
      problem: null,
      webhook: !!env.RESEND_WEBHOOK_SECRET,
    };
  }
  if (kind === "ses") {
    const missing = missingProviderSettings(env, kind);
    if (missing.length)
      return {
        kind,
        transport: null,
        problem: `Set ${missing.join(", ")} to send through Amazon SES.`,
        webhook: !!env.AWS_SES_SNS_TOPIC_ARN,
      };
    return {
      kind,
      transport: sesTransport({
        region: env.AWS_SES_REGION as string,
        accessKeyId: env.AWS_SES_ACCESS_KEY_ID as string,
        secretAccessKey: env.AWS_SES_SECRET_ACCESS_KEY as string,
        configurationSet: env.AWS_SES_CONFIGURATION_SET,
      }),
      problem: null,
      webhook: !!env.AWS_SES_SNS_TOPIC_ARN,
    };
  }
  if (kind === "log")
    return {
      kind,
      transport: logTransport(log),
      problem:
        env.NODE_ENV === "production"
          ? "The development log delivers nothing: set EMAIL_PROVIDER to resend or ses."
          : null,
      webhook: false,
    };
  return {
    kind: null,
    transport: null,
    problem:
      "Choose a sending provider: set RESEND_API_KEY to send through Resend, or the AWS_SES_ keys (with EMAIL_PROVIDER=ses) for Amazon SES.",
    webhook: false,
  };
}
