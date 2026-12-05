import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { type EmailKind, lockedPageNode } from "@repo/contracts";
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
import { prunePaywallReaders } from "../../src/modules/paywalls/readers.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";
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
    ...testEmailEnv,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  // Nothing leaves the process: the transport is a fake, and each email is
  // kept as it was asked for.
  const { send: sendEmail, sent } = recordingEmail(env);
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const audience = createAudience(db, env, {
    logger: { warn() {}, info() {} } as never,
    sendEmail,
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
  const fold = `meter-fold-${suffix}`;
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
  /** The last link of a kind sent to an address: its token, and the rest. */
  const linkOf = (
    email: string,
    template: EmailKind = "confirmSubscription",
  ) => {
    const url = sent
      .filter((m) => m.email === email && m.kind === template)
      .at(-1)?.url;
    assert.ok(url, `a ${template} email to ${email}`);
    const query = new URL(url).searchParams;
    return {
      token: query.get("token") ?? "",
      open: query.get("open") ?? undefined,
      next: query.get("next"),
    };
  };
  const confirmLink = (email: string) => linkOf(email).token;
  const confirm = async (link: { token: string; open?: string }) =>
    ok(await call("POST", "/api/audience/confirm", undefined, link));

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

    // The meter: two free reads a month. Only an admin reads or sets it,
    // audited.
    assert.equal(
      (await call("GET", "/api/admin/paywalls/meter", member.cookie)).status,
      403,
    );
    assert.equal((await call("GET", "/api/admin/paywalls/meter")).status, 401);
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
    // New readers from one network share a day's cap of twenty times the
    // free reads, whatever browser each says it is: clearing cookies over
    // and over doesn't read on for ever.
    const network = testIp();
    const fromNetwork = async (path: string, cookie?: string, i = 0) => {
      const response = await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(path)}`,
        cookie,
        undefined,
        {
          [CLIENT_IP_HEADER]: network,
          "user-agent": `${browser} rotate-${i}-${suffix}`,
        },
      );
      const body = await ok(response);
      return {
        meter: body.meter as
          | {
              used: number;
              left: number;
              opened: boolean;
              capped?: boolean;
            }
          | undefined,
        reader: setCookie(response, "site_reader"),
      };
    };
    const opensFromNetwork: boolean[] = [];
    const networkReaders: (string | undefined)[] = [];
    let cappedMeter: unknown;
    for (let i = 0; i < 41; i++) {
      const out = await fromNetwork(`/${one.slug}`, undefined, i);
      opensFromNetwork.push(out.meter?.opened === true);
      networkReaders.push(out.reader);
      cappedMeter = out.meter && { ...out.meter, resets: undefined };
    }
    assert.deepEqual(opensFromNetwork, [
      ...Array.from({ length: 40 }, () => true),
      false,
    ]);
    // Capped, it says so: none used, and none opened.
    assert.deepEqual(cappedMeter, {
      limit: 2,
      used: 0,
      left: 2,
      opened: false,
      capped: true,
      resets: undefined,
    });
    // A reader a day old or more isn't new: the cap never counts it, so a
    // busy network's regulars read on. A new one still waits.
    const regular = networkReaders[0];
    const newcomer = networkReaders[1];
    assert.ok(regular && newcomer);
    await db
      .update(schema.paywallReaders)
      .set({ createdAt: new Date(Date.now() - 2 * 86_400_000) })
      .where(eq(schema.paywallReaders.id, readerId(regular)));
    assert.equal(
      (await fromNetwork(`/${two.slug}`, regular)).meter?.opened,
      true,
    );
    const waiting = (await fromNetwork(`/${two.slug}`, newcomer)).meter;
    assert.equal(waiting?.opened, false);
    assert.equal(waiting?.capped, true);
    // New readers from one network are limited an hour too: past that, a
    // browser gets no reader, so no free read.
    let mintedFromNetwork = networkReaders.length;
    let unminted: Awaited<ReturnType<typeof fromNetwork>> | undefined;
    while (!unminted && mintedFromNetwork < 100) {
      const out = await fromNetwork(`/${one.slug}`, undefined, 100);
      if (out.reader) mintedFromNetwork++;
      else unminted = out;
    }
    assert.equal(mintedFromNetwork, 60);
    assert.equal(unminted?.meter, undefined);
    // A cookie we signed for a reader since pruned counts as none: it goes
    // through the same limit, so it doesn't open a page either.
    const pruned = `site_reader=${crypto.randomUUID()}`;
    const signedPruned = `${pruned}.${createHmac(
      "sha256",
      env.BETTER_AUTH_SECRET,
    )
      .update(`paywall-reader:${pruned.slice("site_reader=".length)}`)
      .digest("base64url")}`;
    const stale = await fromNetwork(`/${one.slug}`, signedPruned);
    assert.equal(stale.reader, undefined);
    assert.equal(stale.meter, undefined);
    // A browser back after its reader was pruned (two idle months) counts
    // as new: the new reader's cookie is set on the page's HTML, the
    // answer the browser gets, and with it kept, the meter holds.
    const idleCookie = (await shown(`/${one.slug}`)).reader;
    assert.ok(idleCookie);
    await db
      .delete(schema.paywallReads)
      .where(eq(schema.paywallReads.subject, `r:${readerId(idleCookie)}`));
    await db
      .update(schema.paywallReaders)
      .set({ createdAt: new Date(Date.now() - 70 * 86_400_000) })
      .where(eq(schema.paywallReaders.id, readerId(idleCookie)));
    await prunePaywallReaders(db);
    assert.deepEqual(
      await db
        .select()
        .from(schema.paywallReaders)
        .where(eq(schema.paywallReaders.id, readerId(idleCookie))),
      [],
    );
    const back = await visit(`/${one.slug}`, idleCookie);
    assert.ok(back.reader);
    assert.notEqual(readerId(back.reader), readerId(idleCookie));
    assert.match(back.html, /\[read 1\/2\]/);
    const backAgain = await visit(`/${two.slug}`, back.reader);
    assert.match(backAgain.html, /\[read 2\/2\]/);
    assert.equal(backAgain.reader, undefined);
    const held = await visit(`/${three.slug}`, back.reader);
    assert.doesNotMatch(held.html, /Secret three/);
    assert.match(held.html, /\[sealed\] \| \[read 2\/2\]/);
    assert.equal(held.reader, undefined);
    // A lock without free reads never uses one.
    const plain = await shown(`/${unmetered.slug}`);
    assert.equal(plain.meter, undefined);
    assert.equal(plain.reader, undefined);
    assert.doesNotMatch(plain.json, /Secret none/);
    // Its HTML is drawn for this browser only with a reader cookie we
    // signed: a made-up one gets the copy everyone shares.
    assert.equal(
      (await visit(`/${unmetered.slug}`, "site_reader=x.y")).cache,
      "public, max-age=0, must-revalidate",
    );
    assert.equal(
      (await visit(`/${unmetered.slug}`, fresh.reader)).cache,
      "private, no-store",
    );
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

    // The read-only demo login (PRD 106), which anyone can sign in to,
    // reads as the signed-out visitor it is on the site: each browser
    // counts its own reads, none moves to the account, and no browser is
    // linked to it, so signing out leaves nothing behind.
    const demo = await signup("meter-demo");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, demo.id));
    const demoRead = await shown(`/${one.slug}`, demo.cookie);
    assert.equal(demoRead.meter?.used, 1);
    assert.ok(demoRead.reader);
    const demoBrowser = demoRead.reader;
    assert.equal(
      (await shown(`/${two.slug}`, both(demo.cookie, demoBrowser))).meter?.used,
      2,
    );
    // Another visitor signed in to it starts at none of the first's reads.
    assert.equal((await shown(`/${one.slug}`, demo.cookie)).meter?.used, 1);
    // A browser with reads of its own keeps them as they were.
    const visiting = (await shown(`/${one.slug}`)).reader;
    assert.ok(visiting);
    assert.equal(
      (await shown(`/${two.slug}`, both(demo.cookie, visiting))).meter?.used,
      2,
    );
    assert.deepEqual(await readsOf(`u:${demo.id}`), []);
    assert.deepEqual(
      (await readsOf(`r:${readerId(visiting)}`)).sort(),
      [one.id, two.id].sort(),
    );
    assert.deepEqual(
      await db
        .select({ id: schema.paywallReaders.id })
        .from(schema.paywallReaders)
        .where(eq(schema.paywallReaders.userId, demo.id)),
      [],
    );
    // Signed out, the browser counts on from its own reads.
    assert.equal((await shown(`/${three.slug}`, demoBrowser)).meter?.used, 2);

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
      assert.deepEqual(await ok(response), {
        state: "open",
        confirmed: false,
        result: "sent",
        joined: false,
        link: "sent",
      });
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
    assert.deepEqual(await ok(given), {
      state: "open",
      confirmed: false,
      result: "sent",
      joined: true,
      link: "sent",
    });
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
    // Given again from that browser before it's confirmed: not a second
    // signup, and no second email within minutes. The one sent earlier
    // keeps this browser open.
    assert.deepEqual(
      await ok(
        await give({ ...human, email: visitorEmail, path: emailPath }, giver),
      ),
      {
        state: "open",
        confirmed: false,
        result: "sent",
        joined: false,
        link: "sent-earlier",
      },
    );
    const confirmations = () =>
      sent.filter(
        (m) => m.email === visitorEmail && m.kind === "confirmSubscription",
      );
    assert.equal(confirmations().length, 1);
    // Someone else typing the address before it's confirmed gets the
    // session, never what the confirmation opens: no email names their
    // browser, within the resend window or after it.
    const strangerSays = {
      state: "open",
      confirmed: false,
      result: "sent",
      joined: false,
      link: "none",
    };
    const stranger = await give({
      ...human,
      email: visitorEmail,
      path: emailPath,
    });
    assert.deepEqual(await ok(stranger), strangerSays);
    const strangerReader = setCookie(stranger, "site_reader");
    assert.ok(strangerReader);
    assert.equal(confirmations().length, 1);
    await db
      .update(schema.subscribers)
      .set({ confirmationSentAt: new Date(Date.now() - 3 * 60_000) })
      .where(eq(schema.subscribers.email, visitorEmail));
    const later = await give({
      ...human,
      email: visitorEmail,
      path: emailPath,
    });
    assert.deepEqual(await ok(later), strangerSays);
    const laterReader = setCookie(later, "site_reader");
    assert.ok(laterReader);
    // The resend names the browser the first one named, and the page.
    assert.equal(confirmations().length, 2);
    const visitorLink = linkOf(visitorEmail);
    assert.equal(visitorLink.next, emailPath);
    assert.ok(visitorLink.open?.startsWith(`${readerId(giver)}.`));
    // Altered, it confirms the address and opens nothing.
    assert.deepEqual(
      await confirm({
        token: visitorLink.token,
        open: `${visitorLink.open?.slice(0, -4)}AAAA`,
      }),
      {
        email: visitorEmail,
        status: "confirmed",
        confirmedNow: true,
        opened: false,
      },
    );
    assert.doesNotMatch((await shown(emailPath, giver)).json, /Secret email/);
    // Confirmed from its link: that browser reads it for good; nobody else
    // does, the strangers included.
    assert.deepEqual(await confirm(visitorLink), {
      email: visitorEmail,
      status: "confirmed",
      opened: true,
    });
    assert.match(
      (await shown(emailPath, giver)).json,
      new RegExp(`Secret email ${suffix}`),
    );
    assert.doesNotMatch((await shown(emailPath)).json, /Secret email/);
    for (const other of [strangerReader, laterReader])
      assert.doesNotMatch((await shown(emailPath, other)).json, /Secret email/);
    // A token that's run out opens nothing, though it's signed: the same
    // token in date opens its browser.
    const visitorId = subscriber?.id ?? "";
    const forge = (reader: string, subscriberId: string, expires: number) =>
      `${reader}.${expires}.${createHmac("sha256", env.BETTER_AUTH_SECRET)
        .update(`paywall-open:${reader}.${subscriberId}.${expires}`)
        .digest("base64url")}`;
    const inSeconds = (seconds: number) =>
      Math.floor(Date.now() / 1000) + seconds;
    assert.equal(
      (
        await confirm({
          token: visitorLink.token,
          open: forge(readerId(strangerReader), visitorId, inSeconds(-60)),
        })
      ).opened,
      false,
    );
    assert.equal(
      (
        await confirm({
          token: visitorLink.token,
          open: forge(readerId(strangerReader), visitorId, inSeconds(60)),
        })
      ).opened,
      true,
    );
    await db
      .update(schema.paywallReaders)
      .set({ boundAt: null })
      .where(eq(schema.paywallReaders.id, readerId(strangerReader)));
    // The address in another browser, confirmed before: that browser opens
    // for the session, and a link that opens it for good goes to the
    // address, in its own email.
    const deviceLinks = () =>
      sent.filter((m) => m.email === visitorEmail && m.kind === "paywallLink");
    const elsewhere = await give({
      ...human,
      email: visitorEmail,
      path: emailPath,
    });
    assert.deepEqual(await ok(elsewhere), {
      state: "open",
      confirmed: false,
      result: "already",
      joined: false,
      link: "sent",
    });
    const elsewhereReader = setCookie(elsewhere, "site_reader");
    assert.ok(elsewhereReader);
    assert.equal(deviceLinks().length, 1);
    assert.equal(deviceLinks()[0]?.title, emailed.slug);
    assert.ok(deviceLinks()[0]?.unsubscribeUrl);
    const device = linkOf(visitorEmail, "paywallLink");
    assert.equal(device.next, emailPath);
    // Asked again from that browser the same day: the one sent earlier.
    assert.equal(
      (
        await ok(
          await give(
            { ...human, email: visitorEmail, path: emailPath },
            elsewhereReader,
          ),
        )
      ).link,
      "sent-earlier",
    );
    assert.equal(deviceLinks().length, 1);
    assert.doesNotMatch(
      (await shown(emailPath, elsewhereReader)).json,
      /Secret email/,
    );
    assert.deepEqual(await confirm(device), {
      email: visitorEmail,
      status: "confirmed",
      opened: true,
    });
    assert.match(
      (await shown(emailPath, elsewhereReader)).json,
      new RegExp(`Secret email ${suffix}`),
    );
    // Once it's open, nothing to send.
    assert.equal(
      (
        await ok(
          await give(
            { ...human, email: visitorEmail, path: emailPath },
            elsewhereReader,
          ),
        )
      ).link,
      "open",
    );
    assert.equal(deviceLinks().length, 1);
    // Links to an address: three a day, minutes apart, whichever browsers
    // ask. Past that, the answer is the same and nothing goes, so it
    // doesn't say the address is busy.
    const linkSends = schema.paywallLinkSends;
    const minutesOn = () =>
      db
        .update(linkSends)
        .set({ lastSentAt: new Date(Date.now() - 3 * 60_000) })
        .where(eq(linkSends.subscriberId, visitorId));
    const giveFresh = async (email = visitorEmail) => {
      const response = await give({ ...human, email, path: emailPath });
      const body = await ok(response);
      const reader = setCookie(response, "site_reader");
      assert.ok(reader);
      return { reader, link: body.link as string };
    };
    const fourth = await giveFresh();
    assert.equal(fourth.link, "sent");
    assert.equal(deviceLinks().length, 1, "minutes after the last");
    await minutesOn();
    const fifth = await giveFresh();
    const fifthLink = linkOf(visitorEmail, "paywallLink");
    await minutesOn();
    const sixth = await giveFresh();
    const sixthLink = linkOf(visitorEmail, "paywallLink");
    assert.equal(deviceLinks().length, 3);
    await minutesOn();
    const seventh = await giveFresh();
    assert.equal(seventh.link, "sent");
    assert.equal(deviceLinks().length, 3, "three a day");
    // One browser switching between two confirmed addresses sends neither
    // more than its three.
    const otherEmail = address("other").toLowerCase();
    await giveFresh(otherEmail);
    await confirm({ token: confirmLink(otherEmail) });
    const [otherRow] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, otherEmail));
    assert.ok(otherRow);
    const otherLinks = () =>
      sent.filter((m) => m.email === otherEmail && m.kind === "paywallLink");
    let switcher = seventh.reader;
    for (let i = 0; i < 8; i++) {
      await db
        .update(linkSends)
        .set({ lastSentAt: new Date(Date.now() - 3 * 60_000) })
        .where(inArray(linkSends.subscriberId, [visitorId, otherRow.id]));
      const response = await give(
        {
          ...human,
          email: i % 2 ? visitorEmail : otherEmail,
          path: emailPath,
        },
        switcher,
      );
      assert.equal((await ok(response)).link, "sent", `switch ${i}`);
      switcher = setCookie(response, "site_reader") ?? switcher;
    }
    assert.equal(deviceLinks().length, 3);
    assert.equal(otherLinks().length, 3);
    // A link's token opens only with its own address's confirmation, and
    // only while its browser still holds that address.
    assert.equal(
      (await confirm({ token: confirmLink(otherEmail), open: fifthLink.open }))
        .opened,
      false,
    );
    await ok(
      await give(
        { ...human, email: otherEmail, path: emailPath },
        sixth.reader,
      ),
    );
    assert.equal((await confirm(sixthLink)).opened, false);
    assert.doesNotMatch(
      (await shown(emailPath, sixth.reader)).json,
      /Secret email/,
    );
    // Five browsers open a day for an address, and five stay open: the one
    // opened longest ago closes for a sixth.
    assert.equal((await confirm(fifthLink)).opened, true);
    const nextDay = async () => {
      const yesterday = new Date(Date.now() - 86_400_000)
        .toISOString()
        .slice(0, 10);
      await db
        .update(linkSends)
        .set({ day: yesterday, lastSentAt: new Date(Date.now() - 86_400_000) })
        .where(eq(linkSends.subscriberId, visitorId));
    };
    await nextDay();
    const eighth = await giveFresh();
    assert.equal(
      (await confirm(linkOf(visitorEmail, "paywallLink"))).opened,
      true,
    );
    await minutesOn();
    const ninth = await giveFresh();
    assert.equal(
      (await confirm(linkOf(visitorEmail, "paywallLink"))).opened,
      true,
    );
    await minutesOn();
    const tenth = await giveFresh();
    const tenthLink = linkOf(visitorEmail, "paywallLink");
    assert.equal(deviceLinks().length, 6);
    assert.equal((await confirm(tenthLink)).opened, false, "five today");
    assert.doesNotMatch(
      (await shown(emailPath, tenth.reader)).json,
      /Secret email/,
    );
    // A day on for the first browser's open: the tenth opens, and the
    // first, opened longest ago, closes.
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
    await db
      .update(schema.paywallReaders)
      .set({ boundAt: daysAgo(2) })
      .where(eq(schema.paywallReaders.id, readerId(giver)));
    assert.equal((await confirm(tenthLink)).opened, true);
    assert.match(
      (await shown(emailPath, tenth.reader)).json,
      new RegExp(`Secret email ${suffix}`),
    );
    assert.doesNotMatch((await shown(emailPath, giver)).json, /Secret email/);
    for (const kept of [
      elsewhereReader,
      fifth.reader,
      eighth.reader,
      ninth.reader,
    ])
      assert.match(
        (await shown(emailPath, kept)).json,
        new RegExp(`Secret email ${suffix}`),
      );
    for (const never of [fourth.reader, seventh.reader])
      assert.doesNotMatch((await shown(emailPath, never)).json, /Secret email/);
    // What a form says it was on is kept only for a published paywall:
    // a made-up id, or a draft's, counts to the plain message.
    const draftPaywall = await ok(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        starter: "paywall-free-with-email",
        title: `Email paywall ${suffix}`,
      }),
      201,
    );
    pageIds.push(draftPaywall.id);
    const keptAs = async (paywall: string) => {
      const response = await give({
        ...human,
        email: address(`on-${paywall.slice(0, 8)}`),
        path: emailPath,
        paywall,
      });
      await ok(response);
      const [row] = await db
        .select({ paywall: schema.paywallReaders.emailPaywall })
        .from(schema.paywallReaders)
        .where(
          eq(
            schema.paywallReaders.id,
            readerId(setCookie(response, "site_reader")),
          ),
        );
      return row?.paywall;
    };
    assert.equal(await keptAs(`made-up-${suffix}`), null);
    assert.equal(await keptAs(draftPaywall.id), null);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${draftPaywall.id}/publish`,
        admin.cookie,
      ),
    );
    assert.equal(await keptAs(draftPaywall.id), draftPaywall.id);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${draftPaywall.id}/unpublish`,
        admin.cookie,
      ),
    );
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
    // The paywall's form and the audience's forms share one budget per
    // address, an IPv6 address's /64 counted as one.
    const block = `2001:db8:${suffix.slice(0, 4)}:${suffix.slice(4, 8)}`;
    const fromBlock = (host: number) => ({
      [CLIENT_IP_HEADER]: `${block}::${host.toString(16)}`,
    });
    for (let i = 0; i < 20; i++)
      assert.notEqual(
        (
          await call(
            "POST",
            i % 2 ? "/api/site/paywall-email" : "/api/audience/subscribe",
            undefined,
            {},
            fromBlock(i + 1),
          )
        ).status,
        429,
        `post ${i + 1}`,
      );
    for (const path of ["/api/site/paywall-email", "/api/audience/subscribe"])
      assert.equal(
        (await call("POST", path, undefined, {}, fromBlock(500))).status,
        429,
        path,
      );
    assert.notEqual(
      (
        await call(
          "POST",
          "/api/site/paywall-email",
          undefined,
          {},
          {
            [CLIENT_IP_HEADER]: `2001:db8:${suffix.slice(0, 4)}:${suffix.slice(8, 12)}::1`,
          },
        )
      ).status,
      429,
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
      result: "sent",
      joined: false,
      link: "none",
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
    assert.deepEqual(await ok(verified), {
      state: "open",
      confirmed: false,
      result: "sent",
      joined: true,
      link: "none",
    });
    assert.deepEqual(await readsOf(`r:${readerId(fresh.reader)}`), []);
    assert.deepEqual(await readsOf(`u:${account.id}`), [three.id]);
    // The account's own address joined, not the one typed.
    assert.equal(await subscriberCount(accountEmail), 1);
    assert.equal(await subscriberCount(address("someone-else")), 0);
    assert.doesNotMatch(
      (await shown(emailPath, account.cookie)).json,
      /Secret email/,
    );
    // Signed in, the confirmation opens no browser: the account reads it.
    assert.equal(linkOf(accountEmail).open, undefined);
    await confirm({ token: confirmLink(accountEmail) });
    // Confirmed: the account reads it anywhere, with no other cookie.
    const forGood = await shown(emailPath, account.cookie);
    assert.match(forGood.json, new RegExp(`Secret email ${suffix}`));
    assert.equal(forGood.cache, "private, no-store");
    // And again is "confirmed" straight away.
    assert.deepEqual(
      await ok(await give({ ...human, path: emailPath }, account.cookie)),
      {
        state: "open",
        confirmed: true,
        result: "already",
        joined: false,
        link: "none",
      },
    );
    assert.equal(
      sent.filter((m) => m.email === accountEmail && m.kind === "paywallLink")
        .length,
      0,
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
        sources: [
          { title: `Source ${suffix}`, url: "https://example.com/zebras" },
        ],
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
    // Where the explanation came from goes with it.
    assert.deepEqual(lockedAnswer.body.answer.sources, []);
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
    // Staff read it whole, its sources too.
    const staffAnswer = await answerShown(answerSlug, admin.cookie);
    assert.match(staffAnswer.json, new RegExp(`Stripes${suffix}`));
    assert.equal(staffAnswer.body.answer.sources.length, 1);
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
    // The sitemap and the llms files are kept only until it lifts.
    for (const file of ["/sitemap.xml", "/llms.txt", "/llms-full.txt"]) {
      const cache = (await call("GET", file)).headers.get("cache-control");
      const age = /max-age=(\d+)/.exec(cache ?? "")?.[1];
      assert.ok(
        cache === "no-store" || (age !== undefined && Number(age) <= 5),
        `${file}: ${cache}`,
      );
    }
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
      // A store sale through it (part C): takings, not MRR.
      event("paywall_converted", {
        paywall: gone,
        plan: "product",
        currency: "gbp",
        order: `ord_${suffix}`,
        sale: 900,
      }),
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
    assert.ok(overview.emails.confirmed <= overview.emails.joined);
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
    assert.equal(earned(gone).conversions, 1);
    assert.deepEqual(earned(gone).mrr, []);
    assert.deepEqual(earned(gone).sales, [{ currency: "gbp", amount: 900 }]);
    assert.ok(
      overview.earnings.sales.some(
        (each: { currency: string; amount: number }) =>
          each.currency === "gbp" && each.amount >= 900,
      ),
    );
    assert.ok(
      overview.earnings.pages.some(
        (each: { path: string; sales: { amount: number }[] }) =>
          each.path === `/earn-${suffix}` && each.sales[0]?.amount === 900,
      ),
    );
    // Addresses given on the plain message count to it.
    assert.ok(earned("default").joined >= 2);
    // Locks are counted once each, published: a folder once, however many
    // pages it locks, and a draft not at all.
    await makePage(`${fold}/a`, twoSections("Fold A", "a"));
    await makePage(`${fold}/b`, twoSections("Fold B", "b"));
    await ok(
      await call("PUT", "/api/admin/page-folders/access", admin.cookie, {
        folder: fold,
        access: metered,
      }),
    );
    const unpublished = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Draft",
        slug: `meter-draft-${suffix}`,
      }),
      201,
    );
    pageIds.push(unpublished.id);
    await ok(
      await call(
        "PUT",
        `/api/admin/pages/${unpublished.id}/access`,
        admin.cookie,
        { access: metered },
      ),
    );
    assert.equal(
      (
        await ok(
          await call("GET", "/api/admin/paywalls/overview", admin.cookie),
        )
      ).meter.locks,
      overview.meter.locks + 1,
    );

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
    await db
      .delete(schema.pageFolderAccess)
      .where(eq(schema.pageFolderAccess.folder, fold));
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

test("the daily prune forgets old reads, idle browsers and past days' counts", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const at = new Date();
  const ago = (days: number) => new Date(at.getTime() - days * 86_400_000);
  const tag = `prune-${crypto.randomUUID()}`;
  const [idle, reading, recent, given] = [0, 1, 2, 3].map(() =>
    crypto.randomUUID(),
  );
  const ids = [idle, reading, recent, given] as string[];
  try {
    await db.insert(schema.paywallReaders).values([
      // Never read anything and never given an address: gone after 62 days.
      { id: idle as string, createdAt: ago(70) },
      // Read something this month: kept.
      { id: reading as string, createdAt: ago(70) },
      // New: kept.
      { id: recent as string, createdAt: ago(10) },
      // Given an address: kept.
      { id: given as string, createdAt: ago(70), emailAt: ago(70) },
    ]);
    await db.insert(schema.paywallReads).values([
      {
        subject: `r:${reading}`,
        month: at.toISOString().slice(0, 7),
        target: tag,
      },
      { subject: `r:${reading}`, month: "2000-01", target: tag },
    ]);
    await db.insert(schema.paywallSourceReads).values([
      { source: tag, day: "2000-01-01", reads: 3 },
      { source: tag, day: at.toISOString().slice(0, 10), reads: 3 },
    ]);
    await db.insert(schema.subscribers).values({
      id: tag,
      email: `${tag}@example.com`,
      source: "paywall",
      confirmTokenHash: `${tag}-confirm`,
      unsubscribeTokenHash: `${tag}-unsubscribe`,
    });
    await db.insert(schema.paywallLinkSends).values([
      { subscriberId: tag, day: "2000-01-01", sends: 3, lastSentAt: ago(9000) },
      {
        subscriberId: tag,
        day: at.toISOString().slice(0, 10),
        sends: 1,
        lastSentAt: at,
      },
    ]);
    await prunePaywallReaders(db, at);
    const left = await db
      .select({ id: schema.paywallReaders.id })
      .from(schema.paywallReaders)
      .where(inArray(schema.paywallReaders.id, ids));
    assert.deepEqual(
      left.map((row) => row.id).sort(),
      [reading, recent, given].sort(),
    );
    assert.deepEqual(
      (
        await db
          .select({ month: schema.paywallReads.month })
          .from(schema.paywallReads)
          .where(eq(schema.paywallReads.target, tag))
      ).map((row) => row.month),
      [at.toISOString().slice(0, 7)],
    );
    assert.deepEqual(
      (
        await db
          .select({ day: schema.paywallSourceReads.day })
          .from(schema.paywallSourceReads)
          .where(eq(schema.paywallSourceReads.source, tag))
      ).map((row) => row.day),
      [at.toISOString().slice(0, 10)],
    );
    // Links sent to an address are counted by the day too.
    assert.deepEqual(
      (
        await db
          .select({ day: schema.paywallLinkSends.day })
          .from(schema.paywallLinkSends)
          .where(eq(schema.paywallLinkSends.subscriberId, tag))
      ).map((row) => row.day),
      [at.toISOString().slice(0, 10)],
    );
  } finally {
    await db.delete(schema.subscribers).where(eq(schema.subscribers.id, tag));
    await db
      .delete(schema.paywallReads)
      .where(eq(schema.paywallReads.target, tag));
    await db
      .delete(schema.paywallSourceReads)
      .where(eq(schema.paywallSourceReads.source, tag));
    await db
      .delete(schema.paywallReaders)
      .where(inArray(schema.paywallReaders.id, ids));
    await pool.end();
  }
});
