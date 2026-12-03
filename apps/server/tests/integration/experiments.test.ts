import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type PageContent,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { and, count, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { seeded } from "../../src/modules/experiments/stats.js";

const webhookSecret = "whsec_starter_experiments_test";
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

type Assignment = {
  experimentId: string;
  kind: string;
  variantId: string;
  key: string;
  content: PageContent | null;
  goal: { type: string; value?: string } | null;
};

test("experiments assign visitors, count goals, report and apply winners", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_experiments",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const experiments = createExperiments(db, { random: seeded(20261128) });
  const gateway: BillingGateway = {
    async createCustomer() {
      throw new Error("not used");
    },
    async createCheckout() {
      throw new Error("not used");
    },
    async createPortal() {
      throw new Error("not used");
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    hooks: experiments.hooks,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    experiments,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageIds: string[] = [];
  const orgs: string[] = [];
  const events: string[] = [];
  const ipBase = randomInt(1, 200);
  let signups = 0;

  async function call(
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown; agent?: string | null } = {},
  ) {
    const agent = options.agent === undefined ? browser : options.agent;
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(agent ? { "user-agent": agent } : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  async function ok<T = Record<string, unknown>>(
    response: Response,
    status = 200,
  ): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return (status === 204 ? null : response.json()) as Promise<T>;
  }
  async function account(name: string) {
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
    return { cookie, id: result.user.id as string };
  }
  // Through HTTP, so the exp_vid cookie reaches Better Auth's hooks.
  async function signupWith(name: string, cookie: string) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: `198.51.100.${(ipBase + signups++) % 250}`,
        cookie,
      },
      body: JSON.stringify({
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const session = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(session);
    return { id: result.user.id as string, cookie: session };
  }
  async function assign(
    ids: string[],
    options: {
      cookie?: string;
      agent?: string | null;
      preview?: Record<string, string>;
    } = {},
  ) {
    const response = await call("POST", "/api/experiments/assign", {
      cookie: options.cookie,
      agent: options.agent,
      body: { experimentIds: ids, preview: options.preview },
    });
    const body = await ok<{ assignments: Assignment[] }>(response);
    const set = response.headers.get("set-cookie");
    const visitor = set?.match(/exp_vid=([^;]+)/)?.[1];
    return {
      assignments: body.assignments,
      byId: new Map(body.assignments.map((item) => [item.experimentId, item])),
      setCookie: set,
      cookie: visitor ? `exp_vid=${visitor}` : options.cookie,
    };
  }
  async function stored(experimentId: string) {
    const [row] = await db
      .select({ value: count() })
      .from(schema.experimentAssignments)
      .where(eq(schema.experimentAssignments.experimentId, experimentId));
    return row?.value ?? 0;
  }
  async function newPage(title: string, publish = true) {
    const page = await ok<{ id: string; slug: string; content: PageContent }>(
      await call("POST", "/api/admin/pages", {
        cookie: admin.cookie,
        body: { title, slug: `${title.toLowerCase()}-${suffix}` },
      }),
      201,
    );
    pageIds.push(page.id);
    if (publish)
      await ok(
        await call("POST", `/api/admin/pages/${page.id}/publish`, {
          cookie: admin.cookie,
        }),
      );
    return page;
  }
  async function newExperiment(body: Record<string, unknown>) {
    return ok<{
      id: string;
      status: string;
      variants: {
        id: string;
        key: string;
        name: string;
        weight: number;
        content: PageContent | null;
        changed?: boolean;
      }[];
    }>(
      await call("POST", "/api/admin/experiments", {
        cookie: admin.cookie,
        body,
      }),
      201,
    );
  }
  async function act(id: string, body: Record<string, unknown>, status = 200) {
    return ok<{ status: string; winnerVariantId: string | null }>(
      await call("POST", `/api/admin/experiments/${id}/action`, {
        cookie: admin.cookie,
        body,
      }),
      status,
    );
  }

  const admin = await account("exp-admin");
  try {
    const member = await account("exp-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Members and signed-out requests open nothing admin.
    const landing = await newPage("Landing");
    const checks: [string, string, unknown?][] = [
      ["GET", "/api/admin/experiments"],
      [
        "POST",
        "/api/admin/experiments",
        {
          name: "x",
          kind: "page",
          pageId: landing.id,
          goal: { type: "signup" },
        },
      ],
      ["GET", "/api/admin/experiments/missing"],
      ["PATCH", "/api/admin/experiments/missing", { name: "x" }],
      ["DELETE", "/api/admin/experiments/missing"],
      ["POST", "/api/admin/experiments/missing/action", { action: "start" }],
      ["GET", "/api/admin/experiments/missing/results"],
      ["POST", "/api/admin/experiments/missing/apply"],
      ["POST", "/api/admin/experiments/missing/duplicate"],
      ["GET", "/api/admin/experiments/dashboard"],
      ["GET", "/api/admin/experiments/on-page?slug=landing"],
    ];
    for (const [method, path, body] of checks) {
      assert.equal((await call(method, path, { body })).status, 401, path);
      assert.equal(
        (await call(method, path, { cookie: member.cookie, body })).status,
        403,
        path,
      );
    }
    assert.equal(
      (
        await call("GET", "/api/admin/experiments/missing", {
          cookie: admin.cookie,
        })
      ).status,
      404,
    );

    // A page experiment starts with a control and a copy of the published
    // page; the control never carries a tree.
    const published = await ok<{ content: PageContent }>(
      await call("GET", `/api/admin/pages/${landing.id}`, {
        cookie: admin.cookie,
      }),
    );
    const headline = await newExperiment({
      name: "Headline",
      hypothesis: "A sharper headline gets more clicks",
      kind: "page",
      pageId: landing.id,
      goal: { type: "click", value: "/sign-up" },
    });
    assert.equal(headline.status, "draft");
    assert.deepEqual(
      headline.variants.map((v) => [v.key, v.name, v.weight]),
      [
        ["a", "Control", 50],
        ["b", "Variant B", 50],
      ],
    );
    assert.equal(headline.variants[0]?.content, null);
    assert.deepEqual(headline.variants[1]?.content, published.content);
    // B is still the page, so there is nothing to test yet; the control
    // isn't compared.
    assert.equal(headline.variants[1]?.changed, false);
    assert.equal(headline.variants[0]?.changed, undefined);

    // An unpublished page's variant starts from its draft, and can't start.
    const drafty = await newPage("Drafty", false);
    const early = await newExperiment({
      name: "Too early",
      kind: "page",
      pageId: drafty.id,
      goal: { type: "signup" },
    });
    assert.deepEqual(early.variants[1]?.content, drafty.content);
    await act(early.id, { action: "start" }, 409);

    // Variants change while it's a draft: a new headline for B.
    const variantContent = structuredClone(published.content);
    (variantContent.heading as { props: Record<string, unknown> }).props = {
      text: "Ship it today",
      level: 1,
    };
    const edited = await ok<{
      variants: { id: string; content: unknown; changed?: boolean }[];
    }>(
      await call("PATCH", `/api/admin/experiments/${headline.id}`, {
        cookie: admin.cookie,
        body: {
          variants: [
            { ...headline.variants[0], content: undefined },
            { ...headline.variants[1], content: variantContent },
          ],
        },
      }),
    );
    assert.equal(edited.variants[0]?.id, headline.variants[0]?.id);
    assert.deepEqual(edited.variants[1]?.content, variantContent);
    assert.equal(edited.variants[1]?.changed, true);

    // A duplicate is a new draft with the same page, goal and variants.
    const copy = await ok<{
      id: string;
      name: string;
      status: string;
      pageId: string;
      goal: unknown;
      hypothesis: string;
      visitors: number;
      variants: {
        id: string;
        key: string;
        name: string;
        weight: number;
        content: unknown;
        changed?: boolean;
      }[];
    }>(
      await call("POST", `/api/admin/experiments/${headline.id}/duplicate`, {
        cookie: admin.cookie,
      }),
      201,
    );
    assert.notEqual(copy.id, headline.id);
    assert.equal(copy.name, "Headline (copy)");
    assert.equal(copy.status, "draft");
    assert.equal(copy.pageId, landing.id);
    assert.equal(copy.hypothesis, "A sharper headline gets more clicks");
    assert.deepEqual(copy.goal, { type: "click", value: "/sign-up" });
    assert.equal(copy.visitors, 0);
    assert.deepEqual(
      copy.variants.map((v) => [v.key, v.name, v.weight, v.changed]),
      [
        ["a", "Control", 50, undefined],
        ["b", "Variant B", 50, true],
      ],
    );
    assert.deepEqual(copy.variants[1]?.content, variantContent);
    assert.ok(
      copy.variants.every(
        (v) => !edited.variants.some((original) => original.id === v.id),
      ),
      "the copy's variants are new rows",
    );
    assert.equal(
      (
        await call("DELETE", `/api/admin/experiments/${copy.id}`, {
          cookie: admin.cookie,
        })
      ).status,
      204,
    );
    assert.equal(
      (
        await call("PATCH", `/api/admin/experiments/${headline.id}`, {
          cookie: admin.cookie,
          body: {
            variants: [
              { key: "a", name: "A", weight: 60 },
              { key: "b", name: "B", weight: 60 },
            ],
          },
        })
      ).status,
      400,
    );

    // A test on another page sends everyone to B.
    const second = await newPage("Second");
    const allB = await newExperiment({
      name: "All B",
      kind: "page",
      pageId: second.id,
      goal: { type: "visit", value: "/pricing" },
    });
    await ok(
      await call("PATCH", `/api/admin/experiments/${allB.id}`, {
        cookie: admin.cookie,
        body: {
          variants: allB.variants.map((v, i) => ({
            id: v.id,
            key: v.key,
            name: v.name,
            weight: i === 0 ? 0 : 100,
          })),
        },
      }),
    );

    assert.equal(
      (await act(headline.id, { action: "start" })).status,
      "running",
    );
    await act(allB.id, { action: "start" });
    await act(headline.id, { action: "start" }, 409);
    // One started page test per page.
    const rival = await newExperiment({
      name: "Rival",
      kind: "page",
      pageId: landing.id,
      goal: { type: "signup" },
    });
    const refused = await call(
      "POST",
      `/api/admin/experiments/${rival.id}/action`,
      { cookie: admin.cookie, body: { action: "start" } },
    );
    assert.equal(refused.status, 409);
    assert.match(
      ((await refused.json()) as { error: { message: string } }).error.message,
      /Another page test/,
    );

    // A variant's tree saves on its own while the test is a draft.
    const variantUrl = (experimentId: string, variantId?: string) =>
      `/api/admin/experiments/${experimentId}/variants/${variantId}/content`;
    const saved = await ok<{ variants: { content: PageContent | null }[] }>(
      await call("PUT", variantUrl(early.id, early.variants[1]?.id), {
        cookie: admin.cookie,
        body: { content: variantContent },
      }),
    );
    assert.deepEqual(saved.variants[1]?.content, variantContent);
    for (const [url, body, status] of [
      [
        variantUrl(early.id, early.variants[0]?.id),
        { content: variantContent },
        400,
      ],
      [variantUrl(early.id, "missing"), { content: variantContent }, 404],
      [
        variantUrl(early.id, early.variants[1]?.id),
        { content: { nope: {} } },
        400,
      ],
      [
        variantUrl(headline.id, headline.variants[1]?.id),
        { content: variantContent },
        409,
      ],
    ] as const) {
      assert.equal(
        (await call("PUT", url, { cookie: admin.cookie, body })).status,
        status,
        url,
      );
      assert.equal(
        (await call("PUT", url, { cookie: member.cookie, body })).status,
        403,
      );
    }

    // A variant remembers the page it was copied from: its own edits read
    // as words, and a page changed since is flagged until it catches up.
    type Tracked = {
      variants: {
        id: string;
        content: PageContent | null;
        changed?: boolean;
        stale?: boolean;
        changeCount?: number;
        changes?: Record<string, string>[];
      }[];
    };
    const tracked = await newPage("Tracked");
    const trackedTest = await newExperiment({
      name: "Catch up",
      kind: "page",
      pageId: tracked.id,
      goal: { type: "signup" },
    });
    const trackedB = trackedTest.variants[1]?.id;
    const readTracked = async () =>
      (
        await ok<Tracked>(
          await call("GET", `/api/admin/experiments/${trackedTest.id}`, {
            cookie: admin.cookie,
          }),
        )
      ).variants[1];
    const fresh = await readTracked();
    assert.equal(fresh?.changed, false);
    assert.equal(fresh?.stale, false);
    assert.deepEqual(fresh?.changes, []);
    const withText = (
      content: PageContent,
      node: "heading" | "intro",
      text: string,
    ) => {
      const next = structuredClone(content);
      const target = next[node] as { props: Record<string, unknown> };
      target.props = { ...target.props, text };
      return next;
    };
    const ownEdit = withText(
      fresh?.content as PageContent,
      "heading",
      "Ship it today",
    );
    await ok(
      await call("PUT", variantUrl(trackedTest.id, trackedB), {
        cookie: admin.cookie,
        body: { content: ownEdit },
      }),
    );
    const edited1 = await readTracked();
    assert.equal(edited1?.changed, true);
    assert.equal(edited1?.changeCount, 1);
    assert.deepEqual(edited1?.changes, [
      {
        kind: "edited",
        block: "Text",
        field: "Text",
        from: "Tracked",
        to: "Ship it today",
      },
    ]);
    // The page moves on: B is behind, though its own edits haven't changed.
    const publishTracked = async (content: PageContent) => {
      await ok(
        await call("PATCH", `/api/admin/pages/${tracked.id}`, {
          cookie: admin.cookie,
          body: { content },
        }),
      );
      await ok(
        await call("POST", `/api/admin/pages/${tracked.id}/publish`, {
          cookie: admin.cookie,
        }),
      );
    };
    const pageNow = withText(
      fresh?.content as PageContent,
      "intro",
      "For teams who ship weekly.",
    );
    await publishTracked(pageNow);
    const behind = await readTracked();
    assert.equal(behind?.stale, true);
    assert.equal(behind?.changeCount, 1);
    const rebaseUrl = (variantId?: string, experimentId = trackedTest.id) =>
      `/api/admin/experiments/${experimentId}/variants/${variantId}/rebase`;
    // Catching up brings in the page's change and keeps B's own.
    type Rebased = { experiment: Tracked; conflicts: number };
    const merged = await ok<Rebased>(
      await call("POST", rebaseUrl(trackedB), {
        cookie: admin.cookie,
        body: { keepChanges: true },
      }),
    );
    assert.equal(merged.conflicts, 0);
    const caughtUp = merged.experiment.variants[1];
    assert.equal(caughtUp?.stale, false);
    assert.equal(caughtUp?.changeCount, 1);
    assert.deepEqual(
      caughtUp?.content,
      withText(pageNow, "heading", "Ship it today"),
    );
    // A clash keeps B's version and is counted.
    const clashing = withText(pageNow, "heading", "Tracked, rewritten");
    await publishTracked(clashing);
    const clashed = await ok<Rebased>(
      await call("POST", rebaseUrl(trackedB), {
        cookie: admin.cookie,
        body: { keepChanges: true },
      }),
    );
    assert.equal(clashed.conflicts, 1);
    assert.deepEqual(
      clashed.experiment.variants[1]?.content,
      withText(clashing, "heading", "Ship it today"),
    );
    // Starting over makes B the page as it is now.
    await publishTracked(withText(clashing, "intro", "Again."));
    const reset = await ok<Rebased>(
      await call("POST", rebaseUrl(trackedB), {
        cookie: admin.cookie,
        body: { keepChanges: false },
      }),
    );
    assert.equal(reset.conflicts, 0);
    assert.deepEqual(
      reset.experiment.variants[1]?.content,
      withText(clashing, "intro", "Again."),
    );
    assert.equal(reset.experiment.variants[1]?.changed, false);
    assert.equal(reset.experiment.variants[1]?.stale, false);
    for (const [url, status] of [
      [rebaseUrl(trackedTest.variants[0]?.id), 400],
      [rebaseUrl("missing"), 404],
      [rebaseUrl(headline.variants[1]?.id, headline.id), 409],
    ] as const)
      assert.equal(
        (
          await call("POST", url, {
            cookie: admin.cookie,
            body: { keepChanges: true },
          })
        ).status,
        status,
        url,
      );
    assert.equal(
      (
        await call("POST", rebaseUrl(trackedB), {
          cookie: member.cookie,
          body: { keepChanges: true },
        })
      ).status,
      403,
    );
    assert.equal(
      (await call("POST", rebaseUrl(trackedB), { body: { keepChanges: true } }))
        .status,
      401,
    );

    // Running: variants, goal and allocation are locked; the name isn't.
    for (const body of [
      {
        variants: [
          { key: "a", name: "A", weight: 50 },
          { key: "b", name: "B", weight: 50 },
        ],
      },
      { goal: { type: "signup" } },
      { allocation: "bandit" },
    ])
      assert.equal(
        (
          await call("PATCH", `/api/admin/experiments/${headline.id}`, {
            cookie: admin.cookie,
            body,
          })
        ).status,
        409,
        JSON.stringify(body),
      );
    await ok(
      await call("PATCH", `/api/admin/experiments/${headline.id}`, {
        cookie: admin.cookie,
        body: { name: "Headline test" },
      }),
    );
    assert.equal(
      (
        await call("DELETE", `/api/admin/experiments/${headline.id}`, {
          cookie: admin.cookie,
        })
      ).status,
      409,
    );

    // The public page lists its running experiments, ids only, cacheable.
    const site = await call("GET", `/api/pages?path=/${landing.slug}`);
    const siteBody = await ok<{ experiments: string[] }>(site);
    assert.deepEqual(siteBody.experiments, [headline.id]);
    assert.equal(site.headers.get("cache-control"), "public, max-age=60");

    // A visitor gets a cookie and the same variants every time.
    const first = await assign([headline.id, allB.id, "unknown-id"]);
    assert.match(first.setCookie ?? "", /HttpOnly/i);
    assert.match(first.setCookie ?? "", /SameSite=Lax/i);
    assert.match(first.setCookie ?? "", /Path=\//);
    assert.match(first.setCookie ?? "", /Max-Age=31536000/);
    assert.equal(first.assignments.length, 2);
    const mine = first.byId.get(headline.id);
    assert.deepEqual(mine?.goal, { type: "click", value: "/sign-up" });
    assert.equal(first.byId.get(allB.id)?.key, "b");
    assert.ok(first.byId.get(allB.id)?.content?.ROOT);
    for (let i = 0; i < 4; i++) {
      const again = await assign([headline.id], { cookie: first.cookie });
      assert.equal(again.setCookie, null);
      assert.equal(again.byId.get(headline.id)?.variantId, mine?.variantId);
    }
    if (mine?.key === "a") assert.equal(mine.content, null);
    else assert.equal(mine?.content?.heading?.props.text, "Ship it today");
    // New visitors are split, and the 0/100 test always shows B.
    const keys = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const visit = await assign([headline.id, allB.id]);
      keys.add(visit.byId.get(headline.id)?.key as string);
      assert.equal(visit.byId.get(allB.id)?.key, "b");
    }
    assert.deepEqual([...keys].sort(), ["a", "b"]);
    assert.equal(await stored(headline.id), 21);
    assert.equal(await stored(allB.id), 21);

    // Bots see the control, get no cookie and aren't stored.
    for (const agent of [null, "Googlebot/2.1 (+http://www.google.com/bot)"]) {
      const bot = await assign([headline.id], { agent });
      assert.equal(bot.byId.get(headline.id)?.key, "a");
      assert.equal(bot.byId.get(headline.id)?.goal, null);
      assert.equal(bot.setCookie, null);
    }
    // Admins aren't stored and can preview any variant.
    const adminView = await assign([headline.id], { cookie: admin.cookie });
    assert.equal(adminView.byId.get(headline.id)?.key, "a");
    const preview = await assign([headline.id, allB.id], {
      cookie: admin.cookie,
      preview: { [headline.id]: "b" },
    });
    assert.equal(preview.byId.get(headline.id)?.key, "b");
    assert.equal(preview.byId.get(headline.id)?.goal, null);
    assert.ok(preview.byId.get(headline.id)?.content?.ROOT);
    assert.equal(preview.byId.get(allB.id)?.key, "a");
    // A member's preview is ignored.
    const memberView = await assign([allB.id], {
      cookie: member.cookie,
      preview: { [allB.id]: "a" },
    });
    assert.equal(memberView.byId.get(allB.id)?.key, "b");
    assert.equal(await stored(headline.id), 21);
    assert.equal(await stored(allB.id), 22);
    // The read-only demo anyone opens from a feature page (PRD 106) is a
    // signed-out visitor on the site: assigned and stored with no account.
    // Only while it previews a variant, as the admin panel's links do,
    // does it see what an admin sees, and isn't stored.
    const demo = await account("exp-demo");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, demo.id));
    const demoPreview = await assign([headline.id], {
      cookie: demo.cookie,
      preview: { [headline.id]: "b" },
    });
    assert.equal(demoPreview.byId.get(headline.id)?.key, "b");
    assert.equal(demoPreview.byId.get(headline.id)?.goal, null);
    assert.equal(await stored(headline.id), 21);
    const demoView = await assign([allB.id], { cookie: demo.cookie });
    assert.equal(demoView.byId.get(allB.id)?.key, "b");
    assert.ok(demoView.byId.get(allB.id)?.goal);
    assert.equal(await stored(allB.id), 23);
    const [demoRow] = await db
      .select({ userId: schema.experimentAssignments.userId })
      .from(schema.experimentAssignments)
      .where(
        eq(
          schema.experimentAssignments.visitorId,
          demoView.cookie?.split("=")[1] ?? "",
        ),
      );
    assert.equal(demoRow?.userId, null);

    // One conversion per visitor, only after assignment.
    const convert = async (experimentId: string, cookie?: string) =>
      (
        await ok<{ counted: boolean }>(
          await call("POST", "/api/experiments/convert", {
            cookie,
            body: { experimentId },
          }),
        )
      ).counted;
    assert.equal(await convert(headline.id, first.cookie), true);
    assert.equal(await convert(headline.id, first.cookie), false);
    assert.equal(await convert("unknown-id", first.cookie), false);
    assert.equal(await convert(headline.id), false);
    const stranger = await assign([]);
    assert.equal(await convert(headline.id, stranger.cookie), false);
    assert.equal(await convert(headline.id, admin.cookie), false);
    assert.equal(
      await convert(allB.id, `${demo.cookie}; ${demoView.cookie}`),
      true,
    );

    // Results: totals per variant and a daily series.
    const results = await ok<{
      variants: {
        variantId: string;
        key: string;
        visitors: number;
        conversions: number;
        rate: number;
        uplift: number | null;
        best: number;
        share: number;
      }[];
      daily: {
        date: string;
        variantId: string;
        visitors: number;
        conversions: number;
      }[];
      suggestedWinnerId: string | null;
    }>(
      await call("GET", `/api/admin/experiments/${headline.id}/results`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(
      results.variants.map((v) => v.key),
      ["a", "b"],
    );
    assert.equal(
      results.variants.reduce((sum, v) => sum + v.visitors, 0),
      21,
    );
    assert.equal(
      results.variants.find((v) => v.variantId === mine?.variantId)
        ?.conversions,
      1,
    );
    assert.equal(results.variants[0]?.uplift === null, true);
    assert.deepEqual(
      results.variants.map((v) => v.share),
      [0.5, 0.5],
    );
    assert.equal(results.suggestedWinnerId, null);
    const today = new Date().toISOString().slice(0, 10);
    assert.ok(results.daily.every((day) => day.date === today));
    assert.equal(
      results.daily.reduce((sum, day) => sum + day.visitors, 0),
      21,
    );
    assert.equal(
      results.daily.reduce((sum, day) => sum + day.conversions, 0),
      1,
    );
    const listed = await ok<{
      experiments: { id: string; visitors: number; conversions: number }[];
    }>(
      await call("GET", `/api/admin/experiments?pageId=${landing.id}`, {
        cookie: admin.cookie,
      }),
    );
    const summary = listed.experiments.find((e) => e.id === headline.id);
    assert.equal(summary?.visitors, 21);
    assert.equal(summary?.conversions, 1);

    // The dashboard agrees with the results and fills in empty days.
    type Insight = {
      id: string;
      status: string;
      visitors: number;
      conversions: number;
      leader: { variantId: string; uplift: number | null } | null;
      suggestedWinnerId: string | null;
      progress: number;
      srmPValue: number | null;
      flags: string[];
      trend: number[];
    };
    type Dashboard = {
      days: string[];
      activity: { date: string; visitors: number; conversions: number }[];
      counts: Record<string, number>;
      record: { completed: number; shipped: number };
      experiments: Insight[];
    };
    const board = await ok<Dashboard>(
      await call("GET", "/api/admin/experiments/dashboard", {
        cookie: admin.cookie,
      }),
    );
    assert.equal(board.days.length, 30);
    assert.equal(board.days.at(-1), today);
    assert.equal(board.activity.length, 30);
    assert.ok((board.activity.at(-1)?.visitors ?? 0) >= 21);
    assert.ok(board.activity.slice(0, -1).every((day) => day.visitors >= 0));
    const running = board.experiments.find((e) => e.id === headline.id);
    assert.ok(running);
    assert.equal(running.visitors, 21);
    assert.equal(running.conversions, 1);
    assert.equal(running.trend.length, 30);
    assert.equal(running.trend.at(-1), 21);
    assert.equal(running.suggestedWinnerId, null);
    assert.deepEqual(running.flags, []);
    assert.ok(running.progress > 0 && running.progress < 1);
    // Fewer than 200 visitors: the split isn't checked yet.
    assert.equal(running.srmPValue, null);
    assert.equal(
      running.leader?.variantId,
      [...results.variants].sort((a, b) => b.best - a.best)[0]?.variantId,
    );

    // Pausing stops new assignments but keeps returning visitors' variants;
    // the page still lists it. Completing shows the winner, unstored.
    await act(allB.id, { action: "pause" });
    assert.deepEqual(
      (
        await ok<{ experiments: string[] }>(
          await call("GET", `/api/pages?path=/${second.slug}`),
        )
      ).experiments,
      [allB.id],
    );
    const returning = await assign([allB.id], { cookie: first.cookie });
    assert.equal(returning.byId.get(allB.id)?.key, "b");
    assert.equal(returning.byId.get(allB.id)?.goal, null);
    const paused = await assign([allB.id]);
    assert.equal(paused.byId.get(allB.id)?.key, "a");
    assert.equal(paused.byId.get(allB.id)?.goal, null);
    assert.equal(await stored(allB.id), 23);
    await act(allB.id, { action: "resume" });
    await act(allB.id, { action: "resume" }, 409);
    await act(
      headline.id,
      { action: "complete", winnerVariantId: allB.variants[1]?.id },
      400,
    );
    const winnerB = headline.variants[1]?.id as string;
    const completed = await act(headline.id, {
      action: "complete",
      winnerVariantId: winnerB,
    });
    assert.equal(completed.status, "completed");
    assert.equal(completed.winnerVariantId, winnerB);
    const after = await assign([headline.id]);
    assert.equal(after.byId.get(headline.id)?.key, "b");
    assert.equal(after.byId.get(headline.id)?.goal, null);
    assert.equal(await stored(headline.id), 21);
    assert.equal(await convert(headline.id, first.cookie), false);

    // A completed test shows its winner and counts towards the record. A
    // month on, a running test with no winner is flagged, and drafts idle.
    const finished = await ok<Dashboard>(
      await call("GET", "/api/admin/experiments/dashboard", {
        cookie: admin.cookie,
      }),
    );
    const called = finished.experiments.find((e) => e.id === headline.id);
    assert.equal(called?.status, "completed");
    assert.equal(called?.leader?.variantId, winnerB);
    assert.deepEqual(called?.flags, []);
    assert.ok(finished.record.completed >= 1);
    assert.ok(finished.record.shipped >= 1);
    const later = await createExperiments(db, {
      random: seeded(1),
      now: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    }).dashboard();
    assert.deepEqual(later.experiments.find((e) => e.id === allB.id)?.flags, [
      "stale",
    ]);
    assert.deepEqual(
      later.experiments.find((e) => e.id === headline.id)?.flags,
      [],
    );
    const drafts = later.experiments.filter(
      (e) => e.status === "draft" && pageIds.includes(e.pageId),
    );
    assert.ok(drafts.length > 0);
    assert.ok(drafts.every((e) => e.flags.includes("idle")));

    // Applying a page winner writes its tree into the draft.
    await ok(
      await call("POST", `/api/admin/experiments/${early.id}/apply`, {
        cookie: admin.cookie,
      }),
      409,
    );
    const before = await ok<{ updatedAt: string }>(
      await call("GET", `/api/admin/pages/${landing.id}`, {
        cookie: admin.cookie,
      }),
    );
    const applied = await ok<{ pageId: string; pageSlug: string }>(
      await call("POST", `/api/admin/experiments/${headline.id}/apply`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(applied, { pageId: landing.id, pageSlug: landing.slug });
    const afterApply = await ok<{
      content: PageContent;
      hasUnpublishedChanges: boolean;
      updatedAt: string;
    }>(
      await call("GET", `/api/admin/pages/${landing.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(afterApply.content, variantContent);
    assert.equal(afterApply.hasUnpublishedChanges, true);
    assert.ok(afterApply.updatedAt > before.updatedAt);
    assert.equal(
      (
        await ok<{ page: { content: PageContent } }>(
          await call("GET", `/api/pages?path=/${landing.slug}`),
        )
      ).page.content.heading?.props.text,
      "Landing",
    );

    // Promoting names the variant. An unknown one is a 404, a bad body a
    // 400, and a running test has to be completed first. A page test's
    // control is the page itself, so promoting it writes nothing.
    const promote = (id: string, body: unknown) =>
      call("POST", `/api/admin/experiments/${id}/apply`, {
        cookie: admin.cookie,
        body,
      });
    await ok(await promote(headline.id, { variantId: "nope" }), 404);
    await ok(await promote(headline.id, { variantId: 5 }), 400);
    await ok(await promote(headline.id, { winner: "b" }), 400);
    await ok(await promote(allB.id, { variantId: allB.variants[1]?.id }), 409);
    await ok(
      await promote(headline.id, { variantId: headline.variants[0]?.id }),
    );
    const keptControl = await ok<{ content: PageContent; updatedAt: string }>(
      await call("GET", `/api/admin/pages/${landing.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(keptControl.content, variantContent);
    assert.equal(keptControl.updatedAt, afterApply.updatedAt);
    // Promote and publish: visitors get B's headline.
    await ok(await promote(headline.id, { variantId: winnerB }));
    await ok(
      await call("POST", `/api/admin/pages/${landing.id}/publish`, {
        cookie: admin.cookie,
      }),
    );
    assert.equal(
      (
        await ok<{ page: { content: PageContent } }>(
          await call("GET", `/api/pages?path=/${landing.slug}`),
        )
      ).page.content.heading?.props.text,
      "Ship it today",
    );

    // A block experiment: a Split test block on another page, with a
    // sign-up goal counted from the cookie when the account is made.
    const blockPage = await newPage("Blocks", false);
    const block = await newExperiment({
      name: "Intro copy",
      kind: "block",
      pageId: blockPage.id,
      goal: { type: "signup" },
    });
    assert.deepEqual(
      block.variants.map((v) => v.content),
      [null, null],
    );
    // Written variants (PRD 52) arrive as named arms, split evenly.
    const written = await newExperiment({
      name: "Written intro copy",
      kind: "block",
      pageId: blockPage.id,
      goal: { type: "signup" },
      arms: ["Price first", "Shorter", "Proof"],
    });
    assert.deepEqual(
      written.variants.map(({ key, name, weight }) => [key, name, weight]),
      [
        ["a", "Control", 25],
        ["b", "Price first", 25],
        ["c", "Shorter", 25],
        ["d", "Proof", 25],
      ],
    );
    // The live site's preview bar lists a page's unfinished tests (PRD 84),
    // newest first, with a page test's variant trees and no block arms.
    type OnPage = {
      experiments: {
        id: string;
        name: string;
        kind: string;
        status: string;
        variants: { key: string; name: string; content: unknown }[];
      }[];
    };
    const onPage = async (slug: string) => {
      const response = await call(
        "GET",
        `/api/admin/experiments/on-page?slug=${slug}`,
        { cookie: admin.cookie },
      );
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      return (await ok<OnPage>(response)).experiments;
    };
    const ours = new Set([block.id, written.id, headline.id]);
    assert.deepEqual(
      (await onPage(blockPage.slug))
        .filter((item) => ours.has(item.id))
        .map(({ id, kind, status, variants }) => ({
          id,
          kind,
          status,
          variants: variants.map((v) => [v.key, v.name, v.content]),
        })),
      [
        {
          id: written.id,
          kind: "block",
          status: "draft",
          variants: [
            ["a", "Control", null],
            ["b", "Price first", null],
            ["c", "Shorter", null],
            ["d", "Proof", null],
          ],
        },
        {
          id: block.id,
          kind: "block",
          status: "draft",
          variants: [
            ["a", "Control", null],
            ["b", "Variant B", null],
          ],
        },
      ],
    );
    // A finished test is left out; a page test's control has no tree.
    const landingTests = await onPage(landing.slug);
    assert.ok(!landingTests.some((item) => item.id === headline.id));
    const draftRival = landingTests.find((item) => item.id === rival.id);
    assert.equal(draftRival?.status, "draft");
    assert.equal(draftRival?.variants[0]?.content, null);
    assert.deepEqual(
      draftRival?.variants[1]?.content,
      rival.variants[1]?.content,
    );
    assert.ok(draftRival?.variants[1]?.content);
    assert.equal(
      (
        await call(
          "GET",
          "/api/admin/experiments/on-page?slug=Not%20a%20slug",
          {
            cookie: admin.cookie,
          },
        )
      ).status,
      400,
    );
    const pageArms = await call("POST", "/api/admin/experiments", {
      cookie: admin.cookie,
      body: {
        name: "Arms on a page test",
        kind: "page",
        pageId: blockPage.id,
        goal: { type: "signup" },
        arms: ["Nope"],
      },
    });
    assert.equal(pageArms.status, 400);
    assert.ok(
      (
        await call("DELETE", `/api/admin/experiments/${written.id}`, {
          cookie: admin.cookie,
        })
      ).ok,
    );
    // It can't start until the published page holds every arm.
    await ok(
      await call("POST", `/api/admin/pages/${blockPage.id}/publish`, {
        cookie: admin.cookie,
      }),
    );
    const armless = await call(
      "POST",
      `/api/admin/experiments/${block.id}/action`,
      { cookie: admin.cookie, body: { action: "start" } },
    );
    assert.equal(armless.status, 409);
    assert.match(
      ((await armless.json()) as { error: { message: string } }).error.message,
      /Add every variant's arm/,
    );
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/experiments/${block.id}/variants/${block.variants[1]?.id}/content`,
          { cookie: admin.cookie, body: { content: blockPage.content } },
        )
      ).status,
      400,
    );
    const content = structuredClone(blockPage.content);
    const base = content.intro as PageContent[string];
    content.hero = {
      ...(content.hero as PageContent[string]),
      nodes: ["heading", "split", "cta"],
    };
    content.split = {
      ...base,
      type: { resolvedName: "SplitTest" },
      props: { experimentId: block.id },
      nodes: [],
      linkedNodes: { "arm-a": "armA", "arm-b": "armB" },
      parent: "hero",
    };
    content.armA = {
      ...base,
      type: { resolvedName: "SplitArm" },
      isCanvas: true,
      props: { variantKey: "a" },
      nodes: ["intro"],
      parent: "split",
    };
    content.armB = {
      ...base,
      type: { resolvedName: "SplitArm" },
      isCanvas: true,
      props: { variantKey: "b" },
      nodes: ["introB"],
      parent: "split",
    };
    content.intro = { ...base, parent: "armA" };
    content.introB = {
      ...base,
      props: { text: "Made for teams that ship" },
      parent: "armB",
    };
    await ok(
      await call("PATCH", `/api/admin/pages/${blockPage.id}`, {
        cookie: admin.cookie,
        body: { content },
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${blockPage.id}/publish`, {
        cookie: admin.cookie,
      }),
    );
    await act(block.id, { action: "start" });
    assert.deepEqual(
      (
        await ok<{ experiments: string[] }>(
          await call("GET", `/api/pages?path=/${blockPage.slug}`),
        )
      ).experiments,
      [block.id],
    );
    const reader = await assign([block.id]);
    const arm = reader.byId.get(block.id);
    assert.equal(arm?.kind, "block");
    assert.equal(arm?.content, null);
    assert.equal(arm?.goal, null);
    assert.equal(
      await convert(block.id, reader.cookie),
      false,
      "server goals are not reported by the browser",
    );
    const reader2 = await signupWith("exp-reader", reader.cookie as string);
    const [linked] = await db
      .select()
      .from(schema.experimentAssignments)
      .where(eq(schema.experimentAssignments.experimentId, block.id));
    assert.equal(linked?.userId, reader2.id);
    assert.ok(linked?.convertedAt);

    // The subscribe goal: a member's first invoice credits their visit.
    const plans = await newExperiment({
      name: "Plans",
      kind: "page",
      pageId: blockPage.id,
      goal: { type: "subscribe" },
    });
    await act(plans.id, { action: "start" });
    // The buyer already has an account and visits signed in.
    const buyer = await account("exp-buyer");
    await assign([plans.id], { cookie: buyer.cookie });
    const org = await ok<{ id: string }>(
      await call("POST", "/api/auth/organization/create", {
        cookie: buyer.cookie,
        body: { name: "Buyers", slug: `buyers-${suffix}` },
      }),
    );
    orgs.push(org.id);
    const assignmentOf = async (experimentId: string, userId: string) => {
      const [row] = await db
        .select()
        .from(schema.experimentAssignments)
        .where(
          and(
            eq(schema.experimentAssignments.experimentId, experimentId),
            eq(schema.experimentAssignments.userId, userId),
          ),
        );
      return row;
    };
    assert.equal((await assignmentOf(plans.id, buyer.id))?.convertedAt, null);
    const fixture = (name: string) =>
      JSON.parse(
        readFileSync(
          new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
          "utf8",
        ).replaceAll("{{suffix}}", `exp_${suffix}`),
      );
    async function deliverInvoice(key: string, reason: string, amount: number) {
      const event = fixture("invoice.paid");
      event.id = `evt_exp_${key}_${suffix}`;
      event.data.object.id = `in_exp_${key}_${suffix}`;
      event.data.object.billing_reason = reason;
      for (const field of ["amount_due", "amount_paid", "subtotal", "total"])
        event.data.object[field] = amount;
      event.data.object.customer = `cus_exp_${suffix}`;
      event.data.object.parent.subscription_details.metadata.organizationId =
        org.id;
      event.data.object.parent.subscription_details.metadata.userId = buyer.id;
      events.push(event.id);
      const payload = JSON.stringify(event);
      await ok(
        await app.request("/api/billing/webhook", {
          method: "POST",
          headers: { "stripe-signature": sign(payload) },
          body: payload,
        }),
      );
    }
    // A trial starts with an invoice for nothing; the first charge counts.
    await deliverInvoice("trial", "subscription_create", 0);
    assert.equal((await assignmentOf(plans.id, buyer.id))?.convertedAt, null);
    await deliverInvoice("charge", "subscription_cycle", 1900);
    const credited = await assignmentOf(plans.id, buyer.id);
    assert.ok(credited?.convertedAt);
    await deliverInvoice("renewal", "subscription_cycle", 1900);
    assert.deepEqual(
      (await assignmentOf(plans.id, buyer.id))?.convertedAt,
      credited.convertedAt,
    );

    // Signing in links the browser's earlier, anonymous assignments.
    await assign([plans.id], { cookie: `${first.cookie}; ${member.cookie}` });
    const firstVisitor = first.cookie?.slice("exp_vid=".length);
    assert.equal(
      (await assignmentOf(headline.id, member.id))?.visitorId,
      firstVisitor,
    );
    assert.equal(
      (await assignmentOf(plans.id, member.id))?.visitorId,
      firstVisitor,
    );

    // Applying a block winner puts its arm where the block was.
    await act(block.id, {
      action: "complete",
      winnerVariantId: block.variants[1]?.id,
    });
    await ok(
      await call("POST", `/api/admin/experiments/${block.id}/apply`, {
        cookie: admin.cookie,
      }),
    );
    const blockDraft = await ok<{ content: PageContent }>(
      await call("GET", `/api/admin/pages/${blockPage.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(blockDraft.content.hero?.nodes, [
      "heading",
      "introB",
      "cta",
    ]);
    assert.equal(blockDraft.content.introB?.parent, "hero");
    for (const gone of ["split", "armA", "armB", "intro"])
      assert.equal(blockDraft.content[gone], undefined, gone);
    // Applying again finds no block to replace.
    assert.equal(
      (
        await call("POST", `/api/admin/experiments/${block.id}/apply`, {
          cookie: admin.cookie,
        })
      ).status,
      409,
    );

    // Completed and draft tests can be deleted, with their results.
    await ok(
      await call("DELETE", `/api/admin/experiments/${headline.id}`, {
        cookie: admin.cookie,
      }),
      204,
    );
    await ok(
      await call("DELETE", `/api/admin/experiments/${early.id}`, {
        cookie: admin.cookie,
      }),
      204,
    );
    assert.equal(await stored(headline.id), 0);
    assert.deepEqual(
      (
        await ok<{ experiments: string[] }>(
          await call("GET", `/api/pages?path=/${landing.slug}`),
        )
      ).experiments,
      [],
    );

    // Templates: a page test whose Variant B already carries the change,
    // built from the published page. A button test counts its clicks.
    const hero = await newPage("Templated", false);
    const homeTemplate = siteTemplate.find((item) => item.slug === "home");
    assert.ok(homeTemplate);
    await ok(
      await call("PATCH", `/api/admin/pages/${hero.id}`, {
        cookie: admin.cookie,
        body: { content: templateContent(homeTemplate) },
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${hero.id}/publish`, {
        cookie: admin.cookie,
      }),
    );
    const titleOf = (content: PageContent | null | undefined) =>
      Object.values(content ?? {}).find((node) =>
        /Hero$/.test(node.type.resolvedName),
      )?.props as { title?: string } | undefined;
    const sharper = await newExperiment({
      name: "Sharper headline",
      kind: "block",
      pageId: hero.id,
      goal: { type: "signup" },
      template: { id: "headline", text: "Ship it this week" },
    });
    const [, sharperB] = sharper.variants;
    assert.equal(sharper.variants[0]?.content, null);
    assert.equal(titleOf(sharperB?.content)?.title, "Ship it this week");
    // The home hero is a search box, so the page's main button is the first
    // one down the page: the "Let's talk" under the stack's logos.
    const ctaOf = (content: PageContent | null | undefined) =>
      Object.values(content ?? {}).find(
        (node) => node.type.resolvedName === "LogoWall",
      )?.props as { cta?: { label?: string; href?: string } } | undefined;
    const button = await newExperiment({
      name: "Button label",
      kind: "page",
      pageId: hero.id,
      goal: { type: "signup" },
      template: { id: "cta", text: "Try it free" },
    });
    assert.deepEqual(ctaOf(button.variants[1]?.content)?.cta, {
      label: "Try it free",
      href: "/contact",
    });
    const buttonDetail = await ok<{ kind: string; goal: unknown }>(
      await call("GET", `/api/admin/experiments/${button.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.equal(buttonDetail.kind, "page");
    // It counts clicks on the button's address, from stored events.
    assert.deepEqual(buttonDetail.goal, {
      type: "events",
      match: "any",
      events: [
        { name: "link_clicked", filter: { op: "equals", value: "/contact" } },
      ],
    });
    // The home page has no pricing plans, so that template is refused.
    const refusedTemplate = await call("POST", "/api/admin/experiments", {
      cookie: admin.cookie,
      body: {
        name: "Pricing",
        kind: "page",
        pageId: hero.id,
        goal: { type: "signup" },
        template: { id: "pricing", text: "Most popular" },
      },
    });
    assert.equal(refusedTemplate.status, 422);
    assert.match(
      (await refusedTemplate.json()).error.message,
      /no pricing plans section/,
    );
    for (const id of [sharper.id, button.id])
      await ok(
        await call("DELETE", `/api/admin/experiments/${id}`, {
          cookie: admin.cookie,
        }),
        204,
      );

    // Assign and convert are limited per client address.
    const fromAddress = (ip: string) =>
      app.request("/api/experiments/assign", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": browser,
          [CLIENT_IP_HEADER]: ip,
        },
        body: JSON.stringify({ experimentIds: [] }),
      });
    const busy = `192.0.2.${randomInt(1, 250)}`;
    for (let i = 0; i < 120; i++)
      assert.equal((await fromAddress(busy)).status, 200);
    const limited = await fromAddress(busy);
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get("retry-after"));
    assert.equal((await fromAddress("192.0.2.251")).status, 200);
  } finally {
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
