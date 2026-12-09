import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { lockedPageNode } from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { windowDays } from "../../src/modules/analytics/metrics.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { testIp } from "./client-ip.js";

/*
 * Members-only content and paywalls (PRD 94, part A), against a database:
 * what each visitor gets of a locked page (its HTML, the page API, an
 * audience's copy, a translation, search, the sitemap and the llms files),
 * how it's kept, folder inheritance and a page's override, the coded
 * <Locked> check, a checkout from a paywall through to the webhook's
 * paywall_converted and the unlock on return, the results against Admin →
 * Analytics, the agent tools and the audit. With the review's cases: who
 * pays (and why not), the trial once, a viewer seeing what visitors see,
 * a variant's and an audience's paywalls, folder rows kept and copied, no
 * Locked block in an overlay, and a coded page's personal render.
 */

const webhookSecret = "whsec_starter_paywalls_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

// A stand-in for the web app's render bundle: it reads the page as the real
// one does (through the API, with the visitor's cookie when the server
// passes it on) and writes out every text it got, and where a lock sealed.
// An address starting /coded- stands for a coded page with a <Locked>: it
// asks /api/site/lock-check with a POST, as the real one does.
const renderEntry = `
export async function render({ url, fetch }) {
  const path = new URL(url, "http://site.invalid").pathname;
  const head = { meta: [], links: [] };
  if (path.startsWith("/coded-")) {
    const answer = await fetch("/api/site/lock-check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rule: { signedIn: true } }),
    });
    const check = await answer.json();
    return {
      status: 200,
      html: "<main>" + (check.open ? "[members]" : "[paywall]") + "</main>",
      head,
      css: "",
      state: null,
      holdMain: false,
      siteMode: "live",
      locks: true,
    };
  }
  const response = await fetch("/api/pages?path=" + encodeURIComponent(path));
  const body = await response.json();
  const out = [];
  for (const node of Object.values(body.page?.content ?? {})) {
    if (typeof node.props?.text === "string") out.push(node.props.text);
    if (node.props?.sealed) out.push("[sealed]");
  }
  return {
    status: response.status,
    html: "<main>" + out.join(" | ") + "</main>",
    head: { meta: [], links: [] },
    css: "",
    state: null,
    holdMain: false,
    siteMode: "live",
    // As the real one says: the page locks something.
    locks: body.paywalled === true,
  };
}
`;

type Tree = Record<
  string,
  { props: Record<string, unknown>; nodes: string[]; parent?: string }
>;

test("locked content is cut out on the server for everyone without access, and opens after a paywall's checkout", {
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
  const bundle = mkdtempSync(join(tmpdir(), "paywalls-render-"));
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
    STRIPE_SECRET_KEY: "sk_test_starter_paywalls",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const captured: {
    event: string;
    userId: string;
    properties?: Record<string, unknown>;
  }[] = [];
  const analytics = {
    capture(
      event: string,
      userId: string,
      properties?: Record<string, unknown>,
    ) {
      captured.push({ event, userId, properties });
    },
    identify() {},
    async shutdown() {},
  };
  const checkouts: Parameters<BillingGateway["createCheckout"]>[0][] = [];
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout(input) {
      checkouts.push(input);
      return `https://checkout.stripe.com/c/pay/cs_test_${suffix}`;
    },
    async createPortal() {
      return `https://billing.stripe.com/p/session/test_${suffix}`;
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
  const billing = createBilling(db, env, { analytics, gateway });
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env, undefined, billing);
  const users: string[] = [];
  const orgs: string[] = [];
  const pageIds: string[] = [];
  const eventIds: string[] = [];
  const experimentIds: string[] = [];
  const stripeEvents: string[] = [];
  // Read first thing in the try, so a failed read never wipes them.
  let settingsBefore: (typeof schema.siteSettings.$inferSelect)[] | null = null;
  const folder = `club-${suffix}`;
  const den = `den-${suffix}`;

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
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  async function makePage(slug: string, title: string, content: unknown) {
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, { title, slug }),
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
    return page as { id: string; slug: string };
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
  const locked = (
    id: string,
    props: Record<string, unknown>,
    nodes: string[],
  ) => ({
    [id]: {
      type: { resolvedName: "Locked" },
      isCanvas: true,
      props: { otherwise: "paywall", paywall: null, ...props },
      nodes,
      parent: "ROOT",
    },
  });
  async function shown(path: string, cookie?: string) {
    const response = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(path)}`,
      cookie,
    );
    const body = await ok(response);
    return {
      body,
      tree: body.page.content as Tree,
      cache: response.headers.get("cache-control"),
      vary: response.headers.get("vary") ?? "",
      json: JSON.stringify(body),
    };
  }
  /** A request from the web service's Caddy, for a page's HTML. */
  async function visit(path: string, cookie?: string) {
    const response = await call("GET", path, cookie, undefined, {
      "X-Render-Request": "1",
    });
    assert.equal(response.status, 200, path);
    return {
      html: await response.text(),
      cache: response.headers.get("cache-control"),
      vary: response.headers.get("vary") ?? "",
    };
  }
  async function lastAudit(targetId: string) {
    const [row] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, targetId))
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    return row;
  }
  const setAccess = (pageId: string, access: unknown, cookie = admin.cookie) =>
    call("PUT", `/api/admin/pages/${pageId}/access`, cookie, { access });

  let admin: { cookie: string; id: string } = { cookie: "", id: "" };
  try {
    settingsBefore = await db.select().from(schema.siteSettings);
    admin = await signup("paywall-admin");
    const reader = await signup("paywall-reader");
    const member = await signup("paywall-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const workspace = await ok(
      await call("POST", "/api/auth/organization/create", reader.cookie, {
        name: "Reader's",
        slug: `readers-${suffix}`,
      }),
    );
    orgs.push(workspace.id);

    // Two paywalls from the gallery: one in place, one over the page.
    const inline = await ok(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        starter: "paywall-keep-reading",
        title: `Keep reading ${suffix}`,
      }),
      201,
    );
    pageIds.push(inline.id);
    const over = await ok(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        starter: "paywall-members",
        title: `Members ${suffix}`,
      }),
      201,
    );
    pageIds.push(over.id);
    assert.equal(inline.settings.kind, "paywall");
    assert.equal(inline.settings.paywall.display, "inline");
    assert.equal(over.settings.paywall.display, "page");
    for (const id of [inline.id, over.id])
      await ok(
        await call("POST", `/api/admin/pages/${id}/publish`, admin.cookie),
      );
    // Only admins choose the default; a paywall's id only.
    assert.equal(
      (
        await call("PUT", "/api/admin/paywalls/default", member.cookie, {
          paywall: inline.id,
        })
      ).status,
      403,
    );
    const article0 = await makePage(`plain-${suffix}`, "Plain", {
      ...root(["hello"]),
      ...text("hello", "Hello"),
    });
    assert.equal(
      (
        await call("PUT", "/api/admin/paywalls/default", admin.cookie, {
          paywall: article0.id,
        })
      ).status,
      400,
    );
    await ok(
      await call("PUT", "/api/admin/paywalls/default", admin.cookie, {
        paywall: over.id,
      }),
    );
    await ok(
      await call("PUT", "/api/admin/paywalls/default", admin.cookie, {
        paywall: inline.id,
      }),
    );
    // Audited as its own action, with what it was and what it is.
    const defaultAudit = await lastAudit(inline.id);
    assert.equal(defaultAudit?.action, "paywall.default_changed");
    const defaultDetails = defaultAudit?.details as {
      before?: unknown;
      after?: unknown;
    } | null;
    assert.deepEqual(
      [defaultDetails?.before, defaultDetails?.after],
      [over.id, inline.id],
    );
    // An overlay can't hold a Locked block, a paywall included.
    const lockedOverlay = await call(
      "PATCH",
      `/api/admin/pages/${inline.id}`,
      admin.cookie,
      {
        content: {
          ...root(["sneak"]),
          ...locked("sneak", { rule: { paid: true } }, []),
        },
      },
    );
    assert.equal(lockedOverlay.status, 400);
    assert.match(
      (await lockedOverlay.json()).error.message,
      /can't hold a Locked block/,
    );
    // A paywall is never an overlay a page opens by itself or by a link.
    const overlayName = inline.name as string;
    assert.equal(
      (await call("GET", `/api/site/overlays/${overlayName}`)).status,
      404,
    );

    // Tested like any overlay, on the subscriptions it starts.
    const tested = await ok(
      await call("POST", `/api/admin/overlays/${over.id}/test`, admin.cookie),
      201,
    );
    experimentIds.push(tested.experiment.id);
    const [experiment] = await db
      .select()
      .from(schema.experiments)
      .where(eq(schema.experiments.id, tested.experiment.id));
    assert.deepEqual(experiment?.goal, { type: "subscribe" });
    assert.match(tested.experiment.name, /paywall test$/);

    // A page with Locked blocks: one shows the paywall, one hides.
    const article = await makePage(`article-${suffix}`, "Article", {
      ...root(["intro", "body", "paid", "team"]),
      ...text("intro", `Article intro open${suffix}`),
      ...text("body", `Article body open${suffix}`),
      ...locked("paid", { rule: { paid: true } }, ["paidText"]),
      ...text("paidText", `Paid hush${suffix}`, "paid"),
      ...locked("team", { rule: { plans: ["team"] }, otherwise: "hide" }, [
        "teamText",
      ]),
      ...text("teamText", `Team hush${suffix}`, "team"),
    });
    // A Locked block without a rule isn't saved.
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${article.id}`, admin.cookie, {
          content: {
            ...root(["broken"]),
            ...locked("broken", { rule: { plans: [] } }, []),
          },
        })
      ).status,
      400,
    );

    const out = await shown(`/${article.slug}`);
    assert.deepEqual(out.tree.ROOT?.nodes, ["intro", "body", "paid"]);
    assert.equal(out.tree.paid?.props.sealed, true);
    assert.deepEqual(out.tree.paid?.nodes, []);
    assert.equal(out.tree.paid?.props.paywall, inline.id);
    assert.equal(out.tree.paidText, undefined);
    assert.equal(out.tree.team, undefined);
    assert.doesNotMatch(out.json, /hush/);
    assert.equal(out.body.paywalled, true);
    assert.deepEqual(
      out.body.paywalls.map((paywall: { id: string }) => paywall.id),
      [inline.id],
    );
    // Signed out, the same locked page for everyone, asked about each time,
    // and never handed to anyone with a cookie by a cache in between.
    assert.equal(out.cache, "public, max-age=0, must-revalidate");
    assert.match(out.vary, /Cookie/);
    // Signed in, it's theirs alone.
    const free = await shown(`/${article.slug}`, reader.cookie);
    assert.equal(free.cache, "private, no-store");
    assert.match(free.vary, /Cookie/);
    assert.doesNotMatch(free.json, /hush/);
    // An admin sees it all, and can look as a visitor.
    const staff = await shown(`/${article.slug}`, admin.cookie);
    assert.match(staff.json, new RegExp(`Paid hush${suffix}`));
    assert.match(staff.json, new RegExp(`Team hush${suffix}`));
    const asEveryone = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(`/${article.slug}`)}&viewing=everyone`,
      admin.cookie,
    );
    assert.doesNotMatch(await asEveryone.text(), /hush/);
    const asTeam = await ok(
      await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(`/${article.slug}`)}&viewing=team`,
        admin.cookie,
      ),
    );
    assert.match(JSON.stringify(asTeam), new RegExp(`Team hush${suffix}`));
    // Viewing as is for staff only.
    const sneaky = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(`/${article.slug}`)}&viewing=team`,
      reader.cookie,
    );
    assert.doesNotMatch(await sneaky.text(), /hush/);
    // Only an admin is staff on the live site: a viewer (a demo login)
    // reads drafts in the admin, but gets what visitors get here.
    const viewer = await signup("paywall-viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    const asViewer = await shown(`/${article.slug}`, viewer.cookie);
    assert.equal(asViewer.tree.paid?.props.sealed, true);
    assert.doesNotMatch(asViewer.json, /hush/);
    assert.doesNotMatch(
      await (
        await call(
          "GET",
          `/api/pages?path=${encodeURIComponent(`/${article.slug}`)}&viewing=team`,
          viewer.cookie,
        )
      ).text(),
      /hush/,
    );
    const viewerHtml = await visit(`/${article.slug}`, viewer.cookie);
    assert.match(viewerHtml.html, /\[sealed\]/);
    assert.doesNotMatch(viewerHtml.html, /hush/);
    // A page without locks is kept as before.
    assert.equal(
      (await shown(`/${article0.slug}`)).cache,
      "public, max-age=60",
    );
    assert.equal((await shown(`/${article0.slug}`)).body.paywalled, undefined);

    // The HTML: the locked render for everyone signed out, the reader's own
    // for them, kept by no one.
    const outHtml = await visit(`/${article.slug}`);
    assert.match(outHtml.html, /Article intro/);
    assert.match(outHtml.html, /\[sealed\]/);
    assert.doesNotMatch(outHtml.html, /hush/);
    assert.equal(outHtml.cache, "public, max-age=0, must-revalidate");
    const freeHtml = await visit(`/${article.slug}`, reader.cookie);
    assert.doesNotMatch(freeHtml.html, /hush/);
    assert.equal(freeHtml.cache, "private, no-store");
    // The signed-out render wasn't replaced by the reader's.
    assert.match((await visit(`/${article.slug}`)).html, /\[sealed\]/);
    assert.match(outHtml.vary, /Cookie/);

    // A coded page whose render asked about a <Locked>: the shared render
    // (kept, but by cookie), and a signed-in visitor's own, through the
    // render's real fetch with its method and body.
    const coded = `/coded-${suffix}`;
    const codedOut = await visit(coded);
    assert.match(codedOut.html, /\[paywall\]/);
    assert.equal(codedOut.cache, "public, max-age=0, must-revalidate");
    assert.match(codedOut.vary, /Cookie/);
    const codedIn = await visit(coded, reader.cookie);
    assert.match(codedIn.html, /\[members\]/);
    assert.equal(codedIn.cache, "private, no-store");
    assert.match(codedIn.vary, /Cookie/);
    assert.match((await visit(coded)).html, /\[paywall\]/);

    // An audience's copy of the page is sealed the same way.
    await db.insert(schema.pageRules).values({
      id: crypto.randomUUID(),
      pageId: article.id,
      segment: "device",
      value: "desktop",
      label: "Desktop",
      content: {
        ...root(["intro", "paid"]),
        ...text("intro", "Audience intro"),
        ...locked("paid", { rule: { paid: true } }, ["paidText"]),
        ...text("paidText", `Audience hush${suffix}`, "paid"),
      },
    });
    const personalise = async (cookie?: string) =>
      JSON.stringify(
        await ok(
          await call("POST", "/api/site/personalise", cookie, {
            slug: article.slug,
          }),
        ),
      );
    const audienceOut = await personalise();
    assert.match(audienceOut, /Audience intro/);
    assert.doesNotMatch(audienceOut, /hush/);
    // With the paywalls its locks show, for the browser to draw them.
    assert.deepEqual(
      JSON.parse(audienceOut).paywalls?.map(
        (paywall: { id: string }) => paywall.id,
      ),
      [inline.id],
    );

    // A split test's variant is sealed too, with its paywalls.
    const tried = await makePage(`tried-${suffix}`, "Tried", {
      ...root(["t1"]),
      ...text("t1", "Tried intro"),
    });
    const split = await ok(
      await call("POST", "/api/admin/experiments", admin.cookie, {
        name: `Tried ${suffix}`,
        kind: "page",
        pageId: tried.id,
        goal: { type: "signup" },
      }),
      201,
    );
    experimentIds.push(split.id);
    await ok(
      await call("PATCH", `/api/admin/experiments/${split.id}`, admin.cookie, {
        variants: split.variants.map(
          (
            variant: { id: string; key: string; name: string },
            index: number,
          ) => ({
            id: variant.id,
            key: variant.key,
            name: variant.name,
            weight: index === 0 ? 0 : 100,
            ...(index === 0
              ? {}
              : {
                  content: {
                    ...root(["t1", "v"]),
                    ...text("t1", "Variant intro"),
                    ...locked("v", { rule: { paid: true }, paywall: over.id }, [
                      "vText",
                    ]),
                    ...text("vText", `Variant hush${suffix}`, "v"),
                  },
                }),
          }),
        ),
      }),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/experiments/${split.id}/action`,
        admin.cookie,
        { action: "start" },
      ),
    );
    const assigned = await ok(
      await call("POST", "/api/experiments/assign", undefined, {
        experimentIds: [split.id],
      }),
    );
    const variant = assigned.assignments.find(
      (entry: { experimentId: string }) => entry.experimentId === split.id,
    );
    assert.equal(variant.content.v.props.sealed, true);
    assert.doesNotMatch(JSON.stringify(variant), /hush/);
    assert.deepEqual(
      variant.paywalls.map((paywall: { id: string }) => paywall.id),
      [over.id],
    );

    // The page's own lock: the first section shows, the rest is cut, with
    // the paywall over the page after it.
    const guide = await makePage(`guide-${suffix}`, "Guide", {
      ...root(["g1", "g2", "g3"]),
      ...text("g1", `Guide intro open${suffix}`),
      ...text("g2", `Guide hush${suffix}`),
      ...text("g3", `Guide more hush${suffix}`),
    });
    // Only admins lock pages; a broken rule or a page that isn't a paywall
    // is refused; the header can't be locked.
    assert.equal(
      (await setAccess(guide.id, { rule: { signedIn: true } }, member.cookie))
        .status,
      403,
    );
    assert.equal(
      (await setAccess(guide.id, { rule: { plans: [] } })).status,
      400,
    );
    assert.equal(
      (
        await setAccess(guide.id, {
          rule: { signedIn: true },
          paywall: article0.id,
        })
      ).status,
      400,
    );
    const lockedGuide = await ok(
      await setAccess(guide.id, {
        rule: { signedIn: true },
        paywall: over.id,
        visible: 1,
      }),
    );
    assert.deepEqual(lockedGuide.access, {
      rule: { signedIn: true },
      paywall: over.id,
      visible: 1,
    });
    const guideAudit = await lastAudit(guide.id);
    assert.equal(guideAudit?.action, "page.access_changed");
    assert.equal(guideAudit?.actorId, admin.id);
    assert.deepEqual(
      (guideAudit?.details as { after?: unknown } | null)?.after,
      lockedGuide.access,
    );
    const guideOut = await shown(`/${guide.slug}`);
    assert.deepEqual(guideOut.tree.ROOT?.nodes, ["g1", lockedPageNode]);
    assert.equal(guideOut.tree[lockedPageNode]?.props.page, true);
    assert.equal(guideOut.tree[lockedPageNode]?.props.paywall, over.id);
    assert.doesNotMatch(guideOut.json, /hush/);
    assert.deepEqual(
      guideOut.body.paywalls.map((paywall: { id: string }) => paywall.id),
      [over.id],
    );
    // Any account opens it.
    const guideFree = await shown(`/${guide.slug}`, reader.cookie);
    assert.match(guideFree.json, new RegExp(`Guide hush${suffix}`));
    assert.match(
      (await visit(`/${guide.slug}`, reader.cookie)).html,
      /Guide hush/,
    );
    assert.doesNotMatch((await visit(`/${guide.slug}`)).html, /hush/);

    // A folder's access: every page in it, unless one sets its own.
    const one = await makePage(`${folder}/one`, "One", {
      ...root(["o1"]),
      ...text("o1", `Club one hush${suffix}`),
    });
    const two = await makePage(`${folder}/two`, "Two", {
      ...root(["t1"]),
      ...text("t1", `Club two open${suffix}`),
    });
    assert.equal(
      (
        await call("PUT", "/api/admin/page-folders/access", member.cookie, {
          folder,
          access: { rule: { paid: true } },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/page-folders/access", admin.cookie, {
          folder: `nowhere-${suffix}`,
          access: { rule: { paid: true } },
        })
      ).status,
      404,
    );
    await ok(
      await call("PUT", "/api/admin/page-folders/access", admin.cookie, {
        folder,
        access: { rule: { signedIn: true } },
      }),
    );
    await ok(
      await call("PUT", "/api/admin/page-folders/access", admin.cookie, {
        folder,
        access: { rule: { paid: true }, visible: 0 },
      }),
    );
    // The folder's change is audited with what it was and what it is.
    const [folderAudit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "page.access_changed"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    const {
      scope,
      before: was,
      after: now,
    } = (folderAudit?.details ?? {}) as Record<string, unknown>;
    assert.deepEqual(
      { scope, was, now },
      {
        scope: "folder",
        was: { rule: { signedIn: true }, paywall: null, visible: 1 },
        now: { rule: { paid: true }, paywall: null, visible: 0 },
      },
    );
    for (const page of [one, two]) {
      const view = await shown(`/${page.slug}`);
      assert.deepEqual(view.tree.ROOT?.nodes, [lockedPageNode], page.slug);
      assert.equal(view.tree[lockedPageNode]?.props.paywall, inline.id);
    }
    assert.doesNotMatch(
      (await shown(`/${two.slug}`, reader.cookie)).json,
      /Club two open/,
    );
    // Two is set to Everyone: open inside the locked folder.
    await ok(await setAccess(two.id, { rule: null }));
    assert.match((await shown(`/${two.slug}`)).json, /Club two open/);
    assert.equal((await shown(`/${two.slug}`)).body.paywalled, undefined);
    assert.doesNotMatch((await shown(`/${one.slug}`)).json, /hush/);
    const summaries = await ok(
      await call("GET", "/api/admin/pages", admin.cookie),
    );
    const listedOne = summaries.pages.find(
      (page: { id: string }) => page.id === one.id,
    );
    assert.equal(listedOne.access, null);
    assert.equal(listedOne.accessFolder.folder, folder);
    const listedTwo = summaries.pages.find(
      (page: { id: string }) => page.id === two.id,
    );
    assert.deepEqual(listedTwo.access, {
      rule: null,
      paywall: null,
      visible: 1,
    });

    // A copy keeps who gets in: the page's own setting, or the folder's it
    // followed when the copy lands outside that folder. A folder's own
    // page (/den) is in the folder, so its copy (/den-copy) takes the
    // folder's access as its own.
    const guideCopy = await ok(
      await call(
        "POST",
        `/api/admin/pages/${guide.id}/duplicate`,
        admin.cookie,
      ),
      201,
    );
    pageIds.push(guideCopy.id);
    const accessOf = async (id: string) =>
      (await ok(await call("GET", `/api/admin/pages/${id}`, admin.cookie)))
        .access;
    assert.deepEqual(await accessOf(guideCopy.id), lockedGuide.access);
    const denPage = await makePage(den, "Den", {
      ...root(["d1"]),
      ...text("d1", `Den hush${suffix}`),
    });
    const denInner = await makePage(`${den}/inner`, "Inner", {
      ...root(["d2"]),
      ...text("d2", `Den inner hush${suffix}`),
    });
    const denAccess = { rule: { signedIn: true }, paywall: null, visible: 0 };
    await ok(
      await call("PUT", "/api/admin/page-folders/access", admin.cookie, {
        folder: den,
        access: denAccess,
      }),
    );
    assert.deepEqual((await shown(`/${den}`)).tree.ROOT?.nodes, [
      lockedPageNode,
    ]);
    const denCopy = await ok(
      await call(
        "POST",
        `/api/admin/pages/${denPage.id}/duplicate`,
        admin.cookie,
      ),
      201,
    );
    pageIds.push(denCopy.id);
    assert.equal(denCopy.slug, `${den}-copy`);
    assert.deepEqual(await accessOf(denCopy.id), denAccess);
    const innerCopy = await ok(
      await call(
        "POST",
        `/api/admin/pages/${denInner.id}/duplicate`,
        admin.cookie,
      ),
      201,
    );
    pageIds.push(innerCopy.id);
    // Inside the folder, it follows the folder as the page did.
    assert.equal(await accessOf(innerCopy.id), null);
    // The folder's access stays while a page is in it, its own page
    // included, and goes with the last.
    const denRows = async () =>
      (
        await db
          .select()
          .from(schema.pageFolderAccess)
          .where(eq(schema.pageFolderAccess.folder, den))
      ).length;
    for (const id of [denInner.id, innerCopy.id])
      assert.equal(
        (await call("DELETE", `/api/admin/pages/${id}`, admin.cookie)).status,
        204,
      );
    assert.equal(await denRows(), 1);
    assert.deepEqual((await shown(`/${den}`)).tree.ROOT?.nodes, [
      lockedPageNode,
    ]);
    assert.equal(
      (await call("DELETE", `/api/admin/pages/${denPage.id}`, admin.cookie))
        .status,
      204,
    );
    assert.equal(await denRows(), 0);

    // What's locked, for admins and agents.
    assert.equal(
      (await call("GET", "/api/admin/paywalls/locked", member.cookie)).status,
      403,
    );
    const lockedList = await ok(
      await call("GET", "/api/admin/paywalls/locked", admin.cookie),
    );
    const lockedById = new Map(
      lockedList.pages.map((page: { id: string }) => [page.id, page]),
    );
    assert.equal((lockedById.get(article.id) as { blocks: number }).blocks, 2);
    assert.equal((lockedById.get(guide.id) as { from: string }).from, "page");
    assert.equal((lockedById.get(one.id) as { folder: string }).folder, folder);
    assert.equal(lockedById.has(two.id), false);
    assert.ok(
      lockedList.folders.some(
        (entry: { folder: string }) => entry.folder === folder,
      ),
    );
    assert.equal(lockedList.defaultPaywall, inline.id);

    // Search, the sitemap and the llms files get what everyone sees.
    const search = async (q: string) =>
      JSON.stringify(
        (
          await ok(
            await call("GET", `/api/site/search?q=${encodeURIComponent(q)}`),
          )
        ).results,
      );
    assert.match(await search(`open${suffix}`), new RegExp(article.slug));
    assert.match(await search(`open${suffix}`), new RegExp(guide.slug));
    assert.equal(await search(`hush${suffix}`), "[]");
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    assert.ok(sitemap.includes(`/${guide.slug}</loc>`));
    assert.ok(sitemap.includes(`/${article.slug}</loc>`));
    for (const file of ["/llms.txt", "/llms-full.txt"]) {
      const body = await (await call("GET", file)).text();
      assert.doesNotMatch(body, /hush/, file);
    }
    assert.match(
      await (await call("GET", "/llms-full.txt")).text(),
      new RegExp(`Guide intro open${suffix}`),
    );

    // A translation is sealed as its page is.
    await ok(
      await call("PUT", "/api/admin/site/languages", admin.cookie, {
        defaultLanguage: "en",
        languages: ["fr"],
      }),
    );
    const translations = `/api/admin/pages/${article.id}/translations`;
    await ok(
      await call("POST", translations, admin.cookie, { language: "fr" }),
      201,
    );
    await ok(await call("POST", `${translations}/fr/publish`, admin.cookie));
    // An overlay's translation can't take a Locked block either.
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${inline.id}/translations`,
        admin.cookie,
        { language: "fr" },
      ),
      201,
    );
    const lockedCopy = await call(
      "PATCH",
      `/api/admin/pages/${inline.id}/translations/fr`,
      admin.cookie,
      {
        content: {
          ...root(["sneak"]),
          ...locked("sneak", { rule: { paid: true } }, []),
        },
      },
    );
    assert.equal(lockedCopy.status, 400);
    assert.match(
      (await lockedCopy.json()).error.message,
      /can't hold a Locked block/,
    );
    const french = await shown(`/fr/${article.slug}`);
    assert.equal(french.body.language, "fr");
    assert.equal(french.tree.paid?.props.sealed, true);
    assert.doesNotMatch(french.json, /hush/);
    assert.doesNotMatch(
      await (await call("GET", "/llms-full.txt")).text(),
      /hush/,
    );

    // The coded page's <Locked>: whether they pass, and the paywall if not.
    assert.deepEqual(
      await ok(
        await call("POST", "/api/site/lock-check", undefined, {
          rule: { paid: true },
          paywall: over.id,
        }),
      ).then((check) => [check.open, check.signedIn, check.paywall?.id]),
      [false, false, over.id],
    );
    const check = await call("POST", "/api/site/lock-check", reader.cookie, {
      rule: { signedIn: true },
    });
    assert.equal(check.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await check.json(), {
      open: true,
      signedIn: true,
      paywall: null,
    });
    const fallback = await ok(
      await call("POST", "/api/site/lock-check", reader.cookie, {
        rule: { plans: ["pro"] },
        paywall: `missing-${suffix}`,
      }),
    );
    assert.equal(fallback.paywall.id, inline.id);
    assert.equal(
      (
        await call("POST", "/api/site/lock-check", undefined, {
          rule: { plans: ["gold"] },
        })
      ).status,
      400,
    );

    // A checkout from the paywall: signed in only, for a workspace they own,
    // back to the page, carrying the paywall for the webhook.
    const pageAccess = async (cookie?: string) => {
      const response = await call(
        "GET",
        `/api/site/page-access?path=${encodeURIComponent(`/${article.slug}`)}`,
        cookie,
      );
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      return ok(response);
    };
    // With the locks still closed, the block that hides included.
    assert.deepEqual(await pageAccess(), {
      open: false,
      signedIn: false,
      closed: ["paid", "team"],
    });
    assert.deepEqual(await pageAccess(reader.cookie), {
      open: false,
      signedIn: true,
      closed: ["paid", "team"],
    });
    // Who'd pay: signed in only; a member with no workspace of their own
    // has none, and the reader's own.
    assert.equal((await call("GET", "/api/site/paywall-payer")).status, 401);
    assert.deepEqual(
      await ok(await call("GET", "/api/site/paywall-payer", member.cookie)),
      { workspace: null, workspaces: 0, reason: "no-workspace", billing: null },
    );
    assert.deepEqual(
      await ok(await call("GET", "/api/site/paywall-payer", reader.cookie)),
      {
        workspace: { id: workspace.id, name: "Reader's" },
        workspaces: 1,
        reason: null,
        billing: null,
      },
    );
    const checkoutBody = {
      plan: "pro",
      paywall: inline.id,
      path: `/${article.slug}?paywall-plan=pro`,
      device: "phone",
      source: "search",
    };
    assert.equal(
      (
        await call(
          "POST",
          "/api/site/paywall-checkout",
          undefined,
          checkoutBody,
        )
      ).status,
      401,
    );
    const noWorkspace = await call(
      "POST",
      "/api/site/paywall-checkout",
      member.cookie,
      checkoutBody,
    );
    assert.equal(noWorkspace.status, 409);
    assert.equal((await noWorkspace.json()).error.code, "NO_WORKSPACE");
    // The plain message shown while no paywall is published starts one
    // too, counted as "default".
    await ok(
      await call("POST", "/api/site/paywall-checkout", reader.cookie, {
        ...checkoutBody,
        paywall: null,
      }),
    );
    assert.equal(checkouts.at(-1)?.metadata?.paywall, "default");
    assert.equal(
      (
        await call("POST", "/api/site/paywall-checkout", reader.cookie, {
          ...checkoutBody,
          path: "//elsewhere.example/x",
        })
      ).status,
      400,
    );
    const started = await ok(
      await call(
        "POST",
        "/api/site/paywall-checkout",
        reader.cookie,
        checkoutBody,
      ),
    );
    assert.equal(
      started.url,
      `https://checkout.stripe.com/c/pay/cs_test_${suffix}`,
    );
    const sent = checkouts.at(-1);
    assert.equal(sent?.organizationId, workspace.id);
    assert.equal(sent?.plan, "pro");
    assert.equal(
      sent?.successUrl,
      `${env.APP_ORIGIN}/${article.slug}?paywall=done`,
    );
    assert.equal(
      sent?.cancelUrl,
      `${env.APP_ORIGIN}/${article.slug}?paywall=cancelled`,
    );
    assert.deepEqual(sent?.metadata, {
      paywall: inline.id,
      paywallPath: `/${article.slug}`,
      paywallDevice: "phone",
      paywallSource: "search",
    });
    // Their first subscription anywhere: the plan's trial.
    assert.equal(sent?.trialDays, 14);

    // Stripe's webhook writes the subscription and counts the conversion.
    const subscription = JSON.parse(
      readFileSync(
        new URL(
          "../fixtures/stripe/customer.subscription.created.json",
          import.meta.url,
        ),
        "utf8",
      )
        .replaceAll("{{suffix}}", suffix)
        .replaceAll("{{organizationId}}", workspace.id)
        .replaceAll("{{userId}}", reader.id),
    );
    subscription.data.object.metadata = {
      ...subscription.data.object.metadata,
      ...sent?.metadata,
    };
    const payload = JSON.stringify(subscription);
    stripeEvents.push(subscription.id);
    const delivered = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(delivered.status, 200, await delivered.clone().text());
    const converted = captured.filter(
      (entry) => entry.event === "paywall_converted",
    );
    assert.equal(converted.length, 1);
    assert.equal(converted[0]?.userId, reader.id);
    assert.deepEqual(converted[0]?.properties, {
      organizationId: workspace.id,
      paywall: inline.id,
      plan: "pro",
      path: `/${article.slug}`,
      device: "phone",
      source: "search",
      currency: "usd",
      amount: 1900,
      trial: false,
      // The subscription it started (PRD 135); an article, so no course.
      subscription: `sub_${suffix}`,
    });
    // The page opens on return: the paid block shows, and the team one
    // stays hidden. It's still closed, so the answer says so, and the
    // browser, whose page held only the paid one, opens.
    assert.deepEqual(await pageAccess(reader.cookie), {
      open: false,
      signedIn: true,
      closed: ["team"],
    });
    // Their workspace pays now: another checkout is refused, with where its
    // plan changes.
    const subscribed = await call(
      "POST",
      "/api/site/paywall-checkout",
      reader.cookie,
      checkoutBody,
    );
    assert.equal(subscribed.status, 409);
    assert.equal((await subscribed.json()).error.code, "ALREADY_SUBSCRIBED");
    assert.deepEqual(
      await ok(await call("GET", "/api/site/paywall-payer", reader.cookie)),
      {
        workspace: { id: workspace.id, name: "Reader's" },
        workspaces: 1,
        reason: "already-subscribed",
        billing: `/organisation/billing?organisationId=${encodeURIComponent(workspace.id)}`,
      },
    );
    // A second workspace of theirs is billed instead, without a trial: the
    // buyer has had a subscription.
    const second = await ok(
      await call("POST", "/api/auth/organization/create", reader.cookie, {
        name: "Reader's second",
        slug: `readers-second-${suffix}`,
      }),
    );
    orgs.push(second.id);
    const payerNow = await ok(
      await call("GET", "/api/site/paywall-payer", reader.cookie),
    );
    assert.deepEqual(payerNow.workspace, {
      id: second.id,
      name: "Reader's second",
    });
    assert.equal(payerNow.workspaces, 2);
    await ok(
      await call(
        "POST",
        "/api/site/paywall-checkout",
        reader.cookie,
        checkoutBody,
      ),
    );
    assert.equal(checkouts.at(-1)?.organizationId, second.id);
    assert.equal(checkouts.at(-1)?.trialDays, 0);
    const pro = await shown(`/${article.slug}`, reader.cookie);
    assert.match(pro.json, new RegExp(`Paid hush${suffix}`));
    assert.doesNotMatch(pro.json, /Team hush/);
    assert.equal(pro.tree.team, undefined);
    assert.match(
      (await visit(`/${article.slug}`, reader.cookie)).html,
      /Paid hush/,
    );
    assert.match(await personalise(reader.cookie), /Audience hush/);
    assert.doesNotMatch(await personalise(), /hush/);
    // The folder that asks for a paid plan opens too.
    assert.match(
      (await shown(`/${one.slug}`, reader.cookie)).json,
      /Club one hush/,
    );
    assert.deepEqual(
      await ok(
        await call(
          "GET",
          `/api/site/page-access?path=${encodeURIComponent(`/${one.slug}`)}`,
          reader.cookie,
        ),
      ),
      { open: true, signedIn: true, closed: [] },
    );
    // Delivered again, it's counted once.
    const again = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(again.status, 200);
    assert.equal(
      captured.filter((entry) => entry.event === "paywall_converted").length,
      1,
    );

    // Results, counted as Admin → Analytics counts.
    const overview = async () => {
      const body = await ok(
        await call("GET", "/api/admin/analytics/overview?days=7", admin.cookie),
      );
      const count = (name: string) =>
        body.events.find((row: { name: string }) => row.name === name)?.count ??
        0;
      return {
        shows: count("paywall_shown"),
        clicks: count("paywall_clicked"),
        conversions: count("paywall_converted"),
      };
    };
    const before = await overview();
    const start = new Date(`${windowDays(7)[0]}T00:00:00Z`);
    const event = (
      name: string,
      properties: Record<string, string | number>,
      at = new Date(),
    ) => {
      const id = crypto.randomUUID();
      eventIds.push(id);
      return {
        id,
        name,
        source: name === "paywall_converted" ? "server" : "client",
        visitorId: name === "paywall_converted" ? null : `v-${suffix}`,
        sessionId: name === "paywall_converted" ? null : `s-${suffix}`,
        path: `/${article.slug}`,
        properties: { paywall: inline.id, ...properties },
        occurredAt: at,
      };
    };
    await db.insert(schema.analyticsEvents).values([
      event("paywall_shown", {
        lock: "block",
        device: "desktop",
        source: "search",
      }),
      event(
        "paywall_shown",
        { lock: "block", device: "phone", source: "direct" },
        start,
      ),
      // Before the window: counted by neither.
      event(
        "paywall_shown",
        { lock: "block", device: "phone", source: "direct" },
        new Date(start.getTime() - 1000),
      ),
      event("paywall_clicked", {
        target: "plan",
        plan: "pro",
        device: "phone",
        source: "search",
      }),
      event("paywall_converted", {
        plan: "pro",
        path: `/${article.slug}`,
        device: "phone",
        source: "search",
        currency: "usd",
        amount: 1900,
      }),
      // A store order its Buy started, paid (part C): a conversion, with
      // what it took as a sale, not MRR.
      event("paywall_converted", {
        plan: "product",
        path: `/${article.slug}`,
        device: "desktop",
        source: "direct",
        currency: "gbp",
        order: `ord_${suffix}`,
        sale: 900,
      }),
    ]);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/paywalls/${inline.id}/results`,
          member.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/paywalls/${article.id}/results`,
          admin.cookie,
        )
      ).status,
      404,
    );
    const results = await ok(
      await call(
        "GET",
        `/api/admin/paywalls/${inline.id}/results?days=7`,
        admin.cookie,
      ),
    );
    const after = await overview();
    assert.deepEqual(
      {
        shows: after.shows - before.shows,
        clicks: after.clicks - before.clicks,
        conversions: after.conversions - before.conversions,
      },
      {
        shows: results.totals.shows,
        clicks: results.totals.clicks,
        conversions: results.totals.conversions,
      },
    );
    assert.deepEqual(results.totals, {
      shows: 2,
      clicks: 1,
      conversions: 2,
      trials: 0,
      rate: 1,
      mrr: [{ currency: "usd", amount: 1900 }],
      sales: [{ currency: "gbp", amount: 900 }],
    });
    assert.equal(results.daily.length, 7);
    assert.deepEqual(
      results.plans.map((row: { key: string | null; conversions: number }) => [
        row.key,
        row.conversions,
      ]),
      [
        ["pro", 1],
        ["product", 1],
      ],
    );
    assert.deepEqual(
      results.devices.map((row: { key: string | null; shows: number }) => [
        row.key,
        row.shows,
      ]),
      // The same shows and conversions; phone's click puts it first.
      [
        ["phone", 1],
        ["desktop", 1],
      ],
    );
    assert.deepEqual(
      results.pages.map((row: { key: string | null }) => row.key),
      [`/${article.slug}`],
    );
    const paywallList = await ok(
      await call("GET", "/api/admin/paywalls", admin.cookie),
    );
    const listed = paywallList.paywalls.find(
      (paywall: { id: string }) => paywall.id === inline.id,
    );
    assert.equal(listed.isDefault, true);
    assert.equal(listed.display, "inline");
    assert.deepEqual(listed.week, { shows: 2, clicks: 1, conversions: 2 });
    assert.equal(
      paywallList.paywalls.find(
        (paywall: { id: string }) => paywall.id === over.id,
      ).display,
      "page",
    );

    // Agent tools: the reads for admins; the write off until turned on.
    const tool = (name: string, cookie: string, input: unknown = {}) =>
      call("POST", `/api/agent/tools/${name}`, cookie, { input });
    assert.equal((await tool("list_paywalls", member.cookie)).status, 403);
    const agentList = await ok(await tool("list_paywalls", admin.cookie));
    assert.ok(
      agentList.result.paywalls.some(
        (paywall: { id: string; shows: string }) =>
          paywall.id === over.id && paywall.shows === "Over the page",
      ),
    );
    const agentLocked = await ok(await tool("list_locked_pages", admin.cookie));
    assert.ok(
      agentLocked.result.pages.some(
        (page: { id: string; rule: string }) =>
          page.id === guide.id && /^Signed in:/.test(page.rule),
      ),
    );
    const setInput = {
      pageId: article.id,
      access: { rule: { plans: ["team"] }, paywall: null, visible: 2 },
    };
    assert.equal(
      (await tool("set_page_access", admin.cookie, setInput)).status,
      404,
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/set_page_access",
        admin.cookie,
        {
          enabled: true,
        },
      ),
    );
    assert.equal(
      (await tool("set_page_access", member.cookie, setInput)).status,
      403,
    );
    const agentSet = await ok(
      await tool("set_page_access", admin.cookie, setInput),
    );
    assert.match(agentSet.result.message, /^Locked: These plans/);
    const agentAudit = await lastAudit(article.id);
    assert.equal(agentAudit?.action, "page.access_changed");
    assert.equal(agentAudit?.actorId, admin.id);
    assert.deepEqual(
      (agentAudit?.details as { after?: unknown } | null)?.after,
      setInput.access,
    );
    // At once: the pro reader sees the first two sections and the paywall.
    const teamOnly = await shown(`/${article.slug}`, reader.cookie);
    assert.deepEqual(teamOnly.tree.ROOT?.nodes, [
      "intro",
      "body",
      lockedPageNode,
    ]);
    assert.doesNotMatch(teamOnly.json, /hush/);
    assert.doesNotMatch(
      (await visit(`/${article.slug}`, reader.cookie)).html,
      /hush/,
    );
    // Back to following its folder (none), by hand.
    await ok(await setAccess(article.id, null));
    assert.match(
      (await shown(`/${article.slug}`, reader.cookie)).json,
      /Paid hush/,
    );
  } finally {
    template.close();
    rmSync(bundle, { recursive: true, force: true });
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "set_page_access"));
    await db
      .delete(schema.pageFolderAccess)
      .where(inArray(schema.pageFolderAccess.folder, [folder, den]));
    if (settingsBefore) {
      await db.delete(schema.siteSettings);
      if (settingsBefore.length)
        await db.insert(schema.siteSettings).values(settingsBefore);
    }
    if (eventIds.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, eventIds));
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    // The audit log is append-only; its rows stay.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
