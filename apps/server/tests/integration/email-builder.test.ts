/*
 * Emails built like pages (PRD 146, part A), against a real database with
 * a fake transport and DNS table (nothing reaches a provider): a template
 * built in Design keeps its design, and a campaign started from it copies
 * it; a campaign's design saves, is checked (a free colour, a post that
 * isn't a campaign, the demo login), holds the send while a button goes
 * nowhere, and is what the preview draws, byte for byte what the test
 * send sends; sent, every recipient gets the design with tracked links,
 * the open pixel and one-click unsubscribe. An automation's designed email
 * previews through its send's own renderer.
 */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import {
  type EmailTree,
  emailTreeBuilder,
  emailTreeRoot,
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

function design(suffix: string, href = "/pricing"): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot, { ground: "accent" });
  add("EmailHeading", band, { text: `Spring is here ${suffix}`, level: "h1" });
  add("EmailText", band, {
    text: "Read the **notes** on [the plans](/pricing).",
  });
  add("EmailButton", band, { label: "See the plans", href });
  const body = add("EmailSection", emailTreeRoot);
  const row = add("EmailColumns", body);
  add("EmailText", add("EmailColumn", row), { text: "Left words" });
  add("EmailText", add("EmailColumn", row), { text: "Right words" });
  footer({ text: "From the Fieldnotes team." });
  return tree;
}

test("emails built in Design: templates, campaigns, previews and sends", {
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
  const domain = `design-${suffix}.example.com`;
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
  const tag = `design-${suffix}`;
  const users: string[] = [];
  const subscriberIds: string[] = [];
  const segmentIds: string[] = [];
  const templateIds: string[] = [];
  const [settingsBefore] = await db
    .select()
    .from(schema.newsletterSettings)
    .where(eq(schema.newsletterSettings.id, "newsletter"));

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
  async function signup(name: string, role: "admin" | "viewer") {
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
      .set({ emailVerified: true, role })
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

  try {
    const admin = await signup("design-admin", "admin");
    const viewer = await signup("design-viewer", "viewer");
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

    // One confirmed subscriber in the segment.
    const readerId = crypto.randomUUID();
    const readerEmail = `design-reader-${suffix}@example.com`;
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
        name: `Design ${suffix}`,
        rules: { match: "all", conditions: [{ type: "has_tag", tag }] },
      }),
      201,
    );
    segmentIds.push(segment.id);

    // A template built in Design keeps its design, and draws it.
    const built = design(suffix);
    const template = await ok(
      await call("POST", "/api/admin/email/library", admin.cookie, {
        name: `Spring ${suffix}`,
        subject: `Spring ${suffix}`,
        preheader: "Twenty percent off",
        body: "",
        design: built,
      }),
      201,
    );
    templateIds.push(template.id);
    assert.deepEqual(template.design, built);
    // Its Markdown is the design's words, so a post written from it reads
    // what the design says.
    assert.match(template.body, new RegExp(`^# Spring is here ${suffix}`));
    assert.match(
      template.body,
      /Read the \*\*notes\*\* on \[the plans\]\(\/pricing\)\./,
    );
    assert.match(template.body, /::button\[See the plans\]\(\/pricing\)/);
    assert.match(
      template.body,
      /:::columns\nLeft words\n\+\+\+\nRight words\n:::/,
    );
    const library = await ok(
      await call("GET", "/api/admin/email/library", admin.cookie),
    );
    const listed = library.saved.find(
      (each: { id: string }) => each.id === template.id,
    );
    assert.deepEqual(listed?.design, built);
    const drawn = await ok(
      await call(
        "GET",
        `/api/admin/email/library/${template.id}/preview`,
        admin.cookie,
      ),
    );
    assert.match(drawn.html, new RegExp(`Spring is here ${suffix}`));
    assert.match(drawn.html, /class="eb-accent\b/);
    // Renamed, it keeps its design.
    const renamed = await ok(
      await call(
        "PUT",
        `/api/admin/email/library/${template.id}`,
        admin.cookie,
        {
          name: `Spring sale ${suffix}`,
          subject: template.subject,
          preheader: template.preheader,
          body: "",
        },
      ),
    );
    assert.deepEqual(renamed.design, built);

    // A campaign started from it copies its design.
    const created = await ok(
      await call("POST", "/api/admin/newsletter/campaigns", admin.cookie, {
        title: `Spring campaign ${suffix}`,
        segmentId: segment.id,
        start: {
          subject: template.subject,
          preheader: template.preheader,
          body: template.body,
          design: template.design,
        },
      }),
      201,
    );
    assert.deepEqual(created.design, built);
    const postPath = `/api/admin/newsletter/posts/${created.id}`;

    // Checked: a free colour, a post that isn't a campaign, the demo login.
    const colour = structuredClone(built);
    const firstSection = colour[emailTreeRoot]?.nodes[0] as string;
    (colour[firstSection] as { props: Record<string, unknown> }).props.ground =
      "#ff0000";
    const free = await call("PUT", postPath, admin.cookie, {
      baseUpdatedAt: created.updatedAt,
      design: colour,
    });
    assert.equal(free.status, 400);
    const aPost = await ok(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `A post ${suffix}`,
        start: { subject: "", preheader: "", body: "Words", design: built },
      }),
      201,
    );
    assert.equal(aPost.design, null);
    // A post (written, not built) started from the designed template gets
    // the design's words as its Markdown, not older ones.
    const fromTemplate = await ok(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `From the template ${suffix}`,
        start: {
          subject: renamed.subject,
          preheader: renamed.preheader,
          body: renamed.body,
          design: renamed.design,
        },
      }),
      201,
    );
    assert.equal(fromTemplate.design, null);
    assert.match(fromTemplate.body, new RegExp(`Spring is here ${suffix}`));
    assert.match(fromTemplate.body, /Right words/);
    const postDesign = await call(
      "PUT",
      `/api/admin/newsletter/posts/${aPost.id}`,
      admin.cookie,
      { baseUpdatedAt: aPost.updatedAt, design: built },
    );
    assert.equal(postDesign.status, 400);
    assert.match(
      (await postDesign.json()).error.message,
      /Only a campaign can be built in Design/,
    );
    const demo = await call("PUT", postPath, viewer.cookie, {
      baseUpdatedAt: created.updatedAt,
      design: built,
    });
    assert.equal(demo.status, 403);

    // A button that goes nowhere: the pre-send check says so, and it
    // doesn't send.
    const broken = design(suffix, "");
    const savedBroken = await ok(
      await call("PUT", postPath, admin.cookie, {
        baseUpdatedAt: created.updatedAt,
        design: broken,
      }),
    );
    assert.deepEqual(savedBroken.design, broken);
    const presend = await ok(
      await call("GET", `${postPath}/check`, admin.cookie),
    );
    assert.ok(
      presend.issues.some(
        (issue: { level: string; message: string }) =>
          issue.level === "error" &&
          issue.message === 'The button "See the plans" has no link.',
      ),
      JSON.stringify(presend.issues),
    );
    const held = await call("POST", `${postPath}/publish`, admin.cookie);
    assert.equal(held.status, 400);
    assert.match((await held.json()).error.message, /has no link/);

    // Fixed, the preview (the demo login may look) is the test send, byte
    // for byte.
    const fixed = await ok(
      await call("PUT", postPath, admin.cookie, {
        baseUpdatedAt: savedBroken.updatedAt,
        design: built,
      }),
    );
    const preview = await ok(
      await call("POST", "/api/admin/newsletter/email-preview", viewer.cookie, {
        post: {
          title: fixed.title,
          subtitle: fixed.subtitle,
          cover: null,
          body: fixed.body,
          paidBody: "",
          access: null,
          preheader: fixed.preheader,
          authors: [],
          episode: null,
          poll: null,
          design: fixed.design,
          campaign: true,
          subject: fixed.subject,
        },
        webPath: null,
        copy: "full",
      }),
    );
    await ok(await call("POST", `${postPath}/test`, admin.cookie));
    const tested = transport
      .sent()
      .find((email) => email.subject === `[Test] Spring ${suffix}`);
    assert.ok(tested, "the test went");
    assert.equal(preview.html, tested.html);
    assert.match(preview.html, new RegExp(`Spring is here ${suffix}`));
    assert.ok(!preview.html.includes(`Spring campaign ${suffix}`));

    // Sent: the reader gets the design, its links tracked, the pixel and
    // one-click unsubscribe.
    await ok(await call("POST", `${postPath}/publish`, admin.cookie));
    for (let run = 0; run < 3; run += 1) await newsletter.sending.tick();
    const [email, ...more] = transport
      .sent()
      .filter(
        (each) => each.to === readerEmail && !each.subject.startsWith("[Test"),
      );
    assert.ok(email);
    assert.equal(more.length, 0);
    assert.equal(email.subject, `Spring ${suffix}`);
    assert.match(email.html, new RegExp(`Spring is here ${suffix}`));
    assert.match(email.html, /class="eb-col"/);
    assert.match(email.html, /<strong>notes<\/strong>/);
    assert.doesNotMatch(email.html, /%%[A-Z_0-9]+%%/);
    const tracked = [...email.html.matchAll(/href="([^"]+)"/g)].map(
      (match) => match[1] ?? "",
    );
    assert.ok(
      tracked.some((href) => /\/l\//.test(href)),
      `a tracked link: ${tracked.join(" ")}`,
    );
    assert.ok(!tracked.includes("http://localhost:4300/pricing"));
    assert.match(email.html, /<img[^>]+(open|\/o\/)[^>]*>/);
    assert.match(email.text, /SPRING IS HERE/);
    assert.match(email.text, /See the plans: http/);
    assert.equal(
      email.headers["List-Unsubscribe-Post"],
      "List-Unsubscribe=One-Click",
    );
    assert.ok(email.headers["List-Unsubscribe"]);
    // The send keeps the design as it went.
    const [send] = await db
      .select({ content: schema.newsletterSends.content })
      .from(schema.newsletterSends)
      .where(eq(schema.newsletterSends.postId, created.id));
    assert.ok(send);
    assert.deepEqual((send.content as { design?: unknown }).design, built);

    // An automation's email: its preview is its test's render, first name
    // filled; the demo login may look.
    const { tree, add } = emailTreeBuilder();
    const welcome = add("EmailSection", emailTreeRoot);
    add("EmailHeading", welcome, { text: "Welcome, {{first_name}}" });
    add("EmailButton", welcome, { label: "Start", href: "/account" });
    const flowPreview = await ok(
      await call(
        "POST",
        "/api/admin/automations/email-preview",
        viewer.cookie,
        {
          step: {
            subject: "Welcome",
            preheader: "",
            body: "",
            design: tree,
          },
        },
      ),
    );
    assert.match(flowPreview.html, /Welcome, design-viewer<\/h2>/);
    assert.match(flowPreview.html, /This is a test of an automation/);
    const badStep = await call(
      "POST",
      "/api/admin/automations/email-preview",
      admin.cookie,
      { step: { subject: "", preheader: "", body: "", design: { x: 1 } } },
    );
    assert.equal(badStep.status, 400);

    // The editor's canvas looks cards up as a send would; the demo login
    // may, to draw them. One that isn't there is left out.
    const looked = await ok(
      await call("POST", "/api/admin/email/cards", viewer.cookie, {
        cards: [{ kind: "post", ref: `not-a-post-${suffix}` }],
      }),
    );
    assert.deepEqual(looked, { cards: {} });
    const badLookup = await call(
      "POST",
      "/api/admin/email/cards",
      admin.cookie,
      {
        cards: [{ kind: "course", ref: "x" }],
      },
    );
    assert.equal(badLookup.status, 400);

    // A design naming a block after a name every object has is refused,
    // not a crash; one saved before that check, due to send, is held
    // saying why, and the scheduler carries on past it.
    const odd = await ok(
      await call("POST", "/api/admin/newsletter/campaigns", admin.cookie, {
        title: `Odd campaign ${suffix}`,
        segmentId: segment.id,
        start: {
          subject: `Odd ${suffix}`,
          preheader: "",
          body: "",
          design: design(suffix),
        },
      }),
      201,
    );
    const oddPath = `/api/admin/newsletter/posts/${odd.id}`;
    const named = structuredClone(odd.design) as EmailTree;
    (
      named[emailTreeRoot] as { linkedNodes: Record<string, string> }
    ).linkedNodes.footer = "constructor";
    const refusedName = await call("PUT", oddPath, admin.cookie, {
      baseUpdatedAt: odd.updatedAt,
      design: named,
    });
    assert.equal(refusedName.status, 400);
    const oddScheduled = await ok(
      await call("POST", `${oddPath}/schedule`, admin.cookie, {
        at: new Date(clock.getTime() + 60 * 60 * 1000).toISOString(),
      }),
    );
    assert.equal(oddScheduled.status, "scheduled");
    const saved = structuredClone(odd.design) as EmailTree;
    const firstId = saved[emailTreeRoot]?.nodes[0] as string;
    saved[firstId]?.nodes.push("constructor");
    await db
      .update(schema.newsletterPosts)
      .set({ design: saved })
      .where(eq(schema.newsletterPosts.id, odd.id));
    const before = clock.getTime();
    clock.setTime(before + 2 * 60 * 60 * 1000);
    try {
      for (let run = 0; run < 3; run += 1) await newsletter.sending.tick();
    } finally {
      clock.setTime(before);
    }
    const oddResults = await ok(
      await call("GET", `${oddPath}/results`, admin.cookie),
    );
    assert.equal(oddResults.send?.status, "paused", JSON.stringify(oddResults));
    assert.match(oddResults.send?.pausedReason ?? "", /design can't be read/);
    const moved = await ok(await call("GET", oddPath, admin.cookie));
    assert.equal(moved.status, "published");
  } finally {
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    if (templateIds.length)
      await db
        .delete(schema.emailSavedTemplates)
        .where(inArray(schema.emailSavedTemplates.id, templateIds));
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
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
