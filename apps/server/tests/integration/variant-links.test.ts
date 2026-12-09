import assert from "node:assert/strict";
import test from "node:test";
import {
  type ExperimentLinkResults,
  experimentCreateSchema,
  type LinkDestinationList,
  type LinkDetail,
  type LinkVariantResults,
  linkTokenParam,
  type ShortLinkList,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { checkLinkHealth } from "../../src/modules/links/health.js";
import { createLinks } from "../../src/modules/links/service.js";
import { readLinkToken, signLinkToken } from "../../src/modules/links/token.js";

const writers = ["create_link", "set_link_destination"];
const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const googlebot =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

type Assignment = { experimentId: string; key: string; variantId: string };

// PRD 149, part A: links and QR codes that pick a page's variant.
test("links that pick a page's variant: pins, the token, assignment and results", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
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
  const app = createApp(db, auth, env);
  const links = createLinks(db, { origin: env.APP_ORIGIN });
  const experiments = createExperiments(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pages: string[] = [];
  let nextIp = 0;

  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const id = (await response.json()).user.id as string;
    users.push(id);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id };
  }
  function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    agent = iphone,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": agent,
        [CLIENT_IP_HEADER]: `198.51.100.${(nextIp++ % 200) + 20}`,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function refused(response: Response, says: RegExp) {
    assert.equal(response.status, 422, await response.clone().text());
    assert.match(await response.text(), says);
  }
  async function page(slug: string, title: string) {
    const id = crypto.randomUUID();
    pages.push(id);
    await db.insert(schema.pages).values({
      id,
      slug,
      title,
      description: "",
      content: {},
      published: { title, description: "", content: {} },
      publishedAt: new Date(),
    });
    return id;
  }
  /** Assigns through the site's endpoint, as a browser would. */
  async function assign(
    experimentId: string,
    options: { cookie?: string; token?: string; agent?: string } = {},
  ) {
    const response = await call(
      "POST",
      "/api/experiments/assign",
      options.cookie,
      {
        experimentIds: [experimentId],
        ...(options.token ? { linkToken: options.token } : {}),
      },
      options.agent,
    );
    const body = await ok<{ assignments: Assignment[] }>(response);
    const visitor = response.headers
      .get("set-cookie")
      ?.match(/exp_vid=([^;]+)/)?.[1];
    return {
      assignment: body.assignments[0],
      visitor: visitor ?? options.cookie?.match(/exp_vid=([^;]+)/)?.[1],
      cookie: visitor ? `exp_vid=${visitor}` : options.cookie,
    };
  }
  async function row(experimentId: string, visitorId: string | undefined) {
    assert.ok(visitorId);
    const [found] = await db
      .select()
      .from(schema.experimentAssignments)
      .where(
        and(
          eq(schema.experimentAssignments.experimentId, experimentId),
          eq(schema.experimentAssignments.visitorId, visitorId),
        ),
      );
    return found;
  }
  async function stored(experimentId: string) {
    const [found] = await db
      .select({ value: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.experimentAssignments)
      .where(eq(schema.experimentAssignments.experimentId, experimentId));
    return found?.value ?? 0;
  }
  const sign = (
    linkId: string,
    pin: { experimentId: string; variantKey: string } | null,
  ) => signLinkToken({ linkId, pin }, env.BETTER_AUTH_SECRET);

  try {
    const admin = await signup("variant-admin");
    const menu = `/menu-${suffix}`;
    const other = `/other-${suffix}`;
    const menuPage = await page(menu.slice(1), "Menu");
    const otherPage = await page(other.slice(1), "Other");
    const goal = {
      type: "events" as const,
      match: "any" as const,
      events: [{ name: "subscribed" }],
    };
    const menuTest = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Menu headline",
        kind: "page",
        pageId: menuPage,
        goal,
      }),
    );
    const otherTest = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Other headline",
        kind: "page",
        pageId: otherPage,
        goal,
      }),
    );
    await experiments.act(menuTest.id, { action: "start" });
    await experiments.act(otherTest.id, { action: "start" });
    const pinB = { experimentId: menuTest.id, variantKey: "b" };
    const otherB = { experimentId: otherTest.id, variantKey: "b" };

    // The Variant field's choices: each page's tests, control first.
    const destinations = await ok<LinkDestinationList>(
      await call("GET", "/api/admin/links/destinations", admin.cookie),
    );
    const listed = destinations.destinations.find((each) => each.path === menu);
    assert.deepEqual(
      listed?.tests.map((each) => [
        each.id,
        each.status,
        each.variants.map((variant) => variant.key),
      ]),
      [[menuTest.id, "running", ["a", "b"]]],
    );

    // A pin must be a variant of a test on the destination's page.
    const create = (body: Record<string, unknown>) =>
      call("POST", "/api/admin/links", admin.cookie, body);
    await refused(
      await create({ destination: menu, pin: otherB }),
      /isn't on this page/,
    );
    await refused(
      await create({
        destination: menu,
        pin: { experimentId: menuTest.id, variantKey: "c" },
      }),
      /no variant C/,
    );
    await refused(
      await create({
        destination: menu,
        pin: { experimentId: "no-such-test", variantKey: "b" },
      }),
      /doesn't exist/,
    );
    await refused(
      await create({ destination: "https://example.org/menu", pin: pinB }),
      /Only a page of this site/,
    );
    const made = await ok<LinkDetail>(
      await create({ key: `card-${suffix}`, destination: menu, pin: pinB }),
      201,
    );
    const linkId = made.link.id;
    assert.deepEqual(made.link.pin, pinB);
    assert.equal(made.link.pinProblem, null);
    const patch = (body: Record<string, unknown>) =>
      call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, body);

    // Same page, other query: the pin stays. Another page: it's dropped.
    const sameSlug = await ok<LinkDetail>(
      await patch({ destination: `${menu}?from=card` }),
    );
    assert.deepEqual(sameSlug.link.pin, pinB);
    const moved = await ok<LinkDetail>(await patch({ destination: other }));
    assert.equal(moved.link.pin, null);
    const back = await ok<LinkDetail>(
      await patch({ destination: menu, pin: pinB }),
    );
    assert.deepEqual(back.link.pin, pinB);

    // Device destinations and rotation arms pin their own pages' variants.
    const devices = await ok<LinkDetail>(
      await patch({ targets: { ios: other }, targetPins: { ios: otherB } }),
    );
    assert.deepEqual(devices.link.targetPins, { ios: otherB });
    // A device with no destination of its own has nothing to pin.
    const noAndroid = await ok<LinkDetail>(
      await patch({ targetPins: { ios: otherB, android: otherB } }),
    );
    assert.deepEqual(noAndroid.link.targetPins, { ios: otherB });
    await refused(
      await patch({ targetPins: { ios: pinB } }),
      /isn't on this page/,
    );
    const iosMoved = await ok<LinkDetail>(
      await patch({ targets: { ios: menu } }),
    );
    assert.deepEqual(iosMoved.link.targetPins, {});
    const rotating = await ok<LinkDetail>(
      await patch({
        targets: {},
        rotation: {
          on: true,
          allocation: "split",
          reward: "conversions",
          weight: 50,
          arms: [
            {
              key: "b",
              destination: other,
              weight: 50,
              pin: { experimentId: otherTest.id, variantKey: "a" },
            },
          ],
        },
      }),
    );
    assert.deepEqual(rotating.link.rotation.arms[0]?.pin, {
      experimentId: otherTest.id,
      variantKey: "a",
    });
    await refused(
      await patch({
        rotation: {
          ...rotating.link.rotation,
          arms: [{ key: "b", destination: other, weight: 50, pin: pinB }],
        },
      }),
      /isn't on this page/,
    );
    await ok(
      await patch({ rotation: { ...rotating.link.rotation, on: false } }),
    );

    // A scheduled change carries its pin, and the link takes it when applied.
    const at = new Date(Date.now() + 2 * 60_000);
    const scheduled = await ok<LinkDetail>(
      await call("POST", `/api/admin/links/${linkId}/swaps`, admin.cookie, {
        at: at.toISOString(),
        destination: other,
        pin: otherB,
      }),
      201,
    );
    assert.deepEqual(scheduled.swaps[0]?.pin, otherB);
    await refused(
      await call("POST", `/api/admin/links/${linkId}/swaps`, admin.cookie, {
        at: at.toISOString(),
        destination: other,
        pin: pinB,
      }),
      /isn't on this page/,
    );
    assert.equal(await links.applySwaps(new Date(at.getTime() + 60_000)), 1);
    const swapped = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${linkId}`, admin.cookie),
    );
    assert.equal(swapped.link.destination, other);
    assert.deepEqual(swapped.link.pin, otherB);
    await ok(await patch({ destination: menu, pin: pinB }));

    // /go/<key> hands the site a signed token naming the link and its pin;
    // a bot gets the page without one.
    const went = await call("GET", `/go/card-${suffix}`);
    assert.equal(went.status, 302);
    const location = new URL(
      went.headers.get("location") ?? "",
      env.APP_ORIGIN,
    );
    assert.equal(location.pathname, menu);
    const token = location.searchParams.get(linkTokenParam) ?? "";
    assert.deepEqual(readLinkToken(token, env.BETTER_AUTH_SECRET), {
      linkId,
      pin: pinB,
    });
    const crawled = await call(
      "GET",
      `/go/card-${suffix}`,
      undefined,
      undefined,
      googlebot,
    );
    assert.equal(
      new URL(
        crawled.headers.get("location") ?? "",
        env.APP_ORIGIN,
      ).searchParams.get(linkTokenParam),
      null,
    );

    // A second link to the same page that leaves the variant to the test.
    const plain = await ok<LinkDetail>(
      await create({ key: `plain-${suffix}`, destination: menu }),
      201,
    );
    const plainToken = sign(plain.link.id, null);

    // 1. New visitor, valid pin, running test: the pinned variant, stored
    // as pinned with the link.
    const pinned = await assign(menuTest.id, { token });
    assert.equal(pinned.assignment?.key, "b");
    const pinnedRow = await row(menuTest.id, pinned.visitor);
    assert.equal(pinnedRow?.pinned, true);
    assert.equal(pinnedRow?.linkId, linkId);
    // Back again, with or without the token: still B, still pinned.
    const again = await assign(menuTest.id, { cookie: pinned.cookie });
    assert.equal(again.assignment?.key, "b");

    // 2. Already assigned: keeps their variant, gains the link if none.
    const before = await assign(menuTest.id);
    const firstKey = before.assignment?.key;
    const later = await assign(menuTest.id, { cookie: before.cookie, token });
    assert.equal(later.assignment?.key, firstKey);
    const laterRow = await row(menuTest.id, before.visitor);
    assert.equal(laterRow?.pinned, false);
    assert.equal(laterRow?.linkId, linkId);
    // ...and a later link doesn't take it over.
    await assign(menuTest.id, { cookie: before.cookie, token: plainToken });
    assert.equal((await row(menuTest.id, before.visitor))?.linkId, linkId);

    // 3. No pin: the test picks, and the link is kept.
    const unpinned: string[] = [];
    for (let i = 0; i < 4; i++) {
      const visit = await assign(menuTest.id, { token: plainToken });
      const found = await row(menuTest.id, visit.visitor);
      assert.equal(found?.pinned, false);
      assert.equal(found?.linkId, plain.link.id);
      unpinned.push(visit.visitor ?? "");
    }
    // A pin for another test doesn't pin this one.
    const elsewhere = await assign(menuTest.id, {
      token: sign(linkId, otherB),
    });
    assert.equal((await row(menuTest.id, elsewhere.visitor))?.pinned, false);

    // A bad or expired token is ignored: assigned as anyone, no link.
    const tampered = `${token.slice(0, -2)}${token.endsWith("AA") ? "BB" : "AA"}`;
    const forged = await assign(menuTest.id, { token: tampered });
    assert.equal((await row(menuTest.id, forged.visitor))?.linkId, null);
    const expired = signLinkToken(
      { linkId, pin: pinB },
      env.BETTER_AUTH_SECRET,
      new Date(Date.now() - 2 * 86_400_000),
    );
    const stale = await assign(menuTest.id, { token: expired });
    const staleRow = await row(menuTest.id, stale.visitor);
    assert.equal(staleRow?.linkId, null);
    assert.equal(staleRow?.pinned, false);

    // A pin whose variant is gone: the page as published, not stored.
    const count = await stored(menuTest.id);
    const gone = await assign(menuTest.id, {
      token: sign(linkId, { experimentId: menuTest.id, variantKey: "c" }),
    });
    assert.equal(gone.assignment?.key, "a");
    assert.equal(await stored(menuTest.id), count);

    // Bots and admins are unchanged: the published page, never stored.
    const bot = await assign(menuTest.id, { token, agent: googlebot });
    assert.equal(bot.assignment?.key, "a");
    await assign(menuTest.id, { token, cookie: admin.cookie });
    assert.equal(await stored(menuTest.id), count);

    // Paused: as anyone, so new visitors see the page as published and a
    // pinned visitor keeps B.
    await experiments.act(menuTest.id, { action: "pause" });
    const whilePaused = await assign(menuTest.id, { token });
    assert.equal(whilePaused.assignment?.key, "a");
    assert.equal(await stored(menuTest.id), count);
    assert.equal(
      (await assign(menuTest.id, { cookie: pinned.cookie, token })).assignment
        ?.key,
      "b",
    );
    await experiments.act(menuTest.id, { action: "resume" });

    // More pinned people, every one converting.
    const pinnedVisitors = [pinned.visitor ?? ""];
    for (let i = 0; i < 3; i++)
      pinnedVisitors.push((await assign(menuTest.id, { token })).visitor ?? "");
    await db
      .update(schema.experimentAssignments)
      .set({ convertedAt: new Date() })
      .where(
        and(
          eq(schema.experimentAssignments.experimentId, menuTest.id),
          inArray(schema.experimentAssignments.visitorId, pinnedVisitors),
        ),
      );

    // Pinned people are left out of results, segments and the winner.
    const total = await stored(menuTest.id);
    const counted = total - pinnedVisitors.length;
    const results = await experiments.results(menuTest.id);
    assert.equal(
      results.variants.reduce((sum, variant) => sum + variant.visitors, 0),
      counted,
    );
    assert.equal(
      results.variants.reduce((sum, variant) => sum + variant.conversions, 0),
      0,
      "pinned conversions don't count for the test",
    );
    assert.equal(results.suggestedWinnerId, null);
    const byDevice = await experiments.segments(menuTest.id, "device");
    assert.equal(
      byDevice.groups.reduce((sum, group) => sum + group.visitors, 0),
      counted,
    );

    // Results by link: each link's people, and those it pinned apart.
    const byLink = await ok<ExperimentLinkResults>(
      await call(
        "GET",
        `/api/admin/experiments/${menuTest.id}/links`,
        admin.cookie,
      ),
    );
    assert.equal(byLink.assignments, total);
    assert.equal(byLink.pinned, pinnedVisitors.length);
    assert.deepEqual(
      byLink.pinnedLinks.map((each) => [
        each.linkId,
        each.variantKey,
        each.visitors,
        each.conversions,
      ]),
      [[linkId, "b", pinnedVisitors.length, pinnedVisitors.length]],
    );
    const plainRow = byLink.links.find((each) => each.linkId === plain.link.id);
    assert.equal(plainRow?.visitors, unpinned.length);
    assert.equal(
      plainRow?.variants.reduce((sum, variant) => sum + variant.visitors, 0),
      unpinned.length,
    );
    // The one already assigned when the pinning link brought them back.
    assert.equal(
      byLink.links.find((each) => each.linkId === linkId)?.visitors,
      2,
      "the earlier visitor, and the one with another test's pin",
    );

    // The link's own page: the test by variant, and the variant it pins.
    const variants = await ok<LinkVariantResults>(
      await call("GET", `/api/admin/links/${linkId}/variants`, admin.cookie),
    );
    const onPage = variants.tests.find(
      (each) => each.experimentId === menuTest.id,
    );
    assert.equal(onPage?.pinned, "b");
    const variantB = onPage?.variants.find((each) => each.key === "b");
    assert.equal(variantB?.pinnedVisitors, pinnedVisitors.length);
    assert.ok((variantB?.visitors ?? 0) >= pinnedVisitors.length);
    const plainVariants = await ok<LinkVariantResults>(
      await call(
        "GET",
        `/api/admin/links/${plain.link.id}/variants`,
        admin.cookie,
      ),
    );
    assert.equal(plainVariants.tests[0]?.pinned, null);
    assert.equal(
      plainVariants.tests[0]?.variants.reduce(
        (sum, each) => sum + each.visitors,
        0,
      ),
      unpinned.length,
    );

    // Agents pick a variant by key; leaving it out moves to the test's pick.
    for (const name of writers)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          enabled: true,
        }),
      );
    const tool = (name: string, input: unknown) =>
      call("POST", `/api/agent/tools/${name}`, admin.cookie, { input });
    const agentMade = await ok<{
      result: {
        id: string;
        variant?: { experimentId: string; variantKey: string };
      };
    }>(
      await tool("create_link", {
        key: `agent-${suffix}`,
        destination: menu,
        variant: "b",
      }),
    );
    assert.deepEqual(agentMade.result.variant, pinB);
    // Tools answer a refusal as a bad request, saying why.
    const noF = await tool("create_link", { destination: menu, variant: "f" });
    assert.equal(noF.status, 400);
    assert.match(
      await noF.text(),
      /variants are a \(Control\), b \(Variant B\)/,
    );
    const agentMoved = await ok<{ result: { variant?: unknown } }>(
      await tool("set_link_destination", {
        link: agentMade.result.id,
        destination: other,
        variant: "a",
      }),
    );
    assert.deepEqual(agentMoved.result.variant, {
      experimentId: otherTest.id,
      variantKey: "a",
    });
    const agentCleared = await ok<{ result: { variant?: unknown } }>(
      await tool("set_link_destination", {
        link: agentMade.result.id,
        destination: other,
      }),
    );
    assert.equal(agentCleared.result.variant, undefined);

    // The test ends: the pin is stale. The link opens the page as
    // published, says so, and still saves; a new pin on it is refused.
    await experiments.act(menuTest.id, {
      action: "complete",
      winnerVariantId: null,
    });
    const ended = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${linkId}`, admin.cookie),
    );
    assert.equal(ended.link.pinProblem, "ended");
    const list = await ok<ShortLinkList>(
      await call("GET", `/api/admin/links?q=card-${suffix}`, admin.cookie),
    );
    assert.equal(
      list.links.find((each) => each.id === linkId)?.pinProblem,
      "ended",
    );
    const retitled = await ok<LinkDetail>(await patch({ title: "Table card" }));
    assert.deepEqual(retitled.link.pin, pinB);
    await ok(await patch({ pin: pinB }));
    await refused(await create({ destination: menu, pin: pinB }), /has ended/);
    // Completed: the page as published, never stored.
    const afterEnd = await stored(menuTest.id);
    assert.equal((await assign(menuTest.id, { token })).assignment?.key, "a");
    assert.equal(await stored(menuTest.id), afterEnd);

    // A draft (or scheduled) test can be pinned ahead of its start; until it
    // starts, the link's people see the page as anyone does.
    const draftTest = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Other, next",
        kind: "page",
        pageId: otherPage,
        goal,
      }),
    );
    const draftPin = { experimentId: draftTest.id, variantKey: "b" };
    await refused(
      await call(
        "PATCH",
        `/api/admin/links/${agentMade.result.id}`,
        admin.cookie,
        {
          destination: other,
          pin: { experimentId: draftTest.id, variantKey: "e" },
        },
      ),
      /no variant E/,
    );
    const ahead = await ok<LinkDetail>(
      await call(
        "PATCH",
        `/api/admin/links/${agentMade.result.id}`,
        admin.cookie,
        {
          destination: other,
          pin: draftPin,
        },
      ),
    );
    assert.deepEqual(ahead.link.pin, draftPin);
    const early = await assign(draftTest.id, {
      token: sign(agentMade.result.id, draftPin),
    });
    assert.equal(early.assignment?.key, "a");
    assert.equal(await stored(draftTest.id), 0);
    // Two tests on the page: an agent names which.
    assert.equal(
      (
        await tool("set_link_destination", {
          link: agentMade.result.id,
          destination: other,
          variant: "b",
        })
      ).status,
      400,
    );
    const named = await ok<{ result: { variant?: unknown } }>(
      await tool("set_link_destination", {
        link: agentMade.result.id,
        destination: other,
        variant: "b",
        experiment: draftTest.id,
      }),
    );
    assert.deepEqual(named.result.variant, draftPin);
    assert.ok(
      (await links.stalePins()).some(
        (each) => each.id === linkId && each.problem === "ended",
      ),
    );

    // The daily check flags it, once per pin.
    const alerted: { key?: string; title: string; url?: string | null }[] = [];
    const check = () =>
      checkLinkHealth(links, {
        probe: async () => ({ status: "ok" }),
        alerts: {
          async enqueue(_event, alert) {
            alerted.push(alert);
          },
        },
      });
    const checked = await check();
    assert.ok(checked.stalePins >= 1);
    const alert = alerted.find(
      (each) =>
        each.url === `/admin/links/${linkId}` &&
        each.key?.startsWith("link.pin:"),
    );
    assert.equal(alert?.key, `link.pin:${linkId}:${menuTest.id}:b`);
    assert.match(alert?.title ?? "", /no longer opens its variant/);
    alerted.length = 0;
    await check();
    assert.ok(
      alerted.some((each) => each.key === alert?.key),
      "the same key each day, so the alert queue sends it once",
    );

    // Leaving it to the test clears the flag.
    const cleared = await ok<LinkDetail>(await patch({ pin: null }));
    assert.equal(cleared.link.pinProblem, null);
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, writers));
    await db
      .delete(schema.shortLinks)
      .where(sql`${schema.shortLinks.key} like ${`%${suffix}%`}`);
    if (users.length)
      await db
        .delete(schema.shortLinks)
        .where(inArray(schema.shortLinks.createdBy, users));
    if (pages.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pages));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
