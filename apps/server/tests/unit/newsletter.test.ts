import assert from "node:assert/strict";
import { createHmac, createSign, generateKeyPairSync } from "node:crypto";
import test from "node:test";
import {
  complaintRate,
  complaintRates,
  dnsBlock,
  type EmailPost,
  emailSlots,
  fillEmail,
  newsletterAddress,
  newsletterLimits,
  paywallBreakLine,
  presendIssues,
  warmupCap,
  warmupCaps,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";
import {
  fakeTransport,
  providerFromEnv,
  resendTransport,
} from "../../src/modules/email/transport.js";
import {
  checkDomain,
  type DnsResolver,
  organisationalDomain,
} from "../../src/modules/newsletter/dns.js";
import { newsletterFeed } from "../../src/modules/newsletter/rss.js";
import {
  isSnsCertUrl,
  resendEvents,
  type SnsMessage,
  sesEvents,
  snsStringToSign,
  snsVerifier,
  verifySvix,
} from "../../src/modules/newsletter/webhooks.js";

const frame = {
  siteName: "Fieldnotes",
  origin: "https://example.com",
  webUrl: "https://example.com/newsletter/spring-pricing",
  upgradeUrl: "https://example.com/pricing",
  postalAddress: "1 Harbour Row, Leith, EH6 6LX",
};
const post: EmailPost = {
  title: "Spring pricing notes",
  subtitle: "What we changed, and what we left alone",
  cover: { src: "https://example.com/media/cover.jpg", alt: "A price list" },
  body: "We raised the **Team** plan by a pound. Read [the plans](/pricing).",
  paidBody:
    "The numbers behind it: churn held at 2.1% for the six weeks after.",
  access: { rule: { paid: true }, paywall: null },
  preheader: "",
  authors: ["Morag Kerr"],
};

test("a newsletter address is the archive or a post, nothing else", () => {
  assert.deepEqual(newsletterAddress("/newsletter"), { kind: "archive" });
  assert.deepEqual(newsletterAddress("/newsletter/"), { kind: "archive" });
  assert.deepEqual(newsletterAddress("/newsletter/spring-pricing"), {
    kind: "post",
    slug: "spring-pricing",
  });
  assert.equal(newsletterAddress("/newsletter/a/b"), null);
  assert.equal(newsletterAddress("/newsletter/Bad_Slug"), null);
  assert.equal(newsletterAddress("/newsletters"), null);
});

test("the free copy stops at the paywall break; the full copy has it all", async () => {
  const free = await renderNewsletterEmail(post, "free", frame);
  const full = await renderNewsletterEmail(post, "full", frame);
  assert.ok(!free.html.includes("churn held"), "the paid part leaked");
  assert.ok(!free.text.includes("churn held"), "the paid part leaked (text)");
  assert.ok(free.html.includes(paywallBreakLine));
  assert.ok(full.html.includes("churn held"));
  assert.ok(full.text.includes("churn held"));
  assert.ok(!full.html.includes(paywallBreakLine));
  // A plain-text part, the cover's alt text and the unsubscribe slot.
  assert.ok(free.text.includes("Team"));
  assert.deepEqual(full.images[0], {
    src: "https://example.com/media/cover.jpg",
    alt: "A price list",
  });
  assert.ok(full.html.includes(emailSlots.unsubscribe));
  assert.ok(full.text.includes(emailSlots.unsubscribe));
  assert.ok(full.html.includes("1 Harbour Row"));
  // Links are slots, filled per recipient, the site link made absolute.
  assert.ok(full.links.includes("https://example.com/pricing"));
  const filled = fillEmail(full, {
    link: (index) => `https://example.com/l/d1.${index}.sig`,
    vote: (index) => `https://example.com/email/poll?token=d1.${index}.sig`,
    unsubscribe: "https://example.com/email/unsubscribe?token=t&x=<y>",
    preferences: "https://example.com/email/preferences?token=t",
    pixel: "https://example.com/l/o/d1.sig.gif",
  });
  assert.ok(!filled.html.includes("%%"));
  assert.ok(filled.html.includes("token=t&amp;x=&lt;y&gt;"));
  assert.ok(filled.text.includes("token=t&x=<y>"));
});

test("a post without a break sends the same copy to everyone", async () => {
  const open = { ...post, access: null, paidBody: "" };
  const free = await renderNewsletterEmail(open, "free", frame);
  const full = await renderNewsletterEmail(open, "full", frame);
  assert.equal(free.html, full.html);
});

test("the pre-send check: address, alt text, clipping, images, spam", async () => {
  const rendered = await renderNewsletterEmail(post, "full", frame);
  assert.deepEqual(
    presendIssues({
      post,
      subject: "Spring pricing notes",
      rendered: { ...rendered, words: 200 },
      postalAddress: frame.postalAddress,
    }),
    [],
  );
  const issues = presendIssues({
    post: { ...post, body: `${post.body} Act now, it's guaranteed.` },
    subject: "BIG NEWS",
    rendered: {
      ...rendered,
      html: "x".repeat(newsletterLimits.clipWarnBytes + 1),
      images: [
        { src: "https://example.com/a.png", alt: "" },
        { src: "https://example.com/b.png", alt: "" },
      ],
      words: 20,
    },
    postalAddress: "",
    brokenLinks: [{ url: "https://example.com/gone", problem: "404" }],
  });
  const kinds = issues.map((issue) => `${issue.kind}:${issue.level}`);
  for (const expected of [
    "address:error",
    "alt:warning",
    "size:warning",
    "images:warning",
    "spam:warning",
    "subject:warning",
    "links:warning",
  ])
    assert.ok(kinds.includes(expected), `${expected} in ${kinds.join(", ")}`);
});

test("warm-up caps double from 50, then lift; complaints pause at 0.3%", () => {
  assert.equal(warmupCap(0), 50);
  assert.equal(warmupCap(1), 100);
  assert.equal(warmupCap(-1), 50);
  assert.equal(warmupCap(warmupCaps.length), null);
  assert.equal(complaintRate(3, 1000), complaintRates.ceiling);
  assert.equal(complaintRate(0, 0), 0);
});

test("Svix signatures: genuine, tampered, stale", () => {
  const secret = `whsec_${Buffer.from("a-test-signing-key-32-bytes-long").toString("base64")}`;
  const body = JSON.stringify({ type: "email.delivered" });
  const now = Date.UTC(2026, 11, 1, 12);
  const timestamp = String(now / 1000);
  const sign = (text: string) =>
    createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64"))
      .update(`msg_1.${timestamp}.${text}`)
      .digest("base64");
  const headers = {
    id: "msg_1",
    timestamp,
    signature: `v1,bogus v1,${sign(body)}`,
  };
  assert.equal(verifySvix(secret, headers, body, now), true);
  assert.equal(verifySvix(secret, headers, `${body} `, now), false);
  assert.equal(verifySvix(secret, headers, body, now + 6 * 60 * 1000), false);
  assert.equal(
    verifySvix(secret, { ...headers, id: undefined }, body, now),
    false,
  );
});

test("Resend's events become bounces, complaints and deliveries", () => {
  assert.deepEqual(
    resendEvents({
      type: "email.bounced",
      created_at: "2026-12-01T12:00:00Z",
      data: {
        email_id: "re_1",
        to: ["Reader@Example.com"],
        bounce: {
          type: "Permanent",
          subType: "General",
          message: "No such user",
        },
      },
    }),
    [
      {
        kind: "bounced",
        providerId: "re_1",
        email: "reader@example.com",
        hard: true,
        detail: "General: No such user",
        at: new Date("2026-12-01T12:00:00Z"),
      },
    ],
  );
  assert.equal(
    resendEvents({
      type: "email.complained",
      data: { email_id: "re_2", to: ["a@b.co"] },
    })[0]?.kind,
    "complained",
  );
  assert.deepEqual(
    resendEvents({ type: "email.opened", data: { email_id: "x" } }),
    [],
  );
  assert.deepEqual(resendEvents({ type: "email.bounced", data: {} }), []);
});

test("SNS messages are checked against AWS's certificate and our topic", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const topic = "arn:aws:sns:eu-west-1:123456789012:newsletter-events";
  const message: SnsMessage = {
    Type: "Notification",
    MessageId: "m-1",
    TopicArn: topic,
    Message: JSON.stringify({
      eventType: "Complaint",
      mail: { messageId: "ses-1" },
      complaint: {
        timestamp: "2026-12-01T12:00:00Z",
        complainedRecipients: [{ emailAddress: "Reader@example.com" }],
      },
    }),
    Timestamp: "2026-12-01T12:00:00Z",
    SignatureVersion: "2",
    Signature: "",
    SigningCertURL:
      "https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-abc.pem",
  };
  const text = snsStringToSign(message);
  assert.ok(text);
  message.Signature = createSign("RSA-SHA256")
    .update(text)
    .sign(privateKey, "base64");
  let fetched = 0;
  const verify = snsVerifier(topic, async () => {
    fetched += 1;
    return publicKey.export({ type: "spki", format: "pem" }).toString();
  });
  assert.equal(await verify(message), true);
  assert.equal(await verify(message), true);
  assert.equal(fetched, 1, "the certificate is kept");
  assert.equal(await verify({ ...message, Message: "{}" }), false);
  assert.equal(await verify({ ...message, TopicArn: `${topic}-other` }), false);
  assert.equal(
    await verify({
      ...message,
      SigningCertURL: "https://evil.example.com/cert.pem",
    }),
    false,
  );
  assert.equal(isSnsCertUrl("http://sns.us-east-1.amazonaws.com/a.pem"), false);
  assert.equal(
    isSnsCertUrl("https://sns.us-east-1.amazonaws.com.evil.io/a.pem"),
    false,
  );
  assert.deepEqual(sesEvents(message.Message), [
    {
      kind: "complained",
      providerId: "ses-1",
      email: "reader@example.com",
      at: new Date("2026-12-01T12:00:00Z"),
    },
  ]);
  const bounce = sesEvents(
    JSON.stringify({
      notificationType: "Bounce",
      mail: { messageId: "ses-2" },
      bounce: {
        bounceType: "Transient",
        bounceSubType: "MailboxFull",
        bouncedRecipients: [{ emailAddress: "a@example.com" }],
      },
    }),
  );
  assert.equal(bounce[0]?.kind === "bounced" && bounce[0].hard, false);
});

test("events say which stream they were sent on, and a suppressed send is a hard bounce", () => {
  // Resend carries tags as an object; account mail is tagged stream=account.
  assert.deepEqual(
    resendEvents({
      type: "email.suppressed",
      created_at: "2026-12-01T12:00:00Z",
      data: {
        email_id: "re_3",
        to: ["reader@example.com"],
        tags: { stream: "account", delivery: "d1" },
      },
    }),
    [
      {
        kind: "bounced",
        providerId: "re_3",
        email: "reader@example.com",
        hard: true,
        suppressed: true,
        detail: "On Resend's suppression list",
        at: new Date("2026-12-01T12:00:00Z"),
        stream: "account",
      },
    ],
  );
  assert.equal(
    resendEvents({
      type: "email.delivered",
      data: { email_id: "re_4", tags: { stream: "newsletter" } },
    })[0]?.stream,
    "newsletter",
  );
  // An unknown stream, or none, says nothing.
  assert.equal(
    "stream" in
      (resendEvents({
        type: "email.delivered",
        data: { email_id: "re_5", tags: { stream: "other" } },
      })[0] ?? {}),
    false,
  );
  // SES carries them as lists of values by name.
  assert.equal(
    sesEvents(
      JSON.stringify({
        eventType: "Complaint",
        mail: { messageId: "ses-3", tags: { stream: ["account"] } },
        complaint: { complainedRecipients: [{ emailAddress: "a@b.co" }] },
      }),
    )[0]?.stream,
    "account",
  );
});

/** A resolver answering from a table, so no test touches DNS. */
function tableResolver(records: Record<string, string[]>): DnsResolver {
  const read = (type: string) => async (name: string) =>
    records[`${type} ${name}`] ?? [];
  return { txt: read("TXT"), mx: read("MX"), cname: read("CNAME") };
}

test("the domain check names each record and blocks until the required pass", async () => {
  const key = "A".repeat(200);
  const passing = tableResolver({
    "MX send.news.example.com": ["feedback-smtp.us-east-1.amazonses.com"],
    "TXT send.news.example.com": ["v=spf1 include:amazonses.com ~all"],
    "TXT resend._domainkey.news.example.com": [`p=${key}`],
    "TXT _dmarc.example.com": ["v=DMARC1; p=quarantine"],
  });
  const ok = await checkDomain({
    domain: "news.example.com",
    provider: "resend",
    dkimTokens: [],
    siteHost: "example.com",
    resolver: passing,
  });
  assert.equal(ok.passes, true);
  assert.equal(dnsBlock(ok), null);
  // The organisational domain's DMARC counts for a subdomain.
  assert.equal(
    ok.records.find((r) => r.id === "dmarc")?.name,
    "_dmarc.example.com",
  );

  const failing = await checkDomain({
    domain: "news.example.com",
    provider: "resend",
    dkimTokens: [],
    siteHost: "example.com",
    resolver: tableResolver({
      "TXT send.news.example.com": ["v=spf1 include:amazonses.com ~all"],
      "TXT _dmarc.example.com": ["v=DMARC1; p=none"],
    }),
  });
  assert.equal(failing.passes, false);
  const reason = dnsBlock(failing);
  assert.ok(reason?.includes("DKIM"), reason ?? "no reason");
  assert.ok(reason?.includes("resend._domainkey.news.example.com"));

  const ses = await checkDomain({
    domain: "news.example.com",
    provider: "ses",
    dkimTokens: ["t1", "t2", "t3"],
    sesRegion: "eu-west-1",
    siteHost: "example.com",
    resolver: tableResolver({
      "CNAME t1._domainkey.news.example.com": ["t1.dkim.amazonses.com"],
      "CNAME t2._domainkey.news.example.com": ["t2.dkim.amazonses.com"],
    }),
  });
  const dkim = ses.records.find((r) => r.id === "dkim");
  assert.equal(dkim?.status, "fail");
  assert.match(dkim?.note ?? "", /1 of 3/);
  assert.equal(
    ses.records.find((r) => r.id === "returnPath")?.value,
    "10 feedback-smtp.eu-west-1.amazonses.com",
  );
  assert.equal(organisationalDomain("news.example.co.uk"), "example.co.uk");
});

test("the provider comes from the environment; production never logs mail", () => {
  const log = () => {};
  const none = providerFromEnv({ NODE_ENV: "production" }, log);
  assert.equal(none.transport, null);
  assert.ok(none.problem);
  assert.equal(providerFromEnv({ NODE_ENV: "development" }, log).kind, "log");
  const resend = providerFromEnv(
    { NODE_ENV: "production", RESEND_API_KEY: "re_test_key" },
    log,
  );
  assert.equal(resend.kind, "resend");
  assert.equal(resend.problem, null);
  const halfSes = providerFromEnv(
    {
      NODE_ENV: "production",
      NEWSLETTER_PROVIDER: "ses",
      AWS_SES_REGION: "eu-west-1",
    },
    log,
  );
  assert.ok(halfSes.problem?.includes("AWS_SES_ACCESS_KEY_ID"));
});

test("Resend batches carry an idempotency key and map ids back", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const transport = resendTransport("re_test_key", async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(
      JSON.stringify({ data: [{ id: "re_a" }, { id: "re_b" }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  const email = {
    from: '"Fieldnotes" <hello@news.example.com>',
    subject: "Hi",
    html: "<p>Hi</p>",
    text: "Hi",
    headers: {},
  };
  const sent = await transport.send(
    [
      { ...email, to: "a@example.com", deliveryId: "d1" },
      { ...email, to: "b@example.com", deliveryId: "d2" },
    ],
    "batch-1",
  );
  assert.deepEqual(sent, [
    { ok: true, id: "re_a" },
    { ok: true, id: "re_b" },
  ]);
  assert.equal(calls[0]?.url, "https://api.resend.com/emails/batch");
  assert.equal(
    new Headers(calls[0]?.init.headers).get("idempotency-key"),
    "batch-1",
  );

  const fake = fakeTransport({ idempotent: true });
  const first = await fake.send([{ ...email, to: "a@example.com" }], "k");
  const again = await fake.send([{ ...email, to: "a@example.com" }], "k");
  assert.deepEqual(first, again);
  assert.equal(fake.sent().length, 1, "a repeated key sends nothing new");
});

test("the RSS feed carries the free part only", () => {
  const feed = newsletterFeed(
    [
      {
        row: {
          slug: "spring-pricing",
          title: "Spring pricing & notes",
          subtitle: "",
          body: "Everyone reads this.",
          paidBody: "Only subscribers read this.",
          publishedAt: new Date("2026-12-01T09:00:00Z"),
        } as never,
        authors: [{ name: "Morag Kerr" }] as never,
        topics: [{ name: "Pricing" }] as never,
      },
    ],
    { origin: "https://example.com", siteName: "Fieldnotes" },
  );
  assert.ok(feed.includes("Spring pricing &amp; notes"));
  assert.ok(feed.includes("Everyone reads this."));
  assert.ok(!feed.includes("Only subscribers"));
  assert.ok(feed.includes("https://example.com/newsletter/spring-pricing"));
});
