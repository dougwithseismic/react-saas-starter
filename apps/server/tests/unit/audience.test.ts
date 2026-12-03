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
import { fakeTransport } from "../../src/modules/email/transport.js";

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

test("audience emails show their link, title and unsubscribe link", async () => {
  const env = readEnvironment({
    DATABASE_URL: "postgres://localhost/test",
    BETTER_AUTH_SECRET: "a".repeat(32),
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    RESEND_API_KEY: "re_test_key",
    EMAIL_FROM: "hello@mail.example.test",
  });
  const transport = fakeTransport();
  const sender = createEmailSender(env, transport);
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
  const [confirm, download] = transport.sent();
  assert.match(confirm?.subject ?? "", /Confirm your subscription/);
  assert.ok(
    confirm?.html.includes("https://example.com/email/confirm?token=t"),
  );
  assert.ok(
    confirm?.html.includes("https://example.com/email/unsubscribe?token=u"),
  );
  assert.equal(
    confirm?.headers["List-Unsubscribe"],
    "<https://example.com/email/unsubscribe?token=u>",
  );
  assert.equal(download?.subject, "Your download: The guide");
  assert.ok(
    download?.text.includes("https://example.com/email/download?token=d"),
  );
});
