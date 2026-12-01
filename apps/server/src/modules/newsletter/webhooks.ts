/*
 * Bounces, complaints and deliveries from the provider (PRD 100): Resend's
 * webhooks are signed with Svix, SES's events come through SNS, signed with
 * an AWS certificate. Each is checked before anything is read, and turned
 * into the same few events. An event for a message we didn't send changes
 * nothing (the service matches the provider's id), so a forged or stray
 * one can't suppress an address.
 */
import { createHmac, createVerify, timingSafeEqual } from "node:crypto";

export type ProviderEvent =
  | { kind: "delivered"; providerId: string; at: Date }
  | {
      kind: "bounced";
      providerId: string;
      email: string;
      hard: boolean;
      detail: string;
      at: Date;
    }
  | { kind: "complained"; providerId: string; email: string; at: Date };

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
      bounce?: { type?: string; subType?: string; message?: string };
    };
  };
  const providerId = event.data?.email_id;
  if (!providerId) return [];
  const at = new Date(event.created_at ?? Date.now());
  const email = (event.data?.to?.[0] ?? "").toLowerCase();
  switch (event.type) {
    case "email.delivered":
      return [{ kind: "delivered", providerId, at }];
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
        },
      ];
    }
    case "email.complained":
      return [{ kind: "complained", providerId, email, at }];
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
    mail?: { messageId?: string; timestamp?: string };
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
  const type = event.eventType ?? event.notificationType;
  if (type === "Delivery")
    return [
      {
        kind: "delivered",
        providerId,
        at: new Date(event.delivery?.timestamp ?? Date.now()),
      },
    ];
  if (type === "Bounce") {
    const bounce = event.bounce;
    return (bounce?.bouncedRecipients ?? []).map((recipient) => ({
      kind: "bounced" as const,
      providerId,
      email: (recipient.emailAddress ?? "").toLowerCase(),
      hard: bounce?.bounceType === "Permanent",
      detail: [bounce?.bounceSubType, recipient.diagnosticCode]
        .filter(Boolean)
        .join(": ")
        .slice(0, 300),
      at: new Date(bounce?.timestamp ?? Date.now()),
    }));
  }
  if (type === "Complaint")
    return (event.complaint?.complainedRecipients ?? []).map((recipient) => ({
      kind: "complained" as const,
      providerId,
      email: (recipient.emailAddress ?? "").toLowerCase(),
      at: new Date(event.complaint?.timestamp ?? Date.now()),
    }));
  return [];
}
