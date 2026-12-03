/*
 * Account mail in tests (PRD 116): the real sender, rendering every
 * template, over the fake transport, with each message kept as it was
 * asked for so a test can read its link. Nothing reaches a provider.
 */
import type { Environment } from "../../src/config/env.js";
import {
  createEmailSender,
  type SendEmail,
  type TransactionalEmail,
} from "../../src/modules/auth/email.js";
import { fakeTransport } from "../../src/modules/email/transport.js";

/** What a test's environment adds so every kind of email sends. */
export const testEmailEnv = {
  RESEND_API_KEY: "re_test_key",
  EMAIL_FROM: "Starter <hello@mail.example.test>",
};

export function recordingEmail(env: Environment, transport = fakeTransport()) {
  const sent: TransactionalEmail[] = [];
  const real = createEmailSender(env, transport);
  const send: SendEmail = async (message, options) => {
    sent.push(message);
    await real(message, options);
  };
  return { send, sent, transport };
}

/** One email as the app asked Resend's API to send it. */
export type ResendEmail = {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  reply_to?: string;
  tags?: { name: string; value: string }[];
};

/**
 * Stands in for Resend's API on the global fetch, for code that builds its
 * own sender from the environment: each email is kept and nothing leaves
 * the process. `refuse` answers an email with an error status instead.
 * Other requests go through; `restore` puts the real fetch back.
 */
export function stubResend(
  refuse: (email: ResendEmail) => number | undefined = () => undefined,
) {
  const sent: ResendEmail[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    if (!String(input).startsWith("https://api.resend.com/"))
      return real(input, init);
    const body = JSON.parse(String(init?.body));
    const emails: ResendEmail[] = Array.isArray(body) ? body : [body];
    sent.push(...emails);
    const status = emails.map(refuse).find(Boolean);
    if (status)
      return Response.json(
        { name: "validation_error", message: "Refused" },
        { status },
      );
    const ids = emails.map(() => ({ id: crypto.randomUUID() }));
    return Response.json(Array.isArray(body) ? { data: ids } : ids[0]);
  }) as typeof fetch;
  return {
    sent,
    restore() {
      globalThis.fetch = real;
    },
  };
}
