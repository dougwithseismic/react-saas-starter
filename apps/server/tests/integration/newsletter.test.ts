import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  newsletterPageSlugs,
  opensLabel,
  type PostPagePreview,
  paywallBreakLine,
  type SiteNewsletter,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { newsletterTools } from "../../src/modules/agent-tools/newsletter-tools.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import type { DnsResolver } from "../../src/modules/newsletter/dns.js";
import { createNewsletter } from "../../src/modules/newsletter/index.js";
import { testIp } from "./client-ip.js";

// A stand-in for the web app's render bundle: it reads the page as the real
// one does (through the API, with the visitor's cookie when the server
// passes it on) and writes out the post's words, or where the lock sealed.
const renderEntry = `
export async function render({ url, fetch }) {
  const path = new URL(url, "http://site.invalid").pathname;
  const response = await fetch("/api/pages?path=" + encodeURIComponent(path));
  const body = response.ok ? await response.json() : {};
  const post = body.newsletter?.kind === "post" ? body.newsletter.post : null;
  const words = post
    ? [post.body, post.paidBody ?? (post.sealed ? "[sealed]" : "")]
    : [];
  return {
    status: response.status,
    html: "<main>" + words.join(" | ") + "</main>",
    head: { meta: [], links: [] },
    css: "",
    state: null,
    holdMain: false,
    siteMode: "live",
    locks: body.paywalled === true,
  };
}
`;
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

// The newsletter (PRD 100, part A), against a database, with a fake
// transport and DNS table (nothing reaches a provider or a resolver): who
// may open Admin → Newsletter, the send block until SPF, DKIM and DMARC
// pass, a test send before then, each confirmed subscriber in the segment
// emailed once (suppressed and pending ones never), the free copy stopping
// at the paywall break, one-click unsubscribe, bounces and complaints from
// a signed webhook suppressing, the complaint pause, tracked clicks and
// opens, results, the post's page sealed per visitor, the RSS feed and the
// sitemap, and the agent tools (schedule_post only asks).
test("the newsletter: write, publish, send and what visitors see", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const template = createServer((request, response) => {
    if (request.url?.endsWith("index.html")) {
      response.setHeader("content-type", "text/html");
      response.end(
        '<!doctype html><html><head><title>Site</title></head><body><div id="root"></div></body></html>',
      );
    } else {
      response.setHeader("content-type", "application/json");
      response.end("{}");
    }
  });
  await new Promise<void>((resolve) =>
    template.listen(0, "127.0.0.1", resolve),
  );
  const port = (template.address() as AddressInfo).port;
  const bundle = mkdtempSync(join(tmpdir(), "newsletter-render-"));
  const entry = join(bundle, "entry-server.mjs");
  writeFileSync(entry, renderEntry);
  const webhookKey = Buffer.from("newsletter-webhook-test-key-0001");
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_TEMPLATE_URL: `http://127.0.0.1:${port}`,
    WEB_SSR_ENTRY: entry,
    RESEND_WEBHOOK_SECRET: `whsec_${webhookKey.toString("base64")}`,
    // Account mail's domain is checked beside the newsletter's.
    EMAIL_FROM: "Acme <hello@mail.example.com>",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const logger = { info() {}, warn() {} };
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const domain = `news-${suffix}.example.com`;
  const dns: Record<string, string[]> = {};
  const resolver: DnsResolver = {
    txt: async (name) => dns[`TXT ${name}`] ?? [],
    mx: async (name) => dns[`MX ${name}`] ?? [],
    cname: async (name) => dns[`CNAME ${name}`] ?? [],
  };
  let clock = new Date();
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
  const users: string[] = [];
  const subscriberIds: string[] = [];
  const emails: string[] = [];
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
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
  }
  const visit = (path: string, cookie?: string) =>
    call("GET", path, cookie, undefined, {
      "X-Render-Request": "1",
      "user-agent": browser,
    });
  async function signup(
    name: string,
    role?: "admin" | "viewer" | "content-editor",
  ) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ emailVerified: true, ...(role ? { role } : {}) })
      .where(eq(schema.user.id, result.user.id));
    if (role)
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    return {
      cookie,
      id: result.user.id as string,
      email: `${name}-${suffix}@example.com`,
    };
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  const sha256 = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const tokenFor = (purpose: string, id: string) =>
    createHmac("sha256", env.BETTER_AUTH_SECRET)
      .update(`audience:${purpose}:${id}`)
      .digest("base64url");
  async function subscriber(name: string, status: string) {
    const id = crypto.randomUUID();
    const email = `${name}-${suffix}@example.com`;
    await db.insert(schema.subscribers).values({
      id,
      email,
      status,
      source: "test",
      confirmTokenHash: sha256(tokenFor("confirm", id)),
      unsubscribeTokenHash: sha256(tokenFor("unsubscribe", id)),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    subscriberIds.push(id);
    emails.push(email);
    return { id, email };
  }
  /** Each broadcast email the transport took for one of this test's addresses. */
  const broadcastTo = (address: string) =>
    transport
      .sent()
      .filter(
        (email) => email.to === address && !email.subject.startsWith("[Test"),
      );
  function signedWebhook(payload: unknown, at = Date.now()) {
    const body = JSON.stringify(payload);
    const id = `msg_${crypto.randomUUID()}`;
    const timestamp = String(Math.floor(at / 1000));
    const signature = createHmac("sha256", webhookKey)
      .update(`${id}.${timestamp}.${body}`)
      .digest("base64");
    return {
      body,
      headers: {
        "svix-id": id,
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
    };
  }

  try {
    const admin = await signup("nl-admin", "admin");
    const viewer = await signup("nl-viewer", "viewer");
    const member = await signup("nl-member");
    const editor = await signup("nl-editor", "content-editor");

    // Admin → Newsletter is the admins'; viewers read, signed-in members
    // and visitors don't.
    assert.equal(
      (await call("GET", "/api/admin/newsletter/posts")).status,
      401,
    );
    assert.equal(
      (await call("GET", "/api/admin/newsletter/posts", member.cookie)).status,
      403,
    );
    await ok(await call("GET", "/api/admin/newsletter/sending", viewer.cookie));
    assert.equal(
      (
        await call("POST", "/api/admin/newsletter/posts", viewer.cookie, {
          title: "Nope",
        })
      ).status,
      403,
    );

    // The two system pages, published from the template.
    await ok(await call("POST", "/api/admin/newsletter/pages", admin.cookie));
    const livePages = await newsletter.posts.livePages();
    assert.ok(livePages.has(newsletterPageSlugs.post));
    assert.ok(livePages.has(newsletterPageSlugs.archive));
    // They can't be deleted.
    const [postPage] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, newsletterPageSlugs.post));
    assert.ok(postPage);
    assert.equal(
      (await call("DELETE", `/api/admin/pages/${postPage.id}`, admin.cookie))
        .status,
      400,
    );

    // Sending settings: a domain, a postal address, no warm-up cap here.
    await ok(
      await call("PUT", "/api/admin/newsletter/settings", admin.cookie, {
        fromName: "Fieldnotes",
        fromLocal: "hello",
        domain,
        replyTo: "",
        postalAddress: "1 Harbour Row, Leith, EH6 6LX",
        testEmails: [`nl-tester-${suffix}@example.com`],
        warmup: false,
        dkimTokens: [],
      }),
    );

    // Subscribers: four confirmed (one with a member account), one
    // pending, one confirmed but suppressed.
    const memberSub = await subscriber("nl-member", "confirmed");
    const reader = await subscriber("nl-reader", "confirmed");
    const second = await subscriber("nl-second", "confirmed");
    const soft = await subscriber("nl-soft", "confirmed");
    const pending = await subscriber("nl-pending", "pending");
    const blocked = await subscriber("nl-blocked", "confirmed");
    await ok(
      await call("POST", "/api/admin/newsletter/suppressions", admin.cookie, {
        email: blocked.email,
        detail: "Asked by phone",
      }),
    );

    // A post with a paywall break: signed-in members read below it.
    const created = await ok(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `Spring pricing notes ${suffix}`,
      }),
      201,
    );
    const slug = created.slug as string;
    clock = new Date(clock.getTime() + 1000);
    const edited = await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
        {
          baseUpdatedAt: created.updatedAt,
          subtitle: "What we changed, and what we left alone",
          body: "We raised the Team plan by a pound. See [the plans](http://localhost:4300/pricing).",
          paidBody: `Members-only numbers ${suffix}: churn held at 2.1%.`,
          access: { rule: { signedIn: true }, paywall: null },
          // A poll (PRD 120), at the end of what each reader gets.
          poll: {
            question: "Which plan are you on?",
            answers: [{ label: "Free" }, { label: "Team" }, { label: "Pro" }],
            multiple: false,
            closesAt: null,
            results: "voters",
            anonymous: false,
          },
        },
      ),
    );
    assert.equal(edited.poll.answers.length, 3);
    const [freeAnswer, teamAnswer, proAnswer] = edited.poll.answers as {
      id: string;
      label: string;
    }[];
    assert.ok(freeAnswer && teamAnswer && proAnswer);
    // A save from the older copy is refused.
    const stale = await call(
      "PUT",
      `/api/admin/newsletter/posts/${created.id}`,
      admin.cookie,
      { baseUpdatedAt: created.updatedAt, subtitle: "Older" },
    );
    assert.equal(stale.status, 409);
    // A send can't narrow to a segment of people that doesn't exist.
    const nowhere = await call(
      "PUT",
      `/api/admin/newsletter/posts/${created.id}`,
      admin.cookie,
      {
        baseUpdatedAt: edited.updatedAt,
        segment: { audience: "all", topics: [], segmentId: "missing" },
      },
    );
    assert.equal(nowhere.status, 400);
    // Only the fields sent change: the lock and the rest stay.
    clock = new Date(clock.getTime() + 1000);
    const retitled = await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
        { baseUpdatedAt: edited.updatedAt, subject: "Spring pricing" },
      ),
    );
    assert.deepEqual(retitled.access, edited.access);
    assert.deepEqual(retitled.poll, edited.poll);
    assert.equal(retitled.subtitle, edited.subtitle);
    assert.equal(retitled.paidBody, edited.paidBody);

    // A draft isn't on the site.
    assert.equal(
      (await call("GET", `/api/pages?path=/newsletter/${slug}`)).status,
      404,
    );
    assert.equal((await visit(`/newsletter/${slug}`)).status, 404);
    // An admin previews it, kept by no one.
    const preview = await call(
      "GET",
      `/api/pages?path=/newsletter/${slug}`,
      admin.cookie,
    );
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");
    assert.equal(
      ((await preview.json()).newsletter as SiteNewsletter).kind === "post",
      true,
    );

    // The page editor previews the Post page with any post that has a page,
    // drafts too (PRD 156, part B), as a reader without the paid part sees
    // it, whoever asks: its author's bio comes too. Only the admin side
    // can ask, and a viewer doesn't get drafts on the site any more.
    const author = await ok(
      await call("POST", "/api/admin/authors", admin.cookie, {
        name: `Robin ${suffix}`,
        slug: `robin-${suffix.toLowerCase()}`,
        role: "Founder",
        bio: "Writes about **pricing**.",
        bioFormat: "markdown",
      }),
      201,
    );
    clock = new Date(clock.getTime() + 1000);
    await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
        { baseUpdatedAt: retitled.updatedAt, authorIds: [author.id] },
      ),
    );
    assert.equal(
      (await call("GET", `/api/pages?path=/newsletter/${slug}`, viewer.cookie))
        .status,
      404,
    );
    const previewPath = "/api/admin/newsletter/page-preview";
    assert.equal((await call("GET", previewPath)).status, 401);
    assert.equal((await call("GET", previewPath, member.cookie)).status, 403);
    const previewed = await call(
      "GET",
      `${previewPath}?post=${slug}`,
      admin.cookie,
    );
    const previewedText = await previewed.text();
    assert.ok(!previewedText.includes(`Members-only numbers ${suffix}`));
    const previewedPost = JSON.parse(previewedText) as PostPagePreview;
    assert.equal(previewedPost.shown?.post.slug, slug);
    assert.equal(previewedPost.shown?.preview, true);
    assert.equal(previewedPost.shown?.post.paidBody, null);
    assert.ok(previewedPost.shown?.post.sealed);
    assert.deepEqual(previewedPost.shown?.post.authors[0], {
      slug: author.slug,
      name: author.name,
      role: "Founder",
      photoUrl: "",
      bio: "Writes about pricing.",
    });
    assert.equal(
      previewedPost.items.find((item) => item.id === created.id)?.status,
      "draft",
    );
    // The demo viewer designs with the sample: no draft, its name nor its
    // address.
    const masked = await call(
      "GET",
      `${previewPath}?post=${slug}`,
      viewer.cookie,
    );
    const maskedText = await masked.text();
    assert.equal((JSON.parse(maskedText) as PostPagePreview).shown, null);
    assert.ok(!maskedText.includes(`Spring pricing notes ${suffix}`));
    assert.ok(!maskedText.includes(slug));
    // A content editor designs with the published posts only.
    const editorPreview = (await ok(
      await call("GET", `${previewPath}?post=${slug}`, editor.cookie),
    )) as PostPagePreview;
    assert.equal(editorPreview.shown, null);
    assert.ok(editorPreview.items.every((item) => item.status === "published"));

    const pollPath = `/api/newsletter/posts/${created.id}/poll`;
    assert.equal((await call("GET", pollPath)).status, 404);
    assert.equal((await call("GET", pollPath, member.cookie)).status, 404);
    const previewPoll = await ok(await call("GET", pollPath, admin.cookie));
    assert.equal(previewPoll.canVote, false);
    assert.equal(previewPoll.note, "Votes open once the post is published.");
    assert.equal(
      (
        await call("PUT", pollPath, admin.cookie, {
          choices: [freeAnswer.id],
        })
      ).status,
      403,
    );

    // The exact audience: the four confirmed less the suppressed one, and
    // whoever else this database has confirmed.
    const counted = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}/audience`,
        admin.cookie,
      ),
    );
    assert.ok(counted.total >= 3);
    assert.ok(counted.paid >= 1, "the member passes the lock");
    assert.ok(counted.excluded >= 1, "the suppressed address is left out");

    // Sending is blocked until the records pass, and says which.
    const refused = await call(
      "POST",
      `/api/admin/newsletter/posts/${created.id}/publish`,
      admin.cookie,
    );
    assert.equal(refused.status, 400);
    const refusal = await refused.json();
    assert.equal(refusal.error.code, "SENDING_BLOCKED");
    const sending = await ok(
      await call("GET", "/api/admin/newsletter/sending", admin.cookie),
    );
    assert.ok(sending.blocked);
    // A test send goes before then: to the admin and the test list, both
    // copies, nothing tracked.
    const tested = await ok(
      await call(
        "POST",
        `/api/admin/newsletter/posts/${created.id}/test`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      new Set(tested.sentTo),
      new Set([admin.email, `nl-tester-${suffix}@example.com`]),
    );
    const tests = transport.sent().filter((email) => email.to === admin.email);
    assert.equal(tests.length, 2);
    assert.ok(tests.some((email) => email.subject.includes("free copy")));

    // The records: a DKIM failure names the record.
    dns[`MX send.${domain}`] = ["feedback-smtp.us-east-1.amazonses.com"];
    dns[`TXT send.${domain}`] = ["v=spf1 include:amazonses.com ~all"];
    dns[`TXT _dmarc.${domain}`] = ["v=DMARC1; p=quarantine"];
    const halfway = await ok(
      await call("POST", "/api/admin/newsletter/dns-check", admin.cookie),
    );
    assert.equal(halfway.passes, false);
    const stillBlocked = await ok(
      await call("GET", "/api/admin/newsletter/sending", admin.cookie),
    );
    assert.match(stillBlocked.blocked, /DKIM/);
    assert.match(
      stillBlocked.blocked,
      new RegExp(`resend\\._domainkey\\.${domain.replaceAll(".", "\\.")}`),
    );
    // Account mail's domain was checked too; nothing waits on it.
    assert.equal(stillBlocked.account.domain, "mail.example.com");
    assert.equal(stillBlocked.account.dns.domain, "mail.example.com");
    assert.equal(stillBlocked.account.dns.passes, false);
    assert.doesNotMatch(stillBlocked.blocked, /mail\.example\.com/);
    dns["MX send.mail.example.com"] = ["feedback-smtp.us-east-1.amazonses.com"];
    dns["TXT send.mail.example.com"] = ["v=spf1 include:amazonses.com ~all"];
    dns["TXT _dmarc.example.com"] = ["v=DMARC1; p=none"];
    dns["TXT resend._domainkey.mail.example.com"] = [`p=${"Q".repeat(216)}`];
    dns[`TXT resend._domainkey.${domain}`] = [`p=${"Q".repeat(216)}`];
    const passing = await ok(
      await call("POST", "/api/admin/newsletter/dns-check", admin.cookie),
    );
    assert.equal(passing.passes, true);
    const bothChecked = await ok(
      await call("GET", "/api/admin/newsletter/sending", admin.cookie),
    );
    assert.equal(bothChecked.account.dns.passes, true);

    // The pre-send check is clean apart from warnings.
    const checked = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}/check`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      checked.issues.filter(
        (issue: { level: string }) => issue.level === "error",
      ),
      [],
    );

    // Publish: the send is queued, and the queue sends it.
    const published = await ok(
      await call(
        "POST",
        `/api/admin/newsletter/posts/${created.id}/publish`,
        admin.cookie,
      ),
    );
    assert.equal(published.status, "published");
    for (let run = 0; run < 3; run += 1) await newsletter.sending.tick();

    // Each confirmed subscriber in the segment got it once; the pending
    // and the suppressed ones never did.
    assert.equal(broadcastTo(memberSub.email).length, 1);
    assert.equal(broadcastTo(reader.email).length, 1);
    assert.equal(broadcastTo(second.email).length, 1);
    assert.equal(broadcastTo(pending.email).length, 0);
    assert.equal(broadcastTo(blocked.email).length, 0);
    // The member's copy has the paid part; a free reader's stops at the
    // break, without its words.
    const full = broadcastTo(memberSub.email)[0];
    const free = broadcastTo(reader.email)[0];
    assert.ok(full && free);
    assert.ok(full.html.includes(`Members-only numbers ${suffix}`));
    assert.ok(!free.html.includes(`Members-only numbers ${suffix}`));
    assert.ok(!free.text.includes(`Members-only numbers ${suffix}`));
    assert.ok(free.html.includes(paywallBreakLine));
    // A plain-text part, one-click unsubscribe headers, under Gmail's clip.
    assert.ok(free.text.length > 20);
    assert.match(free.headers["List-Unsubscribe"] ?? "", /one-click\?token=/);
    assert.equal(
      free.headers["List-Unsubscribe-Post"],
      "List-Unsubscribe=One-Click",
    );
    assert.ok(new TextEncoder().encode(full.html).length < 102_000);
    assert.equal(full.from, `"Fieldnotes" <hello@${domain}>`);

    // Ticking again sends nobody anything twice.
    const before = transport.sent().length;
    await newsletter.sending.tick();
    assert.equal(transport.sent().length, before);
    const afterSend = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
      ),
    );
    assert.equal(afterSend.send.status, "sent");
    // An emailed post can't be deleted.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/newsletter/posts/${created.id}`,
          admin.cookie,
        )
      ).status,
      400,
    );

    // A tracked click: counted (not a scanner: a minute after sending) and
    // on to the link, tagged to the post.
    clock = new Date(clock.getTime() + 60_000);
    const tracked = /href="(http:\/\/localhost:4300\/l\/[^"]+)"/.exec(
      free.html,
    )?.[1];
    assert.ok(tracked, "links go through /l/");
    const followed = await call(
      "GET",
      new URL(tracked).pathname,
      undefined,
      undefined,
      { "user-agent": "Mozilla/5.0 (Macintosh)" },
    );
    assert.equal(followed.status, 302);
    const location = new URL(followed.headers.get("location") ?? "");
    assert.equal(location.searchParams.get("utm_source"), "newsletter");
    assert.equal(location.searchParams.get("utm_campaign"), slug);
    // A forged token goes nowhere.
    assert.equal(
      (await call("GET", `${new URL(tracked).pathname}x`)).status,
      404,
    );
    // An open from Apple's proxy counts, flagged as a machine's.
    const pixel = /src="(http:\/\/localhost:4300\/l\/o\/[^"]+)"/.exec(
      free.html,
    )?.[1];
    assert.ok(pixel);
    const opened = await call(
      "GET",
      new URL(pixel).pathname,
      undefined,
      undefined,
      {
        [CLIENT_IP_HEADER]: "17.58.1.1",
      },
    );
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get("content-type"), "image/gif");

    // The poll in the email: each answer a link signed for the reader, not
    // tracked as a click; a test send's links count nothing.
    const voteLinks = (html: string) =>
      [
        ...html.matchAll(
          /href="(http:\/\/localhost:4300\/email\/poll\?token=[^"]+)"/g,
        ),
      ].map((match) => new URL(match[1] ?? "").searchParams.get("token") ?? "");
    const readerVotes = voteLinks(free.html);
    assert.equal(readerVotes.length, 3);
    assert.equal(new Set(readerVotes).size, 3);
    assert.ok(tests.every((email) => voteLinks(email.html).length === 0));
    assert.ok(
      tests.every((email) => email.html.includes("/email/poll?test=1")),
    );
    const emailVote = (body: unknown, agent = browser) =>
      call("POST", "/api/newsletter/poll-votes", undefined, body, {
        "user-agent": agent,
      });
    // A scanner following the link counts nothing; a forged one is refused.
    const scanned = await ok(
      await emailVote({ token: readerVotes[1] }, "Mozilla/5.0 Proofpoint"),
    );
    assert.equal(scanned.counted, false);
    assert.deepEqual(scanned.poll.mine, []);
    assert.equal(scanned.poll.voters, null);
    assert.equal(
      (await emailVote({ token: `${readerVotes[1]}x` })).status,
      404,
    );
    // The reader's click counts, opens the results and names the post.
    const voted = await ok(await emailVote({ token: readerVotes[1] }));
    assert.equal(voted.counted, true);
    assert.deepEqual(voted.poll.mine, [teamAnswer.id]);
    assert.equal(voted.poll.voters, 1);
    assert.equal(voted.post.url, `/newsletter/${slug}`);
    // One vote each: another answer's link moves it; the page changes it.
    const moved = await ok(await emailVote({ token: readerVotes[2] }));
    assert.deepEqual(moved.poll.mine, [proAnswer.id]);
    assert.equal(moved.poll.voters, 1);
    const changed = await ok(
      await emailVote({ token: readerVotes[2], choices: [freeAnswer.id] }),
    );
    assert.deepEqual(changed.poll.mine, [freeAnswer.id]);
    assert.equal(
      (
        await emailVote({
          token: readerVotes[2],
          choices: [freeAnswer.id, teamAnswer.id],
        })
      ).status,
      400,
    );
    // The member's email vote and their vote on the page are one.
    const memberVotes = voteLinks(full.html);
    await ok(await emailVote({ token: memberVotes[1] }));
    const memberView = await ok(await call("GET", pollPath, member.cookie));
    assert.deepEqual(memberView.mine, [teamAnswer.id]);
    assert.equal(memberView.voters, 2);
    const memberChanged = await ok(
      await call("PUT", pollPath, member.cookie, { choices: [proAnswer.id] }),
    );
    assert.deepEqual(memberChanged.mine, [proAnswer.id]);
    assert.equal(memberChanged.voters, 2);
    // A visitor sees the poll and no counts; the read-only demo sees the
    // counts and can't vote.
    const visitorPoll = await ok(await call("GET", pollPath));
    assert.equal(visitorPoll.voters, null);
    assert.equal(visitorPoll.canVote, false);
    assert.equal(visitorPoll.note, "Sign in to vote, or vote from the email.");
    const viewerPoll = await ok(await call("GET", pollPath, viewer.cookie));
    assert.equal(viewerPoll.voters, 2);
    assert.equal(viewerPoll.canVote, false);
    assert.equal(
      (
        await call("PUT", pollPath, viewer.cookie, {
          choices: [freeAnswer.id],
        })
      ).status,
      403,
    );
    // Results: counts per answer, where the votes came from, no names.
    const pollResults = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}/results`,
        viewer.cookie,
      ),
    );
    assert.equal(pollResults.poll.voters, 2);
    assert.deepEqual(pollResults.poll.via, { web: 1, email: 1 });
    assert.deepEqual(
      pollResults.poll.answers.map(
        (answer: { votes: number; people: unknown }) => [
          answer.votes,
          answer.people,
        ],
      ),
      [
        [1, null],
        [0, null],
        [1, null],
      ],
    );
    // An edit that takes an answer away takes its votes.
    const latest = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
      ),
    );
    clock = new Date(clock.getTime() + 1000);
    await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
        {
          baseUpdatedAt: latest.updatedAt,
          poll: {
            question: "Which plan are you on?",
            answers: [freeAnswer, teamAnswer],
            multiple: false,
            closesAt: null,
            results: "voters",
            anonymous: false,
          },
        },
      ),
    );
    const trimmed = await ok(await call("GET", pollPath, viewer.cookie));
    assert.equal(trimmed.voters, 1);
    assert.deepEqual(
      trimmed.answers.map((answer: { id: string }) => answer.id),
      [freeAnswer.id, teamAnswer.id],
    );
    // Its link now says so, and counts nothing.
    const stalePro = await ok(await emailVote({ token: memberVotes[2] }));
    assert.equal(stalePro.counted, false);
    assert.match(stalePro.poll.note, /taken out of the poll/);

    // One-click unsubscribe from the header: before the next send.
    const oneClick = new URL(
      (free.headers["List-Unsubscribe"] ?? "").slice(1, -1),
    );
    await ok(
      await call(
        "POST",
        `${oneClick.pathname}${oneClick.search}`,
        undefined,
        "List-Unsubscribe=One-Click",
      ),
    );
    const [gone] = await db
      .select({ status: schema.subscribers.status })
      .from(schema.subscribers)
      .where(eq(schema.subscribers.id, reader.id));
    assert.equal(gone?.status, "unsubscribed");

    // The provider's webhook: forged or stale is refused; a hard bounce
    // and a complaint suppress, and the complaint pauses sending.
    const deliveries = await db
      .select()
      .from(schema.newsletterDeliveries)
      .where(eq(schema.newsletterDeliveries.sendId, afterSend.send.id));
    const providerOf = (address: string) =>
      deliveries.find((row) => row.email === address)?.providerId ?? "";
    const bounce = signedWebhook({
      type: "email.bounced",
      created_at: new Date().toISOString(),
      data: {
        email_id: providerOf(second.email),
        to: [second.email],
        bounce: {
          type: "Permanent",
          subType: "General",
          message: "No mailbox",
        },
      },
    });
    assert.equal(
      (
        await call(
          "POST",
          "/api/newsletter/webhooks/resend",
          undefined,
          bounce.body,
          {
            ...bounce.headers,
            "svix-signature": "v1,AAAA",
          },
        )
      ).status,
      401,
    );
    const stalePayload = signedWebhook(
      { type: "email.delivered", data: { email_id: "x" } },
      Date.now() - 10 * 60 * 1000,
    );
    assert.equal(
      (
        await call(
          "POST",
          "/api/newsletter/webhooks/resend",
          undefined,
          stalePayload.body,
          stalePayload.headers,
        )
      ).status,
      401,
    );
    const bounced = await ok(
      await call(
        "POST",
        "/api/newsletter/webhooks/resend",
        undefined,
        bounce.body,
        bounce.headers,
      ),
    );
    assert.equal(bounced.applied, 1);
    // A message we didn't send changes nothing.
    const stray = signedWebhook({
      type: "email.complained",
      data: { email_id: "not-ours", to: [memberSub.email] },
    });
    assert.equal(
      (
        await ok(
          await call(
            "POST",
            "/api/newsletter/webhooks/resend",
            undefined,
            stray.body,
            stray.headers,
          ),
        )
      ).applied,
      0,
    );
    const complaint = signedWebhook({
      type: "email.complained",
      data: { email_id: providerOf(memberSub.email), to: [memberSub.email] },
    });
    await ok(
      await call(
        "POST",
        "/api/newsletter/webhooks/resend",
        undefined,
        complaint.body,
        complaint.headers,
      ),
    );
    const suppressed = await db
      .select()
      .from(schema.newsletterSuppressions)
      .where(
        inArray(schema.newsletterSuppressions.email, [
          second.email,
          memberSub.email,
        ]),
      );
    assert.deepEqual(
      new Map(suppressed.map((row) => [row.email, row.reason])),
      new Map([
        [second.email, "hard_bounce"],
        [memberSub.email, "complaint"],
      ]),
    );
    const paused = await ok(
      await call("GET", "/api/admin/newsletter/sending", admin.cookie),
    );
    assert.ok(paused.health.paused, "a complaint past 0.3% pauses sending");
    assert.match(paused.health.paused.reason, /0\.3%/);
    await ok(await call("POST", "/api/admin/newsletter/resume", admin.cookie));

    // A soft bounce goes again once it's due, though the send is done.
    const softBounce = signedWebhook({
      type: "email.bounced",
      data: {
        email_id: providerOf(soft.email),
        to: [soft.email],
        bounce: { type: "Transient", subType: "MailboxFull", message: "Full" },
      },
    });
    await ok(
      await call(
        "POST",
        "/api/newsletter/webhooks/resend",
        undefined,
        softBounce.body,
        softBounce.headers,
      ),
    );
    await newsletter.sending.tick();
    assert.equal(broadcastTo(soft.email).length, 1, "not before it's due");
    clock = new Date(clock.getTime() + 5 * 60 * 60 * 1000);
    await newsletter.sending.tick();
    assert.equal(broadcastTo(soft.email).length, 2);
    const [softRow] = await db
      .select()
      .from(schema.newsletterDeliveries)
      .where(
        and(
          eq(schema.newsletterDeliveries.sendId, afterSend.send.id),
          eq(schema.newsletterDeliveries.email, soft.email),
        ),
      );
    assert.equal(softRow?.status, "sent");
    assert.equal(softRow?.attempts, 2);

    // Results: honest opens and clicks.
    const results = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}/results`,
        admin.cookie,
      ),
    );
    assert.equal(results.bounced, 1);
    assert.equal(results.complaints, 1);
    assert.ok(results.unsubscribes >= 1);
    assert.equal(results.opens.total, 1);
    assert.equal(results.opens.machine, 1);
    assert.equal(results.clicks.unique, 1);
    assert.match(opensLabel, /Apple Mail privacy opens/);

    // The post's page: a visitor gets the free part and the paywall, no
    // paid words; a signed-in member gets it all, kept by no one.
    const anonymous = await call("GET", `/api/pages?path=/newsletter/${slug}`);
    assert.equal(anonymous.status, 200);
    assert.match(anonymous.headers.get("vary") ?? "", /Cookie/i);
    const anonymousText = await anonymous.text();
    assert.ok(!anonymousText.includes(`Members-only numbers ${suffix}`));
    const anonymousPage = JSON.parse(anonymousText) as {
      newsletter: SiteNewsletter;
      paywalled?: boolean;
    };
    assert.equal(anonymousPage.paywalled, true);
    assert.ok(
      anonymousPage.newsletter.kind === "post" &&
        anonymousPage.newsletter.post.sealed !== null &&
        anonymousPage.newsletter.post.paidBody === null,
    );
    const signedIn = await call(
      "GET",
      `/api/pages?path=/newsletter/${slug}`,
      member.cookie,
    );
    assert.equal(signedIn.headers.get("cache-control"), "private, no-store");
    const memberPage = (await signedIn.json()) as {
      newsletter: SiteNewsletter;
    };
    assert.ok(
      memberPage.newsletter.kind === "post" &&
        memberPage.newsletter.post.paidBody?.includes(
          `Members-only numbers ${suffix}`,
        ),
    );
    // Rendered HTML too, and no visitor gets a member's kept copy.
    const anonymousHtml = await visit(`/newsletter/${slug}`);
    assert.equal(anonymousHtml.status, 200);
    const firstHtml = await anonymousHtml.text();
    assert.match(firstHtml, /\[sealed\]/);
    assert.ok(!firstHtml.includes(`Members-only numbers ${suffix}`));
    const memberHtml = await visit(`/newsletter/${slug}`, member.cookie);
    assert.equal(memberHtml.headers.get("cache-control"), "private, no-store");
    assert.ok(
      (await memberHtml.text()).includes(`Members-only numbers ${suffix}`),
    );
    const againHtml = await (await visit(`/newsletter/${slug}`)).text();
    assert.ok(!againHtml.includes(`Members-only numbers ${suffix}`));
    // The archive lists it, as does its Load more.
    const archive = await ok(await call("GET", "/api/pages?path=/newsletter"));
    assert.ok(
      archive.newsletter.kind === "archive" &&
        archive.newsletter.archive.posts.some(
          (card: { slug: string }) => card.slug === slug,
        ),
    );
    const more = await ok(
      await call("GET", `/api/newsletter/archive?q=${suffix}`),
    );
    assert.deepEqual(
      more.posts.map((card: { slug: string }) => card.slug),
      [slug],
    );

    // RSS and the sitemap carry it, never its paid part.
    const feed = await call("GET", "/newsletter/rss.xml");
    assert.equal(feed.status, 200);
    const feedText = await feed.text();
    assert.ok(feedText.includes(`/newsletter/${slug}`));
    assert.ok(!feedText.includes(`Members-only numbers ${suffix}`));
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    assert.ok(sitemap.includes(`/newsletter/${slug}`));

    // Preferences from the email's link: topics, no sign-in.
    const preferences = await ok(
      await call(
        "GET",
        `/api/newsletter/preferences?token=${tokenFor("unsubscribe", second.id)}`,
      ),
    );
    assert.equal(preferences.email, second.email);
    assert.equal(
      (
        await call(
          "GET",
          "/api/newsletter/preferences?token=not-a-real-token-at-all",
        )
      ).status,
      404,
    );

    // The agent tools: draft and edit, never send; schedule_post only asks.
    const tools = new Map(
      newsletterTools({ newsletter, checkLinks: async () => undefined }).map(
        (tool) => [tool.name, tool],
      ),
    );
    const session = {
      user: { id: admin.id, email: admin.email, role: "admin" },
    } as never;
    const context = { session, headers: new Headers(), auditAlso() {} };
    const drafted = (await tools.get("draft_post")?.handler(
      {
        title: `Agent issue ${suffix}`,
        body: "A short note.",
        sources: [],
        // An agent adds a poll to its draft (PRD 120).
        poll: {
          question: "What should the next issue cover?",
          answers: [{ label: "Pricing" }, { label: "Hiring" }],
          multiple: false,
          closesAt: null,
          results: "admins",
          anonymous: false,
        },
      },
      context,
    )) as {
      post: {
        id: string;
        updatedAt: string;
        poll: {
          answers: unknown[];
          multiple: boolean;
          results: string;
        } | null;
      };
      editor: string;
    };
    assert.equal(drafted.post.poll?.answers.length, 2);
    assert.equal(drafted.post.poll?.multiple, false);
    assert.equal(drafted.post.poll?.results, "admins");
    // The agent's link opens the post's editor.
    assert.equal(drafted.editor, `/admin/newsletter/${drafted.post.id}`);
    const updated = (await tools.get("update_post")?.handler(
      {
        postId: drafted.post.id,
        updatedAt: drafted.post.updatedAt,
        subtitle: "Edited by an agent",
        sources: [],
      },
      context,
    )) as { post: { status: string } };
    assert.equal(updated.post.status, "draft");
    const asked = (await tools.get("schedule_post")?.handler(
      {
        postId: drafted.post.id,
        at: new Date(clock.getTime() + 60 * 60 * 1000).toISOString(),
      },
      context,
    )) as { post: { status: string }; scheduleRequest: { at: string } | null };
    assert.equal(
      asked.post.status,
      "draft",
      "an agent's request schedules nothing",
    );
    assert.ok(asked.scheduleRequest);
    clock = new Date(clock.getTime() + 2 * 60 * 60 * 1000);
    await newsletter.sending.tick();
    const still = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${drafted.post.id}`,
        admin.cookie,
      ),
    );
    assert.equal(still.status, "draft");
    assert.equal(still.agentDrafted, true);
    // Confirming a time that has passed asks for a new one; it never sends now.
    const late = await call(
      "POST",
      `/api/admin/newsletter/posts/${drafted.post.id}/schedule`,
      admin.cookie,
      { at: asked.scheduleRequest.at },
    );
    assert.equal(late.status, 400);
    assert.match(
      ((await late.json()) as { error: { message: string } }).error.message,
      /at least a minute from now/,
    );
    // A published post is a person's to change.
    await assert.rejects(
      tools.get("update_post")?.handler(
        {
          postId: created.id,
          updatedAt: afterSend.updatedAt,
          subtitle: "Agent edit",
          sources: [],
        },
        context,
      ) ?? Promise.resolve(),
    );
    const health = (await tools
      .get("newsletter_health")
      ?.handler({}, context)) as {
      blocked: string | null;
    };
    assert.equal(health.blocked, null);
    assert.ok(edited.updatedAt);

    // Every change is in the audit log.
    const logged = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(like(schema.auditLog.action, "newsletter.%"));
    const actions = new Set(logged.map((row) => row.action));
    for (const action of [
      "newsletter.post_created",
      "newsletter.post_published",
      "newsletter.send_started",
      "newsletter.test_sent",
      "newsletter.settings_updated",
      "newsletter.suppression_added",
      "newsletter.send_paused",
    ])
      assert.ok(actions.has(action), `${action} recorded`);
  } finally {
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    await db
      .delete(schema.authors)
      .where(like(schema.authors.name, `%${suffix}%`));
    if (emails.length) {
      await db
        .delete(schema.newsletterSuppressions)
        .where(inArray(schema.newsletterSuppressions.email, emails));
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.id, subscriberIds));
    }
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
    template.close();
    rmSync(bundle, { recursive: true, force: true });
  }
});
