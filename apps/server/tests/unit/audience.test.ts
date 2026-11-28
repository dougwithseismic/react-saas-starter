import assert from "node:assert/strict";
import test from "node:test";
import {
  audienceLimits,
  downloadUrlSchema,
  subscribeInputSchema,
  toCsv,
} from "@repo/contracts";
import { readEnvironment } from "../../src/config/env.js";
import { looksLikeBot } from "../../src/modules/audience/service.js";
import { createEmailSender } from "../../src/modules/auth/email.js";

test("a filled honeypot, a missing timer or a too-fast post is a bot", () => {
  const min = audienceLimits.signupFillMs;
  assert.equal(looksLikeBot({ elapsedMs: min }, min), false);
  assert.equal(looksLikeBot({ elapsedMs: min, nickname: "  " }, min), false);
  assert.equal(looksLikeBot({ elapsedMs: min, nickname: "x" }, min), true);
  assert.equal(looksLikeBot({ elapsedMs: min - 1 }, min), true);
  assert.equal(looksLikeBot({}, min), true);
});

test("signup addresses are trimmed and lowercased before they're checked", () => {
  const parsed = subscribeInputSchema.parse({
    email: "  Ada@Example.COM ",
    consent: "Email me",
    source: "Footer",
  });
  assert.equal(parsed.email, "ada@example.com");
  assert.equal(parsed.source, "footer");
  assert.equal(
    subscribeInputSchema.safeParse({ email: "ada@", consent: "Email me" })
      .success,
    false,
  );
});

test("downloads point at an https address or a path on this site", () => {
  for (const ok of ["https://files.example.com/a.pdf", "/guides/setup"])
    assert.equal(downloadUrlSchema.safeParse(ok).success, true, ok);
  for (const bad of [
    "javascript:alert(1)",
    "//evil.example",
    "/\\evil",
    "ftp://x",
  ])
    assert.equal(downloadUrlSchema.safeParse(bad).success, false, bad);
});

test("CSV export quotes what needs it and defuses formulas", () => {
  assert.equal(
    toCsv([
      ["email", "note"],
      ["a@example.com", 'Said "hi", then left'],
      ["=HYPERLINK(1)", null],
      ["-1", "two\nlines"],
    ]),
    [
      "email,note",
      'a@example.com,"Said ""hi"", then left"',
      "'=HYPERLINK(1),",
      `'-1,"two\nlines"`,
    ].join("\r\n"),
  );
});

test("audience emails use their own templates and never join the Loops audience", async () => {
  const env = readEnvironment({
    DATABASE_URL: "postgres://localhost/test",
    BETTER_AUTH_SECRET: "a".repeat(32),
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    LOOPS_API_KEY: "test-key",
    LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID: "confirm",
    LOOPS_DOWNLOAD_TEMPLATE_ID: "download",
  });
  const requests: Record<string, unknown>[] = [];
  const sender = createEmailSender(env, (async (_url, options) => {
    requests.push(JSON.parse(String(options?.body)));
    return Response.json({ success: true });
  }) as typeof fetch);
  await sender({
    kind: "confirmSubscription",
    email: "a@example.com",
    name: "",
    url: "https://example.com/email/confirm?token=t",
    unsubscribeUrl: "https://example.com/email/unsubscribe?token=u",
  });
  await sender({
    kind: "download",
    email: "a@example.com",
    name: "",
    url: "https://example.com/email/download?token=d",
    title: "The guide",
  });
  // Unset, the enquiry template refuses rather than sending something else.
  await assert.rejects(
    sender({
      kind: "enquiry",
      email: "owner@example.com",
      name: "Ada",
      url: "https://example.com/admin/audience",
    }),
  );
  assert.deepEqual(requests, [
    {
      transactionalId: "confirm",
      email: "a@example.com",
      addToAudience: false,
      dataVariables: {
        url: "https://example.com/email/confirm?token=t",
        name: "",
        unsubscribeUrl: "https://example.com/email/unsubscribe?token=u",
      },
    },
    {
      transactionalId: "download",
      email: "a@example.com",
      addToAudience: false,
      dataVariables: {
        url: "https://example.com/email/download?token=d",
        name: "",
        title: "The guide",
      },
    },
  ]);
});
