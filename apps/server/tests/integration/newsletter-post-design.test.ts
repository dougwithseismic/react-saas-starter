/*
 * Newsletter posts designed on the canvas (PRD 146, part C), against a
 * real database with a fake transport and DNS table (nothing reaches a
 * provider): a written post takes a design, its Markdown becoming the
 * design's words; a post with a paywall break can't be designed, and a
 * designed one can't take a break; the preview, the test send and the
 * reader's email draw the design; the post's page carries the design, its
 * cards and the brand's social links for the site to draw; written in
 * Markdown again, it's a written post. A written post is as it was.
 */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import {
  type EmailTree,
  emailTreeBuilder,
  emailTreeFromMarkdown,
  emailTreeHasPaywallBreak,
  emailTreeRoot,
  newsletterPageSlugs,
  type SiteNewsletter,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import type { DnsResolver } from "../../src/modules/newsletter/dns.js";
import { createNewsletter } from "../../src/modules/newsletter/index.js";
import { testIp } from "./client-ip.js";

/** A design with a heading, words, a button, a row, a card and social links. */
function design(suffix: string, card: string): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot, { ground: "accent" });
  add("EmailHeading", band, { text: `Spring notes ${suffix}`, level: "h1" });
  add("EmailText", band, {
    text: "Read the **notes** on [the plans](/pricing).",
  });
  add("EmailButton", band, { label: "See the plans", href: "/pricing" });
  const body = add("EmailSection", emailTreeRoot);
  const row = add("EmailColumns", body);
  add("EmailText", add("EmailColumn", row), { text: "Left words" });
  add("EmailText", add("EmailColumn", row), { text: "Right words" });
  add("EmailCard", body, { kind: "post", ref: card });
  add("EmailSocial", body);
  footer({ text: "From the Fieldnotes team." });
  return tree;
}

test("newsletter posts designed on the canvas: saved, refused with a break, sent and shown", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const logger = { info() {}, warn() {} };
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const domain = `post-design-${suffix}.example.com`;
  const dns: Record<string, string[]> = {};
  const resolver: DnsResolver = {
    txt: async (name) => dns[`TXT ${name}`] ?? [],
    mx: async (name) => dns[`MX ${name}`] ?? [],
    cname: async (name) => dns[`CNAME ${name}`] ?? [],
  };
  const clock = new Date();
  const transport = fakeTransport({ idempotent: true });
  const audience = createAudience(db, env, { logger: logger as never });
  const newsletter = createNewsletter(db, env, {
    logger,
    audience,
    audit: createAudit(db),
    provider: { kind: "resend", transport, problem: null, webhook: true },
    resolver,
    now: () => clock,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    audience,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    newsletter,
  );
  const tag = `post-design-${suffix}`;
  const users: string[] = [];
  const subscriberIds: string[] = [];
  const segmentIds: string[] = [];
  const [settingsBefore] = await db
    .select()
    .from(schema.newsletterSettings)
    .where(eq(schema.newsletterSettings.id, "newsletter"));
  const pagesBefore = await db
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(
      inArray(
        schema.pages.slug,
        Object.values(newsletterPageSlugs) as string[],
      ),
    );

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ emailVerified: true, role: "admin" })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    return { cookie, id: result.user.id as string, email };
  }
  const sha256 = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const tokenFor = (purpose: string, id: string) =>
    createHmac("sha256", env.BETTER_AUTH_SECRET)
      .update(`audience:${purpose}:${id}`)
      .digest("base64url");
  const posts = "/api/admin/newsletter/posts";
  async function written(title: string, fields: Record<string, unknown>) {
    const created = await ok(
      await call("POST", posts, admin.cookie, { title }),
      201,
    );
    return ok(
      await call("PUT", `${posts}/${created.id}`, admin.cookie, {
        baseUpdatedAt: created.updatedAt,
        ...fields,
      }),
    );
  }

  const admin = await signup("post-design-admin");
  try {
    // Sending is set up; the post's two system pages are published.
    await ok(
      await call("PUT", "/api/admin/newsletter/settings", admin.cookie, {
        fromName: "Fieldnotes",
        fromLocal: "hello",
        domain,
        replyTo: "",
        postalAddress: "1 Harbour Row, Leith, EH6 6LX",
        testEmails: [],
        warmup: false,
        dkimTokens: [],
      }),
    );
    dns[`MX send.${domain}`] = ["feedback-smtp.us-east-1.amazonses.com"];
    dns[`TXT send.${domain}`] = ["v=spf1 include:amazonses.com ~all"];
    dns[`TXT _dmarc.${domain}`] = ["v=DMARC1; p=quarantine"];
    dns[`TXT resend._domainkey.${domain}`] = [`p=${"Q".repeat(216)}`];
    await ok(
      await call("POST", "/api/admin/newsletter/dns-check", admin.cookie),
    );
    await ok(await call("POST", "/api/admin/newsletter/pages", admin.cookie));

    // One confirmed subscriber, in the segment the post goes to.
    const readerId = crypto.randomUUID();
    const readerEmail = `post-design-reader-${suffix}@example.com`;
    await db.insert(schema.subscribers).values({
      id: readerId,
      email: readerEmail,
      status: "confirmed",
      source: "test",
      consentAt: new Date(),
      confirmTokenHash: sha256(tokenFor("confirm", readerId)),
      unsubscribeTokenHash: sha256(tokenFor("unsubscribe", readerId)),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    subscriberIds.push(readerId);
    await db.insert(schema.automationTags).values({ email: readerEmail, tag });
    const segment = await ok(
      await call("POST", "/api/admin/automations/segments", admin.cookie, {
        name: `Post design ${suffix}`,
        rules: { match: "all", conditions: [{ type: "has_tag", tag }] },
      }),
      201,
    );
    segmentIds.push(segment.id);

    // The post the design's card shows: on the site only, so no email.
    const cardPost = await written(`Renewal notes ${suffix}`, {
      body: "Card words",
      subtitle: `What renewals taught us ${suffix}`,
      delivery: "web",
    });
    await ok(
      await call("POST", `${posts}/${cardPost.id}/publish`, admin.cookie),
    );

    // A written post takes a design: its Markdown becomes the design's
    // words, so search, the feed and its translations read them.
    const post = await written(`Designed post ${suffix}`, {
      body: "Older words that the design replaces.",
      segment: { audience: "all", topics: [], segmentId: segment.id },
    });
    assert.equal(post.design, null);
    const built = design(suffix, cardPost.slug);
    const saved = await ok(
      await call("PUT", `${posts}/${post.id}`, admin.cookie, {
        baseUpdatedAt: post.updatedAt,
        design: built,
      }),
    );
    assert.deepEqual(saved.design, built);
    assert.match(saved.body, new RegExp(`^# Spring notes ${suffix}`));
    assert.match(saved.body, /Read the \*\*notes\*\* on \[the plans\]/);
    assert.match(saved.body, /::button\[See the plans\]\(\/pricing\)/);
    assert.match(saved.body, /:::columns\nLeft words\n\+\+\+\nRight words/);
    assert.ok(saved.body.includes(`::card[]{post="${cardPost.slug}"}`));
    assert.ok(!saved.body.includes("Older words"));
    // Its pre-send check has nothing against it.
    const check = await ok(
      await call("GET", `${posts}/${post.id}/check`, admin.cookie),
    );
    assert.ok(
      !check.issues.some((issue: { level: string }) => issue.level === "error"),
      JSON.stringify(check.issues),
    );

    // A designed post supports an EmailPaywallBreak block (PRD 159, part B):
    // saving splits free vs paid Markdown, seals paid blocks server-side on
    // the public web page, and seals free subscriber emails with BreakPanel.
    const paywalled = await written(`Paywalled post ${suffix}`, {
      body: "Free preview words",
      paidBody: "Members-only secret words",
      access: { rule: { signedIn: true }, paywall: null },
      delivery: "web",
    });
    const paywalledDesign = emailTreeFromMarkdown(
      "Free preview words",
      "Members-only secret words",
    );
    assert.ok(emailTreeHasPaywallBreak(paywalledDesign));
    const designedPaywalled = await ok(
      await call("PUT", `${posts}/${paywalled.id}`, admin.cookie, {
        baseUpdatedAt: paywalled.updatedAt,
        design: paywalledDesign,
      }),
    );
    assert.match(designedPaywalled.body, /Free preview words/);
    assert.ok(!designedPaywalled.body.includes("Members-only secret words"));
    assert.match(designedPaywalled.paidBody, /Members-only secret words/);
    assert.ok(designedPaywalled.access);
    // Publish the designed paid post and check server-side sealing on the web.
    await ok(
      await call("POST", `${posts}/${paywalled.id}/publish`, admin.cookie, {}),
    );
    const publicSealed = await ok(
      await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(`/newsletter/${designedPaywalled.slug}`)}`,
      ),
    );
    const sealedPost = (
      publicSealed.newsletter as SiteNewsletter & { kind: "post" }
    ).post;
    assert.ok(sealedPost.sealed);
    assert.ok(sealedPost.design);
    assert.match(JSON.stringify(sealedPost.design), /Free preview words/);
    assert.ok(
      !JSON.stringify(sealedPost.design).includes("Members-only secret words"),
      "paid blocks must be stripped server-side for sealed readers",
    );
    // Signed-in admin passes `{ signedIn: true }` and receives all blocks.
    const publicOpen = await ok(
      await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(`/newsletter/${designedPaywalled.slug}`)}`,
        admin.cookie,
      ),
    );
    const openPost = (
      publicOpen.newsletter as SiteNewsletter & { kind: "post" }
    ).post;
    assert.equal(openPost.sealed, null);
    assert.match(JSON.stringify(openPost.design), /Members-only secret words/);
    // Email preview seals free copy strictly before the break, and includes
    // paid blocks in the full copy.
    const freeEmail = await ok(
      await call("POST", "/api/admin/newsletter/email-preview", admin.cookie, {
        post: {
          title: designedPaywalled.title,
          subtitle: "",
          cover: null,
          body: designedPaywalled.body,
          paidBody: designedPaywalled.paidBody,
          access: designedPaywalled.access,
          preheader: "",
          authors: [],
          episode: null,
          poll: null,
          design: designedPaywalled.design,
          campaign: false,
          subject: designedPaywalled.title,
        },
        webPath: `/newsletter/${designedPaywalled.slug}`,
        copy: "free",
      }),
    );
    assert.match(freeEmail.html, /Free preview words/);
    assert.ok(!freeEmail.html.includes("Members-only secret words"));
    const fullEmail = await ok(
      await call("POST", "/api/admin/newsletter/email-preview", admin.cookie, {
        post: {
          title: designedPaywalled.title,
          subtitle: "",
          cover: null,
          body: designedPaywalled.body,
          paidBody: designedPaywalled.paidBody,
          access: designedPaywalled.access,
          preheader: "",
          authors: [],
          episode: null,
          poll: null,
          design: designedPaywalled.design,
          campaign: false,
          subject: designedPaywalled.title,
        },
        webPath: `/newsletter/${designedPaywalled.slug}`,
        copy: "full",
      }),
    );
    assert.match(fullEmail.html, /Members-only secret words/);
    // Taking the break off in the same save leaves it free.
    const unlocked = await ok(
      await call("PUT", `${posts}/${paywalled.id}`, admin.cookie, {
        baseUpdatedAt: designedPaywalled.updatedAt,
        design: built,
        access: null,
        paidBody: "",
      }),
    );
    assert.deepEqual(unlocked.design, built);

    // The preview draws the design (no headline: the design is the email),
    // byte for byte what the test send sends.
    const preview = await ok(
      await call("POST", "/api/admin/newsletter/email-preview", admin.cookie, {
        post: {
          title: saved.title,
          subtitle: saved.subtitle,
          cover: null,
          body: saved.body,
          paidBody: "",
          access: null,
          preheader: saved.preheader,
          authors: [],
          episode: null,
          poll: null,
          design: saved.design,
          campaign: false,
          subject: saved.subject,
        },
        webPath: `/newsletter/${saved.slug}`,
        copy: "full",
      }),
    );
    assert.match(preview.html, new RegExp(`Spring notes ${suffix}`));
    assert.match(preview.html, /class="eb-accent\b/);
    assert.match(preview.html, /class="eb-col"/);
    assert.match(preview.html, new RegExp(`Renewal notes ${suffix}`));
    assert.ok(!preview.html.includes(`Designed post ${suffix}</h1>`));
    await ok(await call("POST", `${posts}/${post.id}/test`, admin.cookie));
    const tested = transport
      .sent()
      .find((email) => email.subject === `[Test] Designed post ${suffix}`);
    assert.ok(tested, "the test went");
    assert.equal(preview.html, tested.html);

    // Published, the reader's email is the design, its links tracked.
    await ok(await call("POST", `${posts}/${post.id}/publish`, admin.cookie));
    for (let run = 0; run < 3; run += 1) await newsletter.sending.tick();
    const [email, ...more] = transport
      .sent()
      .filter(
        (each) => each.to === readerEmail && !each.subject.startsWith("[Test"),
      );
    assert.ok(email, "the reader's email went");
    assert.equal(more.length, 0);
    assert.equal(email.subject, `Designed post ${suffix}`);
    assert.match(email.html, new RegExp(`Spring notes ${suffix}`));
    assert.match(email.html, /<strong>notes<\/strong>/);
    assert.match(email.html, /class="eb-col"/);
    assert.match(email.html, new RegExp(`Renewal notes ${suffix}`));
    assert.ok(
      [...email.html.matchAll(/href="([^"]+)"/g)].some((match) =>
        /\/l\//.test(match[1] ?? ""),
      ),
      "a tracked link",
    );
    assert.match(email.text, /See the plans: http/);
    const [send] = await db
      .select({ content: schema.newsletterSends.content })
      .from(schema.newsletterSends)
      .where(eq(schema.newsletterSends.postId, post.id));
    assert.ok(send, "the send was kept");
    assert.deepEqual((send.content as { design?: unknown }).design, built);

    // Its page carries the design, what its card shows and the brand's
    // social links; the body is the design's words, for anything reading it.
    const page = await ok(
      await call("GET", `/api/pages?path=/newsletter/${saved.slug}`),
    );
    const shown = (page.newsletter as SiteNewsletter).kind === "post" && page;
    assert.ok(shown);
    const publicPost = (
      shown.newsletter as Extract<SiteNewsletter, { kind: "post" }>
    ).post;
    assert.deepEqual(publicPost.design, built);
    assert.deepEqual(publicPost.cards?.[`post:${cardPost.slug}`], {
      title: `Renewal notes ${suffix}`,
      detail: `What renewals taught us ${suffix}`,
      image: null,
      path: `/newsletter/${cardPost.slug}`,
      action: "Read the post",
    });
    assert.ok(Array.isArray(publicPost.socials));
    assert.match(publicPost.body, new RegExp(`Spring notes ${suffix}`));
    assert.equal(publicPost.paidBody, null);
    assert.equal(publicPost.sealed, null);

    // Written in Markdown again, it's a written post: the design's words
    // stay as its Markdown, and the page has no design.
    const markdown = await ok(
      await call("PUT", `${posts}/${unlocked.id}`, admin.cookie, {
        baseUpdatedAt: unlocked.updatedAt,
        design: null,
      }),
    );
    assert.equal(markdown.design, null);
    assert.match(markdown.body, new RegExp(`^# Spring notes ${suffix}`));
    const draftPage = await ok(
      await call(
        "GET",
        `/api/pages?path=/newsletter/${markdown.slug}`,
        admin.cookie,
      ),
    );
    assert.equal(draftPage.newsletter.post.design, undefined);
    assert.equal(draftPage.newsletter.post.cards, undefined);
    // And it takes a break again.
    const rebroken = await ok(
      await call("PUT", `${posts}/${unlocked.id}`, admin.cookie, {
        baseUpdatedAt: markdown.updatedAt,
        access: { rule: { signedIn: true }, paywall: null },
        paidBody: "Members-only words",
      }),
    );
    assert.equal(rebroken.paidBody, "Members-only words");

    // A written post is as it was: its email has its headline and words.
    const plain = await written(`Written post ${suffix}`, {
      body: "Plain **words** here.",
    });
    const plainPreview = await ok(
      await call("POST", "/api/admin/newsletter/email-preview", admin.cookie, {
        post: {
          title: plain.title,
          subtitle: "",
          cover: null,
          body: plain.body,
          paidBody: "",
          access: null,
          preheader: "",
          authors: [],
          episode: null,
          poll: null,
          design: null,
          campaign: false,
          subject: "",
        },
        webPath: `/newsletter/${plain.slug}`,
        copy: "full",
      }),
    );
    assert.match(plainPreview.html, new RegExp(`Written post ${suffix}`));
    assert.match(plainPreview.html, /<strong>words<\/strong>/);
    const plainPage = await ok(
      await call(
        "GET",
        `/api/pages?path=/newsletter/${plain.slug}`,
        admin.cookie,
      ),
    );
    assert.equal(plainPage.newsletter.post.design, undefined);
    assert.equal(plainPage.newsletter.post.body, "Plain **words** here.");
  } finally {
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    if (segmentIds.length)
      await db
        .delete(schema.peopleSegments)
        .where(inArray(schema.peopleSegments.id, segmentIds));
    await db
      .delete(schema.automationTags)
      .where(and(eq(schema.automationTags.tag, tag)));
    if (subscriberIds.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.id, subscriberIds));
    if (settingsBefore)
      await db
        .update(schema.newsletterSettings)
        .set(settingsBefore)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    else
      await db
        .delete(schema.newsletterSettings)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    if (!pagesBefore.length)
      await db
        .delete(schema.pages)
        .where(
          inArray(
            schema.pages.slug,
            Object.values(newsletterPageSlugs) as string[],
          ),
        );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
