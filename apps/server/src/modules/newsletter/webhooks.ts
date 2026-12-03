/*
 * Bounces, complaints and deliveries from the provider (PRD 100): Resend's
 * webhooks are signed with Svix, SES's events come through SNS, signed with
 * an AWS certificate. Each is checked before anything is read, and turned
 * into the same few events. An event for a message we didn't send changes
 * nothing (the service matches the provider's id), so a forged or stray
 * one can't suppress an address. Account mail (PRD 116) comes through the
 * same webhook, told apart by the `stream` tag it was sent with.
 */
import { createHmac, createVerify, timingSafeEqual } from "node:crypto";
import { type EmailStream, emailStreams } from "@repo/contracts";

export type ProviderEvent = (
  | { kind: "delivered"; providerId: string; at: Date }
  | {
      kind: "bounced";
      providerId: string;
      email: string;
      hard: boolean;
      /** The provider skipped it: the address is on its suppression list. */
      suppressed?: boolean;
      detail: string;
      at: Date;
    }
  | { kind: "complained"; providerId: string; email: string; at: Date }
) & { stream?: EmailStream };

/**
 * The stream a message was tagged with when it was sent, if any: Resend's
 * webhooks carry tags as an object, SES's as lists of values by name.
 */
function streamOf(tags: unknown): { stream?: EmailStream } {
  const value = (tags as Record<string, unknown> | undefined)?.stream;
  const stream = Array.isArray(value) ? value[0] : value;
  return emailStreams.includes(stream as EmailStream)
    ? { stream: stream as EmailStream }
    : {};
}

/* Resend (Svix) ---------------------------------------------------------- */

const toleranceSeconds = 5 * 60;

/**
 * Whether a Svix-signed request is genuine: an HMAC-SHA256 of
 * `id.timestamp.body` with the secret, sent within five minutes.
 */
export function verifySvix(
  secret: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  body: string,
  now = Date.now(),
) {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  const sent = Number(timestamp);
  if (!Number.isFinite(sent) || Math.abs(now / 1000 - sent) > toleranceSeconds)
    return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest();
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** The events a Resend webhook carries that we act on. */
export function resendEvents(payload: unknown): ProviderEvent[] {
  const event = payload as {
    type?: string;
    created_at?: string;
    data?: {
      email_id?: string;
      to?: string[];
      tags?: unknown;
      bounce?: { type?: string; subType?: string; message?: string };
    };
  };
  const providerId = event.data?.email_id;
  if (!providerId) return [];
  const at = new Date(event.created_at ?? Date.now());
  const email = (event.data?.to?.[0] ?? "").toLowerCase();
  const stream = streamOf(event.data?.tags);
  switch (event.type) {
    case "email.delivered":
      return [{ kind: "delivered", providerId, at, ...stream }];
    case "email.bounced": {
      const bounce = event.data?.bounce;
      return [
        {
          kind: "bounced",
          providerId,
          email,
          // Resend passes SES's types: Permanent, Transient, Undetermined.
          hard: bounce?.type === "Permanent",
          detail: [bounce?.subType, bounce?.message]
            .filter(Boolean)
            .join(": ")
            .slice(0, 300),
          at,
          ...stream,
        },
      ];
    }
    // Resend didn't send it: the address bounced or complained before,
    // from any of the account's domains. As good as a hard bounce.
    case "email.suppressed":
      return [
        {
          kind: "bounced",
          providerId,
          email,
          hard: true,
          suppressed: true,
          detail: "On Resend's suppression list",
          at,
          ...stream,
        },
      ];
    case "email.complained":
      return [{ kind: "complained", providerId, email, at, ...stream }];
    default:
      return [];
  }
}

/* SES (SNS) -------------------------------------------------------------- */

export type SnsMessage = {
  Type: string;
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  Subject?: string;
  Token?: string;
  SubscribeURL?: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
};

const signedFields: Record<string, (keyof SnsMessage)[]> = {
  Notification: [
    "Message",
    "MessageId",
    "Subject",
    "Timestamp",
    "TopicArn",
    "Type",
  ],
  SubscriptionConfirmation: [
    "Message",
    "MessageId",
    "SubscribeURL",
    "Timestamp",
    "Token",
    "TopicArn",
    "Type",
  ],
};

/** Only AWS's own SNS hosts serve the signing certificate. */
export function isSnsCertUrl(url: string) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(parsed.hostname) &&
      parsed.pathname.endsWith(".pem")
    );
  } catch {
    return false;
  }
}

/** The string SNS signs: each present field's name and value, a line each. */
export function snsStringToSign(message: SnsMessage) {
  const fields = signedFields[message.Type];
  if (!fields) return null;
  return fields
    .filter((field) => message[field] !== undefined)
    .map((field) => `${field}\n${message[field]}\n`)
    .join("");
}

export type CertificateFetch = (url: string) => Promise<string>;

/**
 * Whether an SNS message is genuine and from the expected topic: signed
 * with the certificate at an AWS address (SHA1 for version 1, SHA256 for
 * 2). Certificates are kept once fetched.
 */
export function snsVerifier(
  topicArn: string,
  fetchCertificate: CertificateFetch = async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`Certificate fetch ${response.status}`);
    return response.text();
  },
) {
  const certificates = new Map<string, Promise<string>>();
  return async function verify(message: SnsMessage) {
    if (message.TopicArn !== topicArn) return false;
    if (!isSnsCertUrl(message.SigningCertURL)) return false;
    const text = snsStringToSign(message);
    if (!text) return false;
    const algorithm =
      message.SignatureVersion === "2"
        ? "RSA-SHA256"
        : message.SignatureVersion === "1"
          ? "RSA-SHA1"
          : null;
    if (!algorithm) return false;
    let pem = certificates.get(message.SigningCertURL);
    if (!pem) {
      pem = fetchCertificate(message.SigningCertURL);
      certificates.set(message.SigningCertURL, pem);
      pem.catch(() => certificates.delete(message.SigningCertURL));
    }
    try {
      return createVerify(algorithm)
        .update(text, "utf8")
        .verify(await pem, message.Signature, "base64");
    } catch {
      return false;
    }
  };
}

/** The events an SES notification (event publishing or feedback) carries. */
export function sesEvents(message: string): ProviderEvent[] {
  let event: {
    eventType?: string;
    notificationType?: string;
    mail?: { messageId?: string; timestamp?: string; tags?: unknown };
    bounce?: {
      bounceType?: string;
      bounceSubType?: string;
      timestamp?: string;
      bouncedRecipients?: { emailAddress?: string; diagnosticCode?: string }[];
    };
    complaint?: {
      timestamp?: string;
      complainedRecipients?: { emailAddress?: string }[];
    };
    delivery?: { timestamp?: string };
  };
  try {
    event = JSON.parse(message);
  } catch {
    return [];
  }
  const providerId = event.mail?.messageId;
  if (!providerId) return [];
  const stream = streamOf(event.mail?.tags);
  const type = event.eventType ?? event.notificationType;
  if (type === "Delivery")
    return [
      {
        kind: "delivered",
        providerId,
        at: new Date(event.delivery?.timestamp ?? Date.now()),
        ...stream,
      },
    ];
  if (type === "Bounce") {
    const bounce = event.bounce;
    return (bounce?.bouncedRecipients ?? []).map((recipient) => ({
      kind: "bounced" as const,
      providerId,
      email: (recipient.emailAddress ?? "").toLowerCase(),
      hard: bounce?.bounceType === "Permanent",
      // SES's account-level and global suppression lists.
      ...(bounce?.bounceSubType === "OnAccountSuppressionList" ||
      bounce?.bounceSubType === "Suppressed"
        ? { suppressed: true }
        : {}),
      detail: [bounce?.bounceSubType, recipient.diagnosticCode]
        .filter(Boolean)
        .join(": ")
        .slice(0, 300),
      at: new Date(bounce?.timestamp ?? Date.now()),
      ...stream,
    }));
  }
  if (type === "Complaint")
    return (event.complaint?.complainedRecipients ?? []).map((recipient) => ({
      kind: "complained" as const,
      providerId,
      email: (recipient.emailAddress ?? "").toLowerCase(),
      at: new Date(event.complaint?.timestamp ?? Date.now()),
      ...stream,
    }));
  return [];
}
