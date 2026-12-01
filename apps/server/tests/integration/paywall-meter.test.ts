import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { lockedPageNode } from "@repo/contracts";
import {
  and,
  createDatabase,
  desc,
  eq,
  gte,
  inArray,
  like,
  schema,
} from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { testIp } from "./client-ip.js";

/*
 * Free reads, "Free with your email", early access and locks on answers
 * (PRD 94, part B), against a database: a metered page counting down and
 * sealing, in the page API and its HTML; a page read again in the month
 * for nothing; bots, crawlers and admins never metered; the count kept by
 * the account when one cookie goes, and a browser's reads moving to the
 * account it signs in to; an address given on a paywall joining the
 * audience through its double opt-in and opening the page for the
 * session, then for good once confirmed; early access lifting on the
 * server's clock with the caching on both sides; an answer's lock, its
 * search and llms files; Admin → Paywalls, the agent tools and the audit.
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const googlebot =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

// A stand-in for the web app's render bundle: it reads the page (or the
// answer) through the API as the real one does, with the visitor's cookie
// and browser when the server passes them on, and writes out every text it
// got, where a lock sealed, and the free reads it was told about.
const renderEntry = `
export async function render({ url, fetch }) {
  const path = new URL(url, "http://site.invalid").pathname;
  const head = { meta: [], links: [] };
  const answer = /^\\/answers\\/([a-z0-9-]+)$/.exec(path);
  if (answer) {
    const response = await fetch("/api/answers/" + answer[1]);
    const body = await response.json();
    const out = [body.answer?.question ?? "", body.answer?.body || "[sealed]"];
    if (body.meter) out.push("[read " + body.meter.used + "/" + body.meter.limit + "]");
    return {
      status: response.status,
      html: "<main>" + out.join(" | ") + "</main>",
      head, css: "", state: null, holdMain: false, siteMode: "live",
      locks: body.paywalled === true,
    };
  }
  const response = await fetch("/api/pages?path=" + encodeURIComponent(path));
  const body = await response.json();
  const out = [];
  for (const node of Object.values(body.page?.content ?? {})) {
    if (typeof node.props?.text === "string") out.push(node.props.text);
    if (node.props?.sealed) out.push("[sealed]");
  }
  if (body.meter) out.push("[read " + body.meter.used + "/" + body.meter.limit + "]");
  return {
    status: response.status,
    html: "<main>" + out.join(" | ") + "</main>",
    head, css: "", state: null, holdMain: false, siteMode: "live",
    locks: body.paywalled === true,
  };
}
`;

type Tree = Record<
  string,
  { props: Record<string, unknown>; nodes: string[]; parent?: string }
>;
type Sent = {
  transactionalId: string;
  email: string;
  dataVariables: Record<string, string>;
};

test("free reads count down and seal, Free with your email opens a page, and early access lifts on time", {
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
  const bundle = mkdtempSync(join(tmpdir(), "paywall-meter-render-"));
  const entry = join(bundle, "entry-server.mjs");
  writeFileSync(entry, renderEntry);
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_TEMPLATE_URL: `http://127.0.0.1:${port}`,
    WEB_SSR_ENTRY: entry,
    LOOPS_API_KEY: "loops-test-key",
    LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID: "tpl-confirm",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  // Nothing leaves the process: Loops is a fake that records each email.
  const sent: Sent[] = [];
  const loops = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).endsWith("/transactional"))
      sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }) as typeof fetch;
  const auth = createAuth(db, env);
  const audience = createAudience(db, env, {
    logger: { warn() {}, info() {} } as never,
    sendEmail: createEmailSender(env, loops),
    transport: loops,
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
  );
  const users: string[] = [];
  const eventIds: string[] = [];
  const pageIds: string[] = [];
  const answerIds: string[] = [];
  let settingsBefore: (typeof schema.siteSettings.$inferSelect)[] | null = null;
  const address = (name: string) => `${name}-${suffix}@example.com`;
  const started = new Date();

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
        "user-agent": browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  /** The value of a cookie the answer set, as a request sends it. */
  const setCookie = (response: Response, name: string) =>
    response.headers
      .getSetCookie()
      .find((line) => line.startsWith(`${name}=`))
      ?.split(";")[0];
  const both = (...cookies: (string | undefined)[]) =>
    cookies.filter(Boolean).join("; ");
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: address(name),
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
    return { cookie, id: result.user.id as string };
  }
  const text = (id: string, value: string, parent = "ROOT") => ({
    [id]: {
      type: { resolvedName: "Text" },
      props: { text: value },
      nodes: [],
      parent,
    },
  });
  const root = (nodes: string[]) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes,
    },
  });
  async function makePage(
    slug: string,
    content: unknown,
    access: unknown = null,
  ) {
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: slug,
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content,
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    if (access)
      await ok(
        await call("PUT", `/api/admin/pages/${page.id}/access`, admin.cookie, {
          access,
        }),
      );
    return page as { id: string; slug: string };
  }
  /** A two-section page whose second holds `secret`. */
  const twoSections = (intro: string, secret: string) => ({
    ...root(["intro", "body"]),
    ...text("intro", intro),
    ...text("body", secret),
  });
  async function shown(path: string, cookie?: string, userAgent = browser) {
    const response = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(path)}`,
      cookie,
      undefined,
      { "user-agent": userAgent },
    );
    const body = await ok(response);
    return {
      body,
      tree: body.page.content as Tree,
      meter: body.meter as
        | { limit: number; used: number; left: number; opened: boolean }
        | undefined,
      reader: setCookie(response, "site_reader"),
      cache: response.headers.get("cache-control"),
      vary: response.headers.get("vary") ?? "",
      json: JSON.stringify(body),
    };
  }
  /** A request from the web service's Caddy, for a page's HTML. */
  async function visit(path: string, cookie?: string, userAgent = browser) {
    const response = await call("GET", path, cookie, undefined, {
      "X-Render-Request": "1",
      "user-agent": userAgent,
    });
    assert.equal(response.status, 200, path);
    return {
      html: await response.text(),
      reader: setCookie(response, "site_reader"),
      cache: response.headers.get("cache-control"),
    };
  }
  async function answerShown(
    slug: string,
    cookie?: string,
    userAgent = browser,
  ) {
    const response = await call(
      "GET",
      `/api/answers/${slug}`,
      cookie,
      undefined,
      {
        "user-agent": userAgent,
      },
    );
    const body = await ok(response);
    return {
      body,
      reader: setCookie(response, "site_reader"),
      cache: response.headers.get("cache-control"),
      vary: response.headers.get("vary") ?? "",
      json: JSON.stringify(body),
    };
  }
  async function lastAudit(action: string) {
    const [row] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.actorId, admin.id),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    return row;
  }
  const setMeter = (reads: number, cookie = admin.cookie) =>
    call("PUT", "/api/admin/paywalls/meter", cookie, { reads });
  const readsOf = async (subject: string) =>
    (
      await db
        .select()
        .from(schema.paywallReads)
        .where(eq(schema.paywallReads.subject, subject))
    ).map((row) => row.target);
  const readerId = (cookie: string | undefined) =>
    cookie?.split("=")[1]?.split(".")[0] ?? "";
  const human = { elapsedMs: 4000, consent: "Email me new guides." };
  const confirmLink = (email: string) => {
    const url = sent.filter((m) => m.email === email).at(-1)?.dataVariables.url;
    assert.ok(url, `a confirmation to ${email}`);
    return new URL(url).searchParams.get("token") ?? "";
  };

  let admin: { cookie: string; id: string } = { cookie: "", id: "" };
  try {
    settingsBefore = await db.select().from(schema.siteSettings);
    admin = await signup("meter-admin");
    const member = await signup("meter-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // The meter: two free reads a month. Only an admin sets it, audited.
    assert.equal((await setMeter(2, member.cookie)).status, 403);
    assert.equal((await setMeter(2, "")).status, 401);
    assert.equal((await setMeter(31)).status, 400);
    assert.deepEqual(await ok(await setMeter(2)), { reads: 2 });
    const meterAudit = await lastAudit("paywall.meter_changed");
    assert.ok(meterAudit);
    assert.equal(meterAudit.targetId, null);
    assert.deepEqual(
      (meterAudit.details as { after?: unknown } | null)?.after,
      { reads: 2 },
    );

    const metered = {
      rule: { paid: true },
      paywall: null,
      visible: 1,
      meter: true,
    };
    const one = await makePage(
      `meter-one-${suffix}`,
      twoSections("One intro", `Secret one ${suffix}`),
      metered,
    );
    const two = await makePage(
      `meter-two-${suffix}`,
      twoSections("Two intro", `Secret two ${suffix}`),
      metered,
    );
    const three = await makePage(
      `meter-three-${suffix}`,
      twoSections("Three intro", `Secret three ${suffix}`),
      metered,
    );
    const unmetered = await makePage(
      `meter-none-${suffix}`,
      twoSections("None intro", `Secret none ${suffix}`),
      { rule: { paid: true }, paywall: null, visible: 1 },
    );

    // A browser's first read: the page opens, with the note where its
    // paywall would be, and the browser gets its reader. Theirs alone.
    const first = await shown(`/${one.slug}`);
    assert.deepEqual(first.meter && { ...first.meter, resets: undefined }, {
      limit: 2,
      used: 1,
      left: 1,
      opened: true,
      resets: undefined,
    });
    assert.match(first.json, new RegExp(`Secret one ${suffix}`));
    assert.deepEqual(first.tree.ROOT?.nodes, ["intro", lockedPageNode, "body"]);
    assert.equal(first.tree[lockedPageNode]?.props.metered, true);
    assert.equal(first.tree[lockedPageNode]?.props.sealed, undefined);
    assert.equal(first.cache, "private, no-store");
    assert.match(first.vary, /Cookie/);
    assert.ok(first.reader);
    const anon = first.reader;
    assert.deepEqual(await readsOf(`r:${readerId(anon)}`), [one.id]);

    // The same page again this month is free.
    const again = await shown(`/${one.slug}`, anon);
    assert.equal(again.meter?.used, 1);
    assert.equal(again.meter?.opened, true);
    assert.equal(again.reader, undefined);
    // The second page uses the last one.
    const second = await shown(`/${two.slug}`, anon);
    assert.equal(second.meter?.used, 2);
    assert.equal(second.meter?.left, 0);
    assert.equal(second.meter?.opened, true);
    // The third is sealed, in the API and the HTML: nothing of it is sent.
    const sealedThird = await shown(`/${three.slug}`, anon);
    assert.equal(sealedThird.meter?.opened, false);
    assert.equal(sealedThird.meter?.left, 0);
    assert.doesNotMatch(sealedThird.json, /Secret three/);
    assert.equal(sealedThird.tree[lockedPageNode]?.props.sealed, true);
    assert.equal(sealedThird.tree[lockedPageNode]?.props.meter, true);
    assert.equal(sealedThird.cache, "private, no-store");
    const thirdHtml = await visit(`/${three.slug}`, anon);
    assert.doesNotMatch(thirdHtml.html, /Secret three/);
    assert.match(thirdHtml.html, /\[sealed\] \| \[read 2\/2\]/);
    assert.equal(thirdHtml.cache, "private, no-store");
    // What they read this month stays open.
    assert.match(
      (await visit(`/${one.slug}`, anon)).html,
      new RegExp(`Secret one ${suffix}`),
    );
    assert.deepEqual(
      (await readsOf(`r:${readerId(anon)}`)).sort(),
      [one.id, two.id].sort(),
    );

    // A new browser's first visit to the HTML is drawn for it: a read
    // used, its reader set on the answer.
    const fresh = await visit(`/${three.slug}`);
    assert.match(fresh.html, new RegExp(`Secret three ${suffix}`));
    assert.match(fresh.html, /\[read 1\/2\]/);
    assert.ok(fresh.reader);
    assert.equal(fresh.cache, "private, no-store");
    assert.deepEqual(await readsOf(`r:${readerId(fresh.reader)}`), [three.id]);

    // Bots and crawlers, and a request with no browser, use nobody's reads
    // and get no reader: the sealed page everyone shares.
    const readersBefore = (await db.select().from(schema.paywallReaders))
      .length;
    for (const agent of [googlebot, ""]) {
      const bot = await shown(`/${three.slug}`, undefined, agent);
      assert.equal(bot.meter, undefined, agent);
      assert.equal(bot.reader, undefined, agent);
      assert.doesNotMatch(bot.json, /Secret three/, agent);
      assert.equal(bot.cache, "public, max-age=0, must-revalidate", agent);
      const crawled = await visit(`/${three.slug}`, undefined, agent);
      assert.doesNotMatch(crawled.html, /Secret three/, agent);
      assert.equal(crawled.reader, undefined, agent);
      assert.equal(crawled.cache, "public, max-age=0, must-revalidate", agent);
    }
    assert.equal(
      (await db.select().from(schema.paywallReaders)).length,
      readersBefore,
    );
    // A link's preload (hovering it) asks without the meter: sealed, with
    // no read used and no reader set. The visit itself asks.
    for (const cookie of [undefined, fresh.reader]) {
      const hovered = await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(`/${two.slug}`)}&preload=1`,
        cookie,
      );
      const body = await ok(hovered);
      assert.equal(body.meter, undefined);
      assert.doesNotMatch(JSON.stringify(body), /Secret two/);
      assert.equal(setCookie(hovered, "site_reader"), undefined);
    }
    assert.deepEqual(await readsOf(`r:${readerId(fresh.reader)}`), [three.id]);
    assert.equal(
      (await db.select().from(schema.paywallReaders)).length,
      readersBefore,
    );
    // A lock without free reads never uses one.
    const plain = await shown(`/${unmetered.slug}`);
    assert.equal(plain.meter, undefined);
    assert.equal(plain.reader, undefined);
    assert.doesNotMatch(plain.json, /Secret none/);
    // Admins are never metered: they read everything anyway.
    const staff = await shown(`/${three.slug}`, admin.cookie);
    assert.equal(staff.meter, undefined);
    assert.match(staff.json, /Secret three/);

    // Signed in, the count is the account's. Clearing the reader cookie, or
    // signing out and keeping it, never starts the month again.
    const reader = await signup("meter-reader");
    const signedFirst = await shown(`/${one.slug}`, reader.cookie);
    assert.equal(signedFirst.meter?.used, 1);
    assert.ok(signedFirst.reader);
    const linked = signedFirst.reader;
    assert.equal(
      (await shown(`/${two.slug}`, both(reader.cookie, linked))).meter?.used,
      2,
    );
    for (const cookie of [both(reader.cookie, linked), reader.cookie, linked]) {
      const out = await shown(`/${three.slug}`, cookie);
      assert.equal(out.meter?.opened, false, cookie);
      assert.equal(out.meter?.used, 2, cookie);
      assert.doesNotMatch(out.json, /Secret three/, cookie);
    }
    assert.deepEqual(
      (await readsOf(`u:${reader.id}`)).sort(),
      [one.id, two.id].sort(),
    );

    // A browser's reads move to the account it signs in to.
    const browsing = (await shown(`/${one.slug}`)).reader;
    assert.ok(browsing);
    const joiner = await signup("meter-joiner");
    const joined = await shown(`/${two.slug}`, both(joiner.cookie, browsing));
    assert.equal(joined.meter?.used, 2);
    assert.deepEqual(await readsOf(`r:${readerId(browsing)}`), []);
    assert.deepEqual(
      (await readsOf(`u:${joiner.id}`)).sort(),
      [one.id, two.id].sort(),
    );
    const [linkedRow] = await db
      .select()
      .from(schema.paywallReaders)
      .where(eq(schema.paywallReaders.id, readerId(browsing)));
    assert.equal(linkedRow?.userId, joiner.id);
    // Signed out again on that browser, it's still the account's count.
    assert.equal(
      (await shown(`/${three.slug}`, browsing)).meter?.opened,
      false,
    );

    // Free reads off: every metered lock seals, and no reader is made.
    await ok(await setMeter(0));
    const off = await shown(`/${three.slug}`);
    assert.equal(off.meter, undefined);
    assert.equal(off.reader, undefined);
    assert.doesNotMatch(off.json, /Secret three/);
    assert.equal(off.cache, "public, max-age=0, must-revalidate");
    await ok(await setMeter(2));

    // Free with your email: the address joins the audience through its
    // double opt-in, and the page opens for this browser session.
    const emailed = await makePage(
      `meter-email-${suffix}`,
      twoSections("Email intro", `Secret email ${suffix}`),
      { rule: { email: true }, paywall: null, visible: 1 },
    );
    const emailPath = `/${emailed.slug}`;
    const closed = await shown(emailPath);
    assert.doesNotMatch(closed.json, /Secret email/);
    assert.equal(closed.cache, "public, max-age=0, must-revalidate");
    const give = (body: unknown, cookie?: string) =>
      call("POST", "/api/site/paywall-email", cookie, body);
    assert.equal(
      (await give({ ...human, email: "nope", path: emailPath })).status,
      400,
    );
    assert.equal(
      (
        await give({
          ...human,
          consent: "",
          email: address("x"),
          path: emailPath,
        })
      ).status,
      400,
    );
    assert.equal(
      (await give({ ...human, email: address("x"), path: "//evil.example" }))
        .status,
      400,
    );
    // A bot (the honeypot, or a form sent too fast) is answered as a person
    // and opens nothing; no address joins.
    for (const bot of [
      { ...human, nickname: "spam" },
      { ...human, elapsedMs: 200 },
    ]) {
      const response = await give({
        ...bot,
        email: address("bot"),
        path: emailPath,
      });
      assert.deepEqual(await ok(response), { state: "open", confirmed: false });
      assert.equal(setCookie(response, "site_reader_email"), undefined);
    }
    assert.equal(
      (
        await db
          .select()
          .from(schema.subscribers)
          .where(eq(schema.subscribers.email, address("bot")))
      ).length,
      0,
    );
    const visitorEmail = address("Visitor").toLowerCase();
    const given = await give({
      ...human,
      email: ` ${address("Visitor")} `,
      path: `${emailPath}?utm_source=x`,
    });
    assert.deepEqual(await ok(given), { state: "open", confirmed: false });
    assert.equal(given.headers.get("cache-control"), "private, no-store");
    const session = setCookie(given, "site_reader_email");
    const giver = setCookie(given, "site_reader");
    assert.ok(session && giver);
    // A session cookie: no Max-Age or Expires.
    assert.doesNotMatch(
      given.headers
        .getSetCookie()
        .find((line) => line.startsWith("site_reader_email=")) ?? "",
      /Max-Age|Expires/i,
    );
    const [subscriber] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, visitorEmail));
    assert.equal(subscriber?.status, "pending");
    assert.equal(subscriber?.source, "paywall");
    assert.equal(subscriber?.consentText, human.consent);
    assert.equal(subscriber?.firstPage, emailPath);
    assert.equal(
      sent.filter((m) => m.email === visitorEmail).length,
      1,
      "one confirmation",
    );
    const opened = await shown(emailPath, both(session, giver));
    assert.match(opened.json, new RegExp(`Secret email ${suffix}`));
    assert.equal(opened.cache, "private, no-store");
    assert.match(
      (await visit(emailPath, both(session, giver))).html,
      new RegExp(`Secret email ${suffix}`),
    );
    // A preview link shows the locked state, whoever holds it.
    const previewLink = await ok(
      await call(
        "POST",
        `/api/admin/pages/${emailed.id}/preview-links`,
        admin.cookie,
        {},
      ),
      201,
    );
    assert.doesNotMatch(
      JSON.stringify(
        await ok(
          await call(
            "GET",
            `/api/preview/${previewLink.token}`,
            both(session, giver),
          ),
        ),
      ),
      /Secret email/,
    );
    // Without the session's cookie it waits for the confirmation.
    assert.doesNotMatch((await shown(emailPath, giver)).json, /Secret email/);
    assert.doesNotMatch((await visit(emailPath, giver)).html, /Secret email/);
    // Confirmed: this browser reads it for good; nobody else does.
    await ok(
      await call("POST", "/api/audience/confirm", undefined, {
        token: confirmLink(visitorEmail),
      }),
    );
    assert.match(
      (await shown(emailPath, giver)).json,
      new RegExp(`Secret email ${suffix}`),
    );
    assert.doesNotMatch((await shown(emailPath)).json, /Secret email/);
    // An account with that address that hasn't verified it opens nothing:
    // anyone can sign up with someone else's address.
    const claimer = await (async () => {
      const response = await auth.api.signUpEmail({
        body: {
          email: visitorEmail,
          name: "Claimer",
          password: "correct-horse-battery-staple",
        },
        asResponse: true,
      });
      const result = await response.json();
      users.push(result.user.id);
      return {
        id: result.user.id as string,
        cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "",
      };
    })();
    assert.doesNotMatch(
      (await shown(emailPath, claimer.cookie)).json,
      /Secret email/,
    );
    // Signed in, it's the account's address, and nothing is sent until
    // that's verified.
    const subscriberCount = async (email: string) =>
      (
        await db
          .select()
          .from(schema.subscribers)
          .where(eq(schema.subscribers.email, email))
      ).length;
    const account = await signup("meter-account");
    const accountEmail = address("meter-account").toLowerCase();
    const unverified = await give(
      { ...human, path: emailPath },
      account.cookie,
    );
    assert.deepEqual(await ok(unverified), {
      state: "verify",
      confirmed: false,
    });
    assert.equal(setCookie(unverified, "site_reader_email"), undefined);
    assert.equal(await subscriberCount(accountEmail), 0);
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, account.id));
    // From a browser that used a free read signed out: its reads move to
    // the account, as signing in moves them.
    const verified = await give(
      { ...human, email: address("someone-else"), path: emailPath },
      both(account.cookie, fresh.reader),
    );
    assert.deepEqual(await ok(verified), { state: "open", confirmed: false });
    assert.deepEqual(await readsOf(`r:${readerId(fresh.reader)}`), []);
    assert.deepEqual(await readsOf(`u:${account.id}`), [three.id]);
    // The account's own address joined, not the one typed.
    assert.equal(await subscriberCount(accountEmail), 1);
    assert.equal(await subscriberCount(address("someone-else")), 0);
    assert.doesNotMatch(
      (await shown(emailPath, account.cookie)).json,
      /Secret email/,
    );
    await ok(
      await call("POST", "/api/audience/confirm", undefined, {
        token: confirmLink(accountEmail),
      }),
    );
    // Confirmed: the account reads it anywhere, with no other cookie.
    const forGood = await shown(emailPath, account.cookie);
    assert.match(forGood.json, new RegExp(`Secret email ${suffix}`));
    assert.equal(forGood.cache, "private, no-store");
    // And again is "confirmed" straight away.
    assert.deepEqual(
      await ok(await give({ ...human, path: emailPath }, account.cookie)),
      { state: "open", confirmed: true },
    );

    // Locks on answers: the question and short answer show; the
    // explanation is cut out, of search and the llms files too.
    const answerSlug = `meter-answer-${suffix}`;
    const draft = await ok(
      await call("POST", "/api/admin/answers", admin.cookie, {
        question: `Can zebras ${suffix} read for free?`,
        slug: answerSlug,
      }),
      201,
    );
    answerIds.push(draft.id);
    await ok(
      await call("PATCH", `/api/admin/answers/${draft.id}`, admin.cookie, {
        shortAnswer: "Some of the time.",
        body: `## Why\n\nStripes${suffix} are hidden behind the lock.`,
      }),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/answers/${draft.id}/publish`,
        admin.cookie,
      ),
    );
    const answerAccess = (access: unknown, cookie = admin.cookie) =>
      call("PUT", `/api/admin/answers/${draft.id}/access`, cookie, { access });
    assert.equal(
      (await answerAccess({ rule: { paid: true } }, member.cookie)).status,
      403,
    );
    assert.equal(
      (await answerAccess({ rule: { paid: true }, paywall: "nope" })).status,
      400,
    );
    await ok(await answerAccess({ rule: { paid: true }, paywall: null }));
    const answerAudit = await lastAudit("answer.access_changed");
    assert.equal(answerAudit?.targetId, draft.id);
    assert.equal(answerAudit?.targetType, "answer");
    const lockedAnswer = await answerShown(answerSlug);
    assert.equal(lockedAnswer.body.answer.body, "");
    assert.equal(lockedAnswer.body.answer.shortAnswer, "Some of the time.");
    assert.equal(lockedAnswer.body.paywalled, true);
    assert.deepEqual(lockedAnswer.body.sealed, {
      rule: { paid: true },
      paywall: lockedAnswer.body.sealed.paywall,
      opensAt: null,
    });
    assert.doesNotMatch(lockedAnswer.json, new RegExp(`Stripes${suffix}`));
    assert.equal(lockedAnswer.cache, "public, max-age=0, must-revalidate");
    assert.match(lockedAnswer.vary, /Cookie/);
    assert.doesNotMatch(
      (await visit(`/answers/${answerSlug}`)).html,
      new RegExp(`Stripes${suffix}`),
    );
    const library = async (q: string) =>
      JSON.stringify(
        (await ok(await call("GET", `/api/answers?q=${encodeURIComponent(q)}`)))
          .answers,
      );
    assert.equal(await library(`Stripes${suffix}`), "[]");
    assert.match(await library(`zebras ${suffix}`), new RegExp(answerSlug));
    assert.doesNotMatch(
      await (await call("GET", "/llms-full.txt")).text(),
      new RegExp(`Stripes${suffix}`),
    );
    // Staff read it whole.
    assert.match(
      (await answerShown(answerSlug, admin.cookie)).json,
      new RegExp(`Stripes${suffix}`),
    );
    // With free reads: a browser's read opens it, a bot's doesn't.
    await ok(
      await answerAccess({ rule: { paid: true }, paywall: null, meter: true }),
    );
    const hoveredAnswer = await call(
      "GET",
      `/api/answers/${answerSlug}?preload=1`,
    );
    assert.equal((await ok(hoveredAnswer)).answer.body, "");
    assert.equal(setCookie(hoveredAnswer, "site_reader"), undefined);
    const readAnswer = await answerShown(answerSlug);
    assert.match(readAnswer.json, new RegExp(`Stripes${suffix}`));
    assert.equal(readAnswer.body.meter?.used, 1);
    assert.equal(readAnswer.cache, "private, no-store");
    assert.ok(readAnswer.reader);
    assert.deepEqual(await readsOf(`r:${readerId(readAnswer.reader)}`), [
      `answer:${draft.id}`,
    ]);
    const botAnswer = await answerShown(answerSlug, undefined, googlebot);
    assert.equal(botAnswer.body.answer.body, "");
    assert.equal(botAnswer.body.sealed.meter, true);
    assert.equal(botAnswer.body.meter, undefined);
    // The account that used both of its reads gets it sealed.
    const spent = await answerShown(answerSlug, reader.cookie);
    assert.equal(spent.body.answer.body, "");
    assert.equal(spent.body.meter?.opened, false);
    assert.equal(spent.cache, "private, no-store");
    // A browser's first visit to the HTML is drawn with its read.
    const answerHtml = await visit(`/answers/${answerSlug}`);
    assert.match(answerHtml.html, new RegExp(`Stripes${suffix}`));
    assert.ok(answerHtml.reader);

    // Early access: members first, everyone from a moment on the server's
    // clock. A page's lock, a Locked block's and an answer's lift together.
    const opensAt = new Date(Date.now() + 5000).toISOString();
    const early = await makePage(
      `meter-early-${suffix}`,
      twoSections("Early intro", `Secret early ${suffix}`),
      { rule: { paid: true }, paywall: null, visible: 1, opensAt },
    );
    const blockPage = await makePage(`meter-block-${suffix}`, {
      ...root(["intro", "gate"]),
      ...text("intro", "Block intro"),
      gate: {
        type: { resolvedName: "Locked" },
        isCanvas: true,
        props: {
          rule: { signedIn: true },
          otherwise: "paywall",
          paywall: null,
          opensAt,
        },
        nodes: ["inside"],
        parent: "ROOT",
      },
      ...text("inside", `Secret block ${suffix}`, "gate"),
    });
    await ok(
      await answerAccess({ rule: { paid: true }, paywall: null, opensAt }),
    );
    const earlyPath = `/${early.slug}`;
    const beforeAnon = await shown(earlyPath);
    assert.doesNotMatch(beforeAnon.json, /Secret early/);
    assert.equal(beforeAnon.tree[lockedPageNode]?.props.opensAt, opensAt);
    assert.equal(beforeAnon.cache, "public, max-age=0, must-revalidate");
    assert.match(beforeAnon.vary, /Cookie/);
    const beforeSigned = await shown(earlyPath, reader.cookie);
    assert.doesNotMatch(beforeSigned.json, /Secret early/);
    assert.equal(beforeSigned.cache, "private, no-store");
    const beforeHtml = await visit(earlyPath, undefined, googlebot);
    assert.doesNotMatch(beforeHtml.html, /Secret early/);
    assert.equal(beforeHtml.cache, "public, max-age=0, must-revalidate");
    const beforeBlock = await shown(`/${blockPage.slug}`);
    assert.doesNotMatch(beforeBlock.json, /Secret block/);
    assert.equal(beforeBlock.tree.gate?.props.sealed, true);
    assert.doesNotMatch(
      (await visit(`/${blockPage.slug}`, undefined, googlebot)).html,
      /Secret block/,
    );
    assert.equal((await answerShown(answerSlug)).body.answer.body, "");
    assert.doesNotMatch(
      (await visit(`/answers/${answerSlug}`, undefined, googlebot)).html,
      new RegExp(`Stripes${suffix}`),
    );
    const search = async (q: string) =>
      JSON.stringify(
        (
          await ok(
            await call("GET", `/api/site/search?q=${encodeURIComponent(q)}`),
          )
        ).results,
      );
    assert.equal(await search(`Secret early ${suffix}`), "[]");
    // What the paywalls earned: the plain message's shows and clicks (an
    // empty paywall) and its subscriptions ("default") are one row, and a
    // paywall that's gone has no editor to open.
    const gone = `gone-${suffix}`;
    const event = (
      name: string,
      properties: Record<string, string | number>,
    ) => {
      const id = crypto.randomUUID();
      eventIds.push(id);
      return {
        id,
        name,
        source: "client",
        visitorId: `v-${suffix}`,
        path: `/earn-${suffix}`,
        properties,
      };
    };
    await db.insert(schema.analyticsEvents).values([
      event("paywall_shown", { paywall: "", lock: "page" }),
      event("paywall_clicked", { paywall: "", target: "plan" }),
      event("paywall_converted", {
        paywall: "default",
        plan: "pro",
        amount: 1900,
        currency: "usd",
      }),
      event("paywall_shown", { paywall: gone, lock: "page" }),
    ]);
    // The overview lists every lock with its lead-ins.
    const overview = await ok(
      await call("GET", "/api/admin/paywalls/overview", admin.cookie),
    );
    assert.equal(
      (await call("GET", "/api/admin/paywalls/overview", member.cookie)).status,
      403,
    );
    assert.equal(overview.meter.reads, 2);
    assert.ok(overview.meter.locks >= 3);
    assert.ok(overview.meter.used >= 2);
    const listedPage = (id: string) =>
      overview.pages.find((page: { id: string }) => page.id === id);
    assert.equal(listedPage(one.id)?.access?.meter, true);
    assert.equal(listedPage(early.id)?.access?.opensAt, opensAt);
    assert.equal(
      overview.sections.find(
        (page: { pageId: string }) => page.pageId === blockPage.id,
      )?.blocks[0]?.opensAt,
      opensAt,
    );
    assert.equal(
      overview.answers.find((answer: { id: string }) => answer.id === draft.id)
        ?.opensAt,
      opensAt,
    );
    assert.ok(overview.emails.joined >= 2);
    assert.ok(overview.emails.confirmed >= 2);
    const earned = (id: string) =>
      overview.earnings.paywalls.find((row: { id: string }) => row.id === id);
    assert.equal(earned(""), undefined);
    assert.ok(earned("default").shows >= 1);
    assert.ok(earned("default").clicks >= 1);
    assert.ok(earned("default").conversions >= 1);
    assert.equal(earned("default").deleted, false);
    assert.equal(
      earned("default").title,
      "The plain message (no paywall published)",
    );
    assert.equal(earned(gone).deleted, true);
    assert.equal(earned(gone).shows, 1);

    // The moment comes: everyone reads it, with no publish or deploy, and
    // the shared copies kept before it are let go.
    await sleep(Math.max(0, Date.parse(opensAt) - Date.now()) + 250);
    const afterAnon = await shown(earlyPath);
    assert.match(afterAnon.json, new RegExp(`Secret early ${suffix}`));
    assert.equal(afterAnon.cache, "public, max-age=60");
    assert.doesNotMatch(afterAnon.vary, /Cookie/);
    const afterSigned = await shown(earlyPath, reader.cookie);
    assert.match(afterSigned.json, new RegExp(`Secret early ${suffix}`));
    assert.equal(afterSigned.cache, "public, max-age=60");
    const afterHtml = await visit(earlyPath, undefined, googlebot);
    assert.match(afterHtml.html, new RegExp(`Secret early ${suffix}`));
    assert.match(
      (await shown(`/${blockPage.slug}`)).json,
      new RegExp(`Secret block ${suffix}`),
    );
    assert.match(
      (await visit(`/${blockPage.slug}`, undefined, googlebot)).html,
      new RegExp(`Secret block ${suffix}`),
    );
    const afterAnswer = await answerShown(answerSlug);
    assert.match(afterAnswer.json, new RegExp(`Stripes${suffix}`));
    assert.equal(afterAnswer.body.paywalled, undefined);
    assert.equal(afterAnswer.cache, "public, max-age=60");
    assert.match(
      (await visit(`/answers/${answerSlug}`, undefined, googlebot)).html,
      new RegExp(`Stripes${suffix}`),
    );
    assert.match(await library(`Stripes${suffix}`), new RegExp(answerSlug));
    assert.match(
      await search(`Secret early ${suffix}`),
      new RegExp(early.slug),
    );
    assert.match(
      await (await call("GET", "/llms-full.txt")).text(),
      new RegExp(`Secret early ${suffix}`),
    );

    // Agent tools: the overview for admins; the writes off until turned on,
    // and audited as the admin panel's are.
    const tool = (name: string, cookie: string, input: unknown = {}) =>
      call("POST", `/api/agent/tools/${name}`, cookie, { input });
    assert.equal(
      (await tool("get_paywall_overview", member.cookie)).status,
      403,
    );
    const agentOverview = await ok(
      await tool("get_paywall_overview", admin.cookie),
    );
    assert.match(
      agentOverview.result.meter.message,
      /^Visitors get 2 free reads a month; \d+ used this month by \d+ readers?\./,
    );
    assert.equal(
      (await tool("set_free_reads", admin.cookie, { reads: 5 })).status,
      404,
    );
    for (const name of ["set_free_reads", "set_answer_access"])
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          enabled: true,
        }),
      );
    assert.equal(
      (await tool("set_free_reads", member.cookie, { reads: 5 })).status,
      403,
    );
    const agentMeter = await ok(
      await tool("set_free_reads", admin.cookie, { reads: 5 }),
    );
    assert.equal(
      agentMeter.result.message,
      "Visitors get 5 free reads a month.",
    );
    const agentMeterAudit = await lastAudit("paywall.meter_changed");
    assert.deepEqual(
      (agentMeterAudit?.details as { after?: unknown } | null)?.after,
      { reads: 5 },
    );
    // At once: the account that had used both now has three more.
    assert.equal((await shown(`/${three.slug}`, reader.cookie)).meter?.left, 2);
    const agentAnswer = await ok(
      await tool("set_answer_access", admin.cookie, {
        answerId: draft.id,
        access: { rule: { signedIn: true }, paywall: null },
      }),
    );
    assert.match(agentAnswer.result.message, /^Locked: /);
    const agentAnswerAudit = await lastAudit("answer.access_changed");
    assert.equal(agentAnswerAudit?.targetId, draft.id);
    assert.deepEqual(
      (agentAnswerAudit?.details as { after?: unknown } | null)?.after,
      { rule: { signedIn: true }, paywall: null },
    );
    assert.equal((await answerShown(answerSlug)).body.answer.body, "");
    assert.match(
      (await answerShown(answerSlug, member.cookie)).json,
      new RegExp(`Stripes${suffix}`),
    );
    assert.equal(
      (
        await tool("set_answer_access", admin.cookie, {
          answerId: "no-such-answer",
          access: null,
        })
      ).status,
      404,
    );
  } finally {
    template.close();
    rmSync(bundle, { recursive: true, force: true });
    if (eventIds.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, eventIds));
    await db
      .delete(schema.agentToolSettings)
      .where(
        inArray(schema.agentToolSettings.name, [
          "set_free_reads",
          "set_answer_access",
        ]),
      );
    if (settingsBefore) {
      await db.delete(schema.siteSettings);
      if (settingsBefore.length)
        await db.insert(schema.siteSettings).values(settingsBefore);
    }
    const targets = [...pageIds, ...answerIds.map((id) => `answer:${id}`)];
    if (targets.length)
      await db
        .delete(schema.paywallReads)
        .where(inArray(schema.paywallReads.target, targets));
    // This run's readers (the tests run one at a time).
    await db
      .delete(schema.paywallReaders)
      .where(gte(schema.paywallReaders.createdAt, started));
    await db
      .delete(schema.subscribers)
      .where(like(schema.subscribers.email, `%-${suffix}@example.com`));
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
