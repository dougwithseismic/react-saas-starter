/*
 * Account mail (PRD 116): every kind renders from its template and goes out
 * through the shared transport from EMAIL_FROM, tagged as account mail.
 * Nothing here reaches Resend or SES: the sender gets the fake transport,
 * and the providers' own transports get a stubbed fetch.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { emailKinds } from "@repo/contracts";
import { readEnvironment } from "../../src/config/env.js";
import {
  createEmailSender,
  createTemplateEmail,
  emailConfigured,
  emailFailureRetryable,
  missingEmailSettings,
} from "../../src/modules/auth/email.js";
import { setTemplateEdits } from "../../src/modules/email/edits.js";
import {
  fakeTransport,
  providerFromEnv,
  resendTransport,
  sesTransport,
  TransportError,
} from "../../src/modules/email/transport.js";

const base = {
  DATABASE_URL: "postgres://localhost/test",
  BETTER_AUTH_SECRET: "a".repeat(32),
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  APP_NAME: "Acme",
};
const env = readEnvironment({
  ...base,
  RESEND_API_KEY: "re_test_key",
  RESEND_WEBHOOK_SECRET: "whsec_dGVzdA==",
  EMAIL_FROM: "Acme <hello@mail.acme.test>",
});
const bare = readEnvironment(base);

test("with Resend's key, its webhook secret and EMAIL_FROM, every kind sends with HTML and text from mail.", async () => {
  assert.deepEqual(missingEmailSettings(env), []);
  const transport = fakeTransport();
  const send = createEmailSender(env, transport);
  assert.equal(emailConfigured(env), true);
  for (const kind of emailKinds) {
    await send({
      kind,
      email: "sam@example.com",
      name: "Sam",
      url: `http://localhost:4300/${kind}`,
      subject: kind === "notice" ? "Two experiments need a look" : undefined,
      body: "First line.\n\nSecond paragraph.",
      title: "The checklist",
      organizationName: "Northwind",
    });
  }
  const sent = transport.sent();
  assert.equal(sent.length, emailKinds.length);
  for (const [index, email] of sent.entries()) {
    const kind = emailKinds[index] ?? "";
    assert.equal(email.from, "Acme <hello@mail.acme.test>", kind);
    assert.equal(email.to, "sam@example.com");
    assert.equal(email.stream, "account");
    assert.ok(email.subject.length > 0, `${kind} has a subject`);
    assert.ok(email.html.includes("<html"), `${kind} has HTML`);
    assert.ok(
      email.html.includes(`http://localhost:4300/${kind}`) ||
        kind === "formReply",
      `${kind} links its url`,
    );
    assert.ok(email.text.length > 0, `${kind} has a text part`);
    assert.ok(!email.text.includes("<"), `${kind}'s text part is text`);
  }
  assert.equal(
    sent[emailKinds.indexOf("notice")]?.subject,
    "Two experiments need a look",
  );
  assert.match(
    sent[emailKinds.indexOf("invitation")]?.subject ?? "",
    /Sam invited you to Northwind on Acme/,
  );
});

test("a template escapes what it's given and keeps the subject to one line", async () => {
  const transport = fakeTransport();
  await createEmailSender(
    env,
    transport,
  )({
    kind: "notice",
    email: "sam@example.com",
    name: "",
    url: "http://localhost:4300/admin",
    subject: "Line one\r\nBcc: someone@example.com",
    body: "<script>alert(1)</script>",
  });
  const [email] = transport.sent();
  assert.equal(email?.subject, "Line one Bcc: someone@example.com");
  assert.ok(!email?.html.includes("<script>"));
  assert.ok(email?.html.includes("&lt;script&gt;"));
});

test("reply-to, one-click unsubscribe and the caller's key go with the email", async () => {
  const transport = fakeTransport();
  const send = createEmailSender(env, transport);
  await send(
    {
      kind: "enquiry",
      email: "owner@example.com",
      name: "Jo",
      url: "http://localhost:4300/admin/audience",
      body: "Hello",
      replyTo: "jo@example.com",
    },
    { idempotencyKey: "enquiry-1" },
  );
  await send({
    kind: "download",
    email: "reader@example.com",
    name: "",
    url: "http://localhost:4300/email/download?token=t",
    unsubscribeUrl: "http://localhost:4300/email/unsubscribe?token=u",
  });
  await send({
    kind: "review",
    email: "buyer@example.com",
    name: "Sam",
    url: "http://localhost:4300/account/reviews",
    body: "How was it?",
    unsubscribeUrl: "http://localhost:4300/email/review-requests?token=r",
    oneClickUrl: "http://localhost:4300/api/reviews/requests/one-click?token=r",
  });
  const [enquiry, download, review] = transport.calls;
  assert.equal(enquiry?.key, "enquiry-1");
  assert.equal(enquiry?.emails[0]?.replyTo, "jo@example.com");
  assert.deepEqual(enquiry?.emails[0]?.headers, {});
  assert.match(download?.key ?? "", /^[0-9a-f-]{36}$/, "a key of its own");
  assert.deepEqual(download?.emails[0]?.headers, {
    "List-Unsubscribe": "<http://localhost:4300/email/unsubscribe?token=u>",
  });
  // A one-click address goes in the header, and the email's own link in
  // its words.
  assert.deepEqual(review?.emails[0]?.headers, {
    "List-Unsubscribe":
      "<http://localhost:4300/api/reviews/requests/one-click?token=r>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
  assert.ok(
    review?.emails[0]?.html.includes(
      "http://localhost:4300/email/review-requests?token=r",
    ),
  );
  assert.ok(!review?.emails[0]?.html.includes("one-click"));
});

test("with no provider, every feature says email isn't set up and nothing throws until a send", async () => {
  assert.equal(emailConfigured(bare), false);
  assert.deepEqual(missingEmailSettings(bare), [
    "RESEND_API_KEY",
    "EMAIL_FROM",
  ]);
  const send = createEmailSender(bare);
  await assert.rejects(
    send({ kind: "resetPassword", email: "a@example.com", name: "", url: "x" }),
    /Email delivery is not configured/,
  );
  // A key without a from address isn't enough, and the other way round.
  const keyOnly = readEnvironment({ ...base, RESEND_API_KEY: "re_test_key" });
  assert.equal(emailConfigured(keyOnly), false);
  assert.deepEqual(missingEmailSettings(keyOnly), ["EMAIL_FROM"]);
  const fromOnly = readEnvironment({
    ...base,
    EMAIL_FROM: "hello@mail.acme.test",
  });
  assert.equal(emailConfigured(fromOnly), false);
  // The newsletter's development log isn't a provider for account mail.
  const logged = readEnvironment({
    ...base,
    NEWSLETTER_PROVIDER: "log",
    EMAIL_FROM: "hello@mail.acme.test",
  });
  assert.equal(emailConfigured(logged), false);
  // With Resend's key too, the old log setting is what's in the way: say so.
  const loggedWithKey = readEnvironment({
    ...base,
    NEWSLETTER_PROVIDER: "log",
    RESEND_API_KEY: "re_test_key",
    EMAIL_FROM: "hello@mail.acme.test",
  });
  assert.equal(emailConfigured(loggedWithKey), false);
  assert.deepEqual(missingEmailSettings(loggedWithKey), ["EMAIL_PROVIDER"]);
});

test("EMAIL_FROM must be an address, or a name and an address", () => {
  assert.throws(() => readEnvironment({ ...base, EMAIL_FROM: "Acme" }));
  assert.throws(() => readEnvironment({ ...base, EMAIL_FROM: "Acme <nope>" }));
  assert.doesNotThrow(() =>
    readEnvironment({ ...base, EMAIL_FROM: '"Acme, Inc" <hi@mail.acme.test>' }),
  );
});

test("a refusal or an outage fails safely, saying whether to try again", async () => {
  const message = {
    kind: "resetPassword" as const,
    email: "secret@example.com",
    name: "Name",
    url: "https://example.com/token",
  };
  const busy = fakeTransport();
  busy.failNext(new TransportError("secret-provider-response", true));
  const refused = fakeTransport();
  refused.refuseWhen(() => ({
    ok: false,
    error: "secret-provider-response",
    retry: false,
  }));
  const broken = fakeTransport();
  broken.failNext(new TransportError("secret-provider-response", false));
  for (const [transport, retryable] of [
    [busy, true],
    [refused, false],
    [broken, false],
  ] as const) {
    const error = await createEmailSender(
      env,
      transport,
    )(message).then(
      () => null,
      (caught: unknown) => caught,
    );
    assert.ok(String(error).includes("Email delivery failed"));
    assert.ok(!String(error).includes("secret-provider-response"));
    assert.equal(emailFailureRetryable(error), retryable);
  }
});

test("Resend takes one email through /emails, tagged with its stream, under the caller's key", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const transport = resendTransport("re_test_key", async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Response.json({ id: "re_1" });
  });
  const sent = await transport.send(
    [
      {
        from: "Acme <hello@mail.acme.test>",
        to: "sam@example.com",
        replyTo: "jo@example.com",
        subject: "Hi",
        html: "<p>Hi</p>",
        text: "Hi",
        headers: {},
        stream: "account",
      },
    ],
    "reset-1",
    { signal: new AbortController().signal },
  );
  assert.deepEqual(sent, [{ ok: true, id: "re_1" }]);
  assert.equal(calls[0]?.url, "https://api.resend.com/emails");
  assert.equal(
    new Headers(calls[0]?.init.headers).get("idempotency-key"),
    "reset-1",
  );
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {
    from: "Acme <hello@mail.acme.test>",
    to: ["sam@example.com"],
    subject: "Hi",
    html: "<p>Hi</p>",
    text: "Hi",
    headers: {},
    reply_to: "jo@example.com",
    tags: [{ name: "stream", value: "account" }],
  });
  assert.ok(calls[0]?.init.signal);
});

test("Resend's refusal of one email is retried only when it was busy", async () => {
  const email = {
    from: "hello@mail.acme.test",
    to: "sam@example.com",
    subject: "Hi",
    html: "<p>Hi</p>",
    text: "Hi",
    headers: {},
  };
  for (const [status, retry] of [
    [429, true],
    [503, true],
    [422, false],
  ] as const) {
    const transport = resendTransport("re_test_key", async () =>
      Response.json({ message: "nope" }, { status }),
    );
    await assert.rejects(
      transport.send([email], "k"),
      (error) =>
        error instanceof TransportError &&
        error.retry === retry &&
        error.message.startsWith("Resend refused the email"),
    );
  }
});

test("EMAIL_PROVIDER=ses sends account mail through SES, tagged with its stream", async () => {
  const ses = readEnvironment({
    ...base,
    EMAIL_PROVIDER: "ses",
    RESEND_API_KEY: "re_test_key",
    AWS_SES_REGION: "eu-west-1",
    AWS_SES_ACCESS_KEY_ID: "AKIAEXAMPLEEXAMPLE",
    AWS_SES_SECRET_ACCESS_KEY: "secretsecretsecretsecret",
    EMAIL_FROM: "hello@mail.acme.test",
  });
  assert.equal(providerFromEnv(ses, () => {}).kind, "ses");
  assert.equal(emailConfigured(ses), true);
  assert.deepEqual(
    missingEmailSettings({ ...ses, AWS_SES_REGION: undefined }),
    ["AWS_SES_REGION"],
  );
  const bodies: Record<string, unknown>[] = [];
  const transport = sesTransport(
    {
      region: "eu-west-1",
      accessKeyId: "AKIAEXAMPLEEXAMPLE",
      secretAccessKey: "secretsecretsecretsecret",
    },
    async (input) => {
      const request = input as Request;
      assert.equal(
        request.url,
        "https://email.eu-west-1.amazonaws.com/v2/email/outbound-emails",
      );
      bodies.push(await request.json());
      return Response.json({ MessageId: "ses-1" });
    },
  );
  await createEmailSender(
    ses,
    transport,
  )({
    kind: "order",
    email: "buyer@example.com",
    name: "Sam",
    url: "http://localhost:4300/store/complete",
    subject: "Your order",
    body: "Thanks",
  });
  assert.deepEqual(bodies[0]?.EmailTags, [
    { Name: "stream", Value: "account" },
  ]);
  assert.equal(bodies[0]?.FromEmailAddress, "hello@mail.acme.test");
});

test("EMAIL_PROVIDER wins over NEWSLETTER_PROVIDER, which is still read for one release", () => {
  const keys = {
    RESEND_API_KEY: "re_test_key",
    AWS_SES_REGION: "eu-west-1",
    AWS_SES_ACCESS_KEY_ID: "AKIAEXAMPLEEXAMPLE",
    AWS_SES_SECRET_ACCESS_KEY: "secretsecretsecretsecret",
  };
  const old = readEnvironment({ ...base, ...keys, NEWSLETTER_PROVIDER: "ses" });
  assert.equal(providerFromEnv(old, () => {}).kind, "ses");
  const both = readEnvironment({
    ...base,
    ...keys,
    NEWSLETTER_PROVIDER: "ses",
    EMAIL_PROVIDER: "resend",
  });
  assert.equal(providerFromEnv(both, () => {}).kind, "resend");
});

test("hooks send a kind by its template's name and are refused an unknown one", async () => {
  const transport = fakeTransport();
  const email = createTemplateEmail(env, transport);
  await email(
    "notice",
    "sam@example.com",
    { subject: "Welcome aboard", body: "Hi" },
    { idempotencyKey: "hook-1" },
  );
  assert.equal(transport.calls[0]?.key, "hook-1");
  assert.equal(transport.sent()[0]?.subject, "Welcome aboard");
  assert.ok(transport.sent()[0]?.html.includes("http://localhost:4300"));
  await assert.rejects(
    email("tmpl_welcome", "sam@example.com"),
    /isn't an email template: use one of resetPassword/,
  );
  await assert.rejects(
    createTemplateEmail(bare)("notice", "sam@example.com"),
    /Email isn't set up: add RESEND_API_KEY and EMAIL_FROM/,
  );
});

test("a saved edit sends in place of the template, and one that won't render falls back to it", async (t) => {
  t.after(() => setTemplateEdits(null));
  const warnings: string[] = [];
  const edit = (content: unknown[]) => ({
    subject: "New {{siteName}} password",
    preview: "",
    content: { type: "doc" as const, content },
  });
  const transport = fakeTransport();
  const send = createEmailSender(env, transport);
  const message = {
    kind: "resetPassword" as const,
    email: "sam@example.com",
    name: "Sam",
    url: "http://localhost:4300/reset",
  };

  setTemplateEdits(
    async () =>
      edit([
        {
          type: "paragraph",
          content: [{ type: "text", text: "Pick one at {{url}}" }],
        },
      ]),
    (warning) => warnings.push(warning),
  );
  await send(message);
  // A test of a draft passes its own edit; null is the template in code.
  await send(message, { edit: null });

  setTemplateEdits(
    async () => edit([null]),
    (warning) => warnings.push(warning),
  );
  await send(message);

  const [saved, inCode, fallback] = transport.sent();
  assert.equal(saved?.subject, "New Acme password");
  assert.match(saved?.text ?? "", /Pick one at http:\/\/localhost:4300\/reset/);
  assert.notEqual(inCode?.subject, "New Acme password");
  assert.equal(fallback?.subject, inCode?.subject);
  assert.equal(fallback?.html, inCode?.html);
  assert.deepEqual(warnings, [
    "The resetPassword email's edit wouldn't render, so its template in code was sent",
  ]);
});
