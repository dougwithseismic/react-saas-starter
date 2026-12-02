/*
 * What the Grow, Sell, Teach and Run clips need beyond the demo
 * organisation's sample data (PRD 104), called by demos-stage.ts once the
 * accounts and sample data are in:
 *
 * - the template's glossary, as installing the site template adds it on
 *   a real site (demos-stage.ts adds the sample products and course);
 * - the admin, Avery, as an owner of Northwind Studio, so the organisation
 *   clips can change things the read-only demo account can't;
 * - subscriptions for Northwind Studio (Team) and the sample customers,
 *   through billing's own webhook code as sample Stripe events (nothing
 *   calls Stripe; the prices are sample ids, as the server has none);
 * - Northwind Studio's single sign-on, connected and its domain verified,
 *   and its audit log's history;
 * - 90 days of first-party analytics and page speed, and an audience of
 *   subscribers, enquiries and download requests;
 * - a finished headline test whose leader differs by device, and an
 *   agent's proposal waiting for approval;
 * - three weeks of agents' MCP calls, from Claude Code, Cursor, VS Code
 *   and a client nobody knows, with their daily rollups (PRD 113);
 * - a webhook that has sent the newest customers' first payments to a
 *   CRM. It hears only first payments, which no clip makes, and its
 *   address can't resolve, so nothing is ever sent from a run.
 *
 * Every row it writes itself has an id starting `sample_`, except the test
 * and the proposal: the server won't show sample data to visitors or run
 * it, and the personalisation and agents clips do both. The numbers come
 * from a generator seeded with a fixed value, so a run records the same
 * clips.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  detectHarness,
  sampleMcpClient,
  sampleTour,
  stripeActorId,
} from "@repo/contracts";
import { type Database, eq, schema, sql } from "@repo/db";
import type Stripe from "stripe";
import { applyStripeEvent } from "../src/modules/billing/webhook.js";
import { createGlossary } from "../src/modules/glossary/service.js";
import { dayOf, rollUp } from "../src/modules/mcp-analytics/rollups.js";

const day = 24 * 60 * 60 * 1000;
const orgId = sampleTour.organizationId;

/** mulberry32, so every run writes the same numbers. */
function generator(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}
type Random = () => number;
const pick = <T>(random: Random, items: readonly (readonly [T, number])[]) => {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0);
  let at = random() * total;
  for (const [item, weight] of items) {
    at -= weight;
    if (at <= 0) return item;
  }
  return items[items.length - 1]?.[0] as T;
};
const token = () => createHash("sha256").update(randomBytes(32)).digest("hex");
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

export async function stageBusinessClips(
  db: Database,
  { adminId }: { adminId: string },
) {
  const now = new Date();
  // The sample course comes with the site template, and the store's sample
  // products are added before this (demos-stage.ts).
  await createGlossary(db).installTemplate(adminId);
  await joinNorthwind(db, adminId, now);
  await subscriptions(db, now);
  await singleSignOn(db, adminId, now);
  await organisationHistory(db, now);
  await analytics(db, now);
  await audience(db, now);
  await phoneHeadlineTest(db, now);
  await agentProposal(db, adminId, now);
  await mcpUsage(db, adminId, now);
  await webhookHistory(db, adminId, now);
}

/** Avery joins Northwind Studio as an owner, and opens on it. */
async function joinNorthwind(db: Database, adminId: string, now: Date) {
  await db.insert(schema.member).values({
    id: "sample_member_avery",
    organizationId: orgId,
    userId: adminId,
    role: "owner",
    createdAt: now,
  });
  await db
    .update(schema.session)
    .set({ activeOrganizationId: orgId })
    .where(eq(schema.session.userId, adminId));
  // Joining a team is the onboarding.
  await db
    .update(schema.user)
    .set({ onboardedAt: now })
    .where(eq(schema.user.id, adminId));
}

/**
 * Subscriptions as Stripe's webhook would write them, from sample
 * `customer.subscription.created` events. The server has no price ids, so
 * these name sample ones and say which plan each is.
 */
async function subscriptions(db: Database, now: Date) {
  const prices = { pro: ["sample_price_pro"], team: ["sample_price_team"] };
  const ago = (days: number) => new Date(now.getTime() - days * day);
  const customers: Array<{
    key: string;
    org: string;
    plan: "pro" | "team";
    status: Stripe.Subscription.Status;
    startedDaysAgo: number;
    quantity?: number;
    trialDays?: number;
    cancelAtPeriodEnd?: boolean;
    endedDaysAgo?: number;
  }> = [
    {
      key: "demo",
      org: orgId,
      plan: "team",
      status: "active",
      startedDaysAgo: 64,
      quantity: 5,
    },
    {
      key: "alex-morgan",
      org: "sample_org_alex-morgan",
      plan: "pro",
      status: "active",
      startedDaysAgo: 140,
    },
    {
      key: "sofia-rossi",
      org: "sample_org_sofia-rossi",
      plan: "team",
      status: "active",
      startedDaysAgo: 133,
      quantity: 8,
    },
    {
      key: "daniel-kim",
      org: "sample_org_daniel-kim",
      plan: "pro",
      status: "canceled",
      startedDaysAgo: 125,
      endedDaysAgo: 92,
    },
    {
      key: "omar-haddad",
      org: "sample_org_omar-haddad",
      plan: "pro",
      status: "active",
      startedDaysAgo: 110,
      cancelAtPeriodEnd: true,
    },
    {
      key: "chloe-martin",
      org: "sample_org_chloe-martin",
      plan: "team",
      status: "active",
      startedDaysAgo: 98,
      quantity: 6,
    },
    {
      key: "emma-lindqvist",
      org: "sample_org_emma-lindqvist",
      plan: "pro",
      status: "active",
      startedDaysAgo: 82,
    },
    {
      key: "jack-thompson",
      org: "sample_org_jack-thompson",
      plan: "pro",
      status: "past_due",
      startedDaysAgo: 68,
    },
    {
      key: "lucas-silva",
      org: "sample_org_lucas-silva",
      plan: "team",
      status: "active",
      startedDaysAgo: 52,
      quantity: 4,
    },
    {
      key: "isla-campbell",
      org: "sample_org_isla-campbell",
      plan: "pro",
      status: "active",
      startedDaysAgo: 25,
    },
    {
      key: "zara-ahmed",
      org: "sample_org_zara-ahmed",
      plan: "pro",
      status: "active",
      startedDaysAgo: 9,
    },
    {
      key: "ava-nguyen",
      org: "sample_org_ava-nguyen",
      plan: "team",
      status: "trialing",
      startedDaysAgo: 3,
      quantity: 3,
      trialDays: 14,
    },
  ];
  const ignore = () => {};
  for (const customer of customers) {
    const started = ago(customer.startedDaysAgo);
    // The current month's period, from the day it started.
    const into = (customer.startedDaysAgo % 30) * day;
    const periodStart = customer.trialDays
      ? started
      : new Date(now.getTime() - into);
    const periodEnd = new Date(
      periodStart.getTime() + (customer.trialDays ?? 30) * day,
    );
    const ended =
      customer.endedDaysAgo === undefined ? null : ago(customer.endedDaysAgo);
    const event = {
      id: `sample_evt_biz_subscription_${customer.key}`,
      object: "event",
      type: "customer.subscription.created",
      created: seconds(ended ?? started),
      livemode: false,
      data: {
        object: {
          id: `sample_sub_${customer.key}`,
          object: "subscription",
          customer: `sample_cus_${customer.key}`,
          status: customer.status,
          metadata: { organizationId: customer.org },
          cancel_at_period_end: customer.cancelAtPeriodEnd ?? false,
          cancel_at: customer.cancelAtPeriodEnd ? seconds(periodEnd) : null,
          canceled_at: ended ? seconds(ended) : null,
          ended_at: ended ? seconds(ended) : null,
          cancellation_details: ended
            ? { reason: "cancellation_requested" }
            : null,
          trial_start: customer.trialDays ? seconds(started) : null,
          trial_end: customer.trialDays ? seconds(periodEnd) : null,
          items: {
            data: [
              {
                id: `sample_si_${customer.key}`,
                quantity: customer.quantity ?? 1,
                price: { id: prices[customer.plan][0] },
                current_period_start: seconds(periodStart),
                current_period_end: seconds(ended ?? periodEnd),
              },
            ],
          },
        },
      },
    } as unknown as Stripe.Event;
    await applyStripeEvent(db, event, {
      prices,
      hooks: {},
      logger: { warn: ignore },
    });
    // First seen when it started, not when the sample was written.
    await db
      .update(schema.subscriptions)
      .set({ createdAt: started })
      .where(eq(schema.subscriptions.id, `sample_sub_${customer.key}`));
  }
}

/** Okta, connected by Priya, with northwind.example verified. */
async function singleSignOn(db: Database, adminId: string, now: Date) {
  const issuer = "https://northwind.okta.com";
  const [priya] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, "priya@northwind.example"));
  await db.insert(schema.ssoProvider).values({
    id: "sample_sso_northwind",
    issuer,
    oidcConfig: JSON.stringify({
      clientId: "0oa8northwind5studio7",
      clientSecret: randomBytes(24).toString("base64url"),
      discoveryEndpoint: `${issuer}/.well-known/openid-configuration`,
      authorizationEndpoint: `${issuer}/oauth2/v1/authorize`,
      tokenEndpoint: `${issuer}/oauth2/v1/token`,
      jwksEndpoint: `${issuer}/oauth2/v1/keys`,
      userInfoEndpoint: `${issuer}/oauth2/v1/userinfo`,
      tokenEndpointAuthentication: "client_secret_basic",
      pkce: true,
    }),
    userId: priya?.id ?? adminId,
    providerId: `org-${orgId}`,
    organizationId: orgId,
    domain: "northwind.example",
    domainVerified: true,
    requireSso: false,
    createdAt: new Date(now.getTime() - 19 * day),
  });
}

/** Northwind Studio's audit log, from its start to today. */
async function organisationHistory(db: Database, now: Date) {
  const people = await db
    .select({ id: schema.user.id, email: schema.user.email })
    .from(schema.user);
  const idOf = (email: string) =>
    people.find((person) => person.email === email)?.id ?? email;
  const jordan = "jordan@northwind.example";
  const priya = "priya@northwind.example";
  const browser =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const entries: Array<{
    daysAgo: number;
    actor: string;
    action: string;
    targetType: string;
    targetLabel: string;
    details?: Record<string, unknown>;
    ip?: string;
  }> = [
    {
      daysAgo: 160,
      actor: jordan,
      action: "organization.created",
      targetType: "organization",
      targetLabel: "Northwind Studio",
    },
    {
      daysAgo: 153,
      actor: jordan,
      action: "organization.member_invited",
      targetType: "invitation",
      targetLabel: priya,
      details: { email: priya, role: "admin" },
    },
    {
      daysAgo: 152,
      actor: priya,
      action: "organization.member_joined",
      targetType: "invitation",
      targetLabel: priya,
      ip: "198.51.100.24",
    },
    {
      daysAgo: 97,
      actor: priya,
      action: "organization.member_invited",
      targetType: "invitation",
      targetLabel: "marcus@northwind.example",
      details: { email: "marcus@northwind.example", role: "member" },
      ip: "198.51.100.24",
    },
    {
      daysAgo: 96,
      actor: "marcus@northwind.example",
      action: "organization.member_joined",
      targetType: "invitation",
      targetLabel: "marcus@northwind.example",
      ip: "203.0.113.57",
    },
    {
      daysAgo: 64,
      actor: "Stripe",
      action: "organization.plan_changed",
      targetType: "organization",
      targetLabel: "Northwind Studio",
      details: { from: "free", to: "team", seats: 5 },
      ip: "",
    },
    {
      daysAgo: 42,
      actor: priya,
      action: "organization.member_invited",
      targetType: "invitation",
      targetLabel: "lena@northwind.example",
      details: { email: "lena@northwind.example", role: "member" },
      ip: "198.51.100.24",
    },
    {
      daysAgo: 41,
      actor: "lena@northwind.example",
      action: "organization.member_joined",
      targetType: "invitation",
      targetLabel: "lena@northwind.example",
      ip: "203.0.113.91",
    },
    {
      daysAgo: 19,
      actor: priya,
      action: "organization.sso_saved",
      targetType: "organization",
      targetLabel: "Northwind Studio",
      details: { issuer: "https://northwind.okta.com" },
      ip: "198.51.100.24",
    },
    {
      daysAgo: 19,
      actor: priya,
      action: "organization.sso_domain_verified",
      targetType: "organization",
      targetLabel: "Northwind Studio",
      details: { domain: "northwind.example" },
      ip: "198.51.100.24",
    },
    {
      daysAgo: 6,
      actor: jordan,
      action: "organization.updated",
      targetType: "organization",
      targetLabel: "Northwind Studio",
      details: { name: "Northwind Studio" },
    },
  ];
  await db.insert(schema.auditLog).values(
    entries.map((entry, index) => ({
      id: `sample_audit_northwind_${index}`,
      createdAt: new Date(
        now.getTime() - entry.daysAgo * day + (9 + index) * 3_600_000,
      ),
      actorId: entry.actor === "Stripe" ? stripeActorId : idOf(entry.actor),
      actorEmail: entry.actor,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetType === "organization" ? orgId : null,
      targetLabel: entry.targetLabel,
      details: entry.details ?? {},
      ipAddress: entry.ip === "" ? null : (entry.ip ?? "203.0.113.12"),
      userAgent: entry.actor === "Stripe" ? null : browser,
      organizationId: orgId,
    })),
  );
}

/** Where visitors land, and how often. */
const landings = [
  ["/", 30],
  ["/pricing", 9],
  ["/answers/how-long-should-an-ab-test-run", 8],
  ["/tools/ab-test-sample-size", 7],
  ["/compare/starter-vs-building-it-yourself", 6],
  ["/answers/how-to-get-found-by-ai-assistants", 5],
  ["/blog/affiliate-program-built-in", 5],
  ["/tools/saas-revenue-calculator", 4],
  ["/glossary", 3],
  ["/alternatives", 3],
  ["/guides/deploy-to-railway", 3],
  ["/answers/what-to-ab-test-first", 3],
  ["/blog/pages-without-a-deploy", 2],
  ["/features", 2],
  ["/courses/zero-to-one-growth", 2],
  ["/shop", 2],
  ["/docs", 2],
] as const;
/** Where they go next. */
const nextPages = [
  ["/pricing", 10],
  ["/features", 5],
  ["/", 4],
  ["/docs", 3],
  ["/sign-up", 3],
  ["/answers", 2],
  ["/customers/this-site", 2],
  ["/about", 1],
  ["/contact", 1],
] as const;
const referrers = [
  [null, 34],
  ["google.com", 30],
  ["chatgpt.com", 8],
  ["news.ycombinator.com", 6],
  ["linkedin.com", 6],
  ["bing.com", 4],
  ["x.com", 4],
  ["github.com", 3],
  ["perplexity.ai", 3],
  ["reddit.com", 2],
] as const;

/**
 * 90 days of visits: page views, engaged views, clicks and a few goals,
 * the first touch of every visitor (some of whom signed up and paid, as
 * the sample customers did) and a quarter of their page loads' speed.
 */
async function analytics(db: Database, now: Date) {
  const random = generator(104);
  const events: (typeof schema.analyticsEvents.$inferInsert)[] = [];
  const touches: (typeof schema.firstTouches.$inferInsert)[] = [];
  const vitals: (typeof schema.webVitals.$inferInsert)[] = [];
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  let visitor = 0;
  let session = 0;
  const returning: string[] = [];
  for (let back = 89; back >= 0; back--) {
    const date = new Date(today - back * day);
    const weekday = date.getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    // Growing over the quarter, quieter at weekends.
    const base = 70 + (89 - back) * 1.1;
    const count = Math.round(
      base * (weekend ? 0.62 : 1) * (0.85 + random() * 0.3),
    );
    for (let n = 0; n < count; n++) {
      session += 1;
      // One session in six is someone coming back.
      const again = returning.length > 50 && random() < 0.17;
      const visitorId = again
        ? (returning[Math.floor(random() * returning.length)] as string)
        : `sample_v_${++visitor}`;
      if (!again && random() < 0.3) returning.push(visitorId);
      const sessionId = `sample_s_${session}`;
      const hour = 7 + Math.floor(random() * 15);
      let at = today - back * day + hour * 3_600_000 + random() * 3_600_000;
      if (at > now.getTime()) at = now.getTime() - random() * 3_600_000;
      const landing = pick(random, landings);
      const referrer = pick(random, referrers);
      const tagged = random() < 0.08;
      const utm: Record<string, string> = tagged
        ? {
            utm_source: "newsletter",
            utm_medium: "email",
            utm_campaign: "launch-week",
          }
        : {};
      if (!again)
        touches.push({
          visitorId,
          landingPath: landing,
          referrer,
          utm,
          firstSeenAt: new Date(at),
        });
      const views = 1 + Math.floor(random() ** 1.6 * 4.5);
      let path: string = landing;
      for (let view = 0; view < views; view++) {
        events.push({
          id: `sample_e_${session}_${view}_v`,
          name: "page_viewed",
          source: "client",
          visitorId,
          sessionId,
          path,
          referrer: view === 0 ? referrer : null,
          properties: view === 0 ? utm : {},
          occurredAt: new Date(at),
        });
        if (random() < 0.25) {
          const device = random() < 0.38 ? "mobile" : "desktop";
          // The home page carries a heavy hero image; the tools page
          // works harder on each key.
          const slow =
            path === "/" ? 1.35 : path.startsWith("/tools") ? 1.1 : 1;
          const phone = device === "mobile" ? 1.45 : 1;
          const spread = () => 0.55 + random() ** 1.4 * 1.5;
          for (const [metric, typical] of [
            ["LCP", 1200 * slow * phone],
            ["CLS", path === "/" ? 0.06 : 0.02],
            ["INP", (path.startsWith("/tools") ? 170 : 85) * phone],
            ["TTFB", 320],
          ] as const)
            if (metric !== "INP" || random() < 0.6)
              vitals.push({
                id: `sample_w_${session}_${view}_${metric}`,
                metric,
                value:
                  metric === "CLS"
                    ? Math.round(typical * spread() * 1000) / 1000
                    : Math.round(typical * spread()),
                path,
                device,
                occurredAt: new Date(at + 2000),
              });
        }
        const stays = views > 1 || random() < 0.42;
        if (stays) {
          at += 10_000 + random() * 50_000;
          events.push({
            id: `sample_e_${session}_${view}_e`,
            name: "page_engaged",
            source: "client",
            visitorId,
            sessionId,
            path,
            referrer: null,
            properties: {},
            occurredAt: new Date(at),
          });
        }
        if (path.startsWith("/tools") && random() < 0.55)
          events.push({
            id: `sample_e_${session}_${view}_t`,
            name: "tool_used",
            source: "client",
            visitorId,
            sessionId,
            path,
            referrer: null,
            properties: { slug: path.split("/")[2] ?? "" },
            occurredAt: new Date(at + 4000),
          });
        if (view < views - 1) {
          const next = pick(random, nextPages);
          events.push({
            id: `sample_e_${session}_${view}_c`,
            name: "link_clicked",
            source: "client",
            visitorId,
            sessionId,
            path,
            referrer: null,
            properties: { href: next, external: false },
            occurredAt: new Date(at + 1000),
          });
          path = next;
          at += 5_000 + random() * 40_000;
        }
      }
      if (random() < 0.012)
        events.push({
          id: `sample_e_${session}_sub`,
          name: "subscribed",
          source: "client",
          visitorId,
          sessionId,
          path,
          referrer: null,
          properties: { source: "footer" },
          occurredAt: new Date(at + 3000),
        });
    }
  }
  // The sample customers' first visits: the people the affiliate referred
  // landed on the affiliate page; the paying ones' organisations paid.
  const customers = await db
    .select({
      userId: schema.member.userId,
      organizationId: schema.member.organizationId,
      createdAt: schema.member.createdAt,
    })
    .from(schema.member);
  const paying = new Set(
    (
      await db
        .select({ organizationId: schema.subscriptions.organizationId })
        .from(schema.subscriptions)
    ).map((row) => row.organizationId),
  );
  const seen = new Set<string>();
  let linked = 0;
  for (const customer of customers) {
    if (!customer.organizationId.startsWith("sample_org_")) continue;
    if (seen.has(customer.userId)) continue;
    seen.add(customer.userId);
    const touch = touches[touches.length - 1 - linked * 37];
    if (!touch) break;
    touch.userId = customer.userId;
    touch.signedUpAt = customer.createdAt;
    touch.firstSeenAt = new Date(
      Math.min(
        (touch.firstSeenAt as Date).getTime(),
        customer.createdAt.getTime() - 3_600_000,
      ),
    );
    if (paying.has(customer.organizationId)) {
      touch.organizationId = customer.organizationId;
      touch.paidAt = new Date(customer.createdAt.getTime() + 2 * day);
    }
    linked += 1;
  }
  for (let start = 0; start < events.length; start += 2000)
    await db
      .insert(schema.analyticsEvents)
      .values(events.slice(start, start + 2000));
  for (let start = 0; start < touches.length; start += 2000)
    await db
      .insert(schema.firstTouches)
      .values(touches.slice(start, start + 2000));
  for (let start = 0; start < vitals.length; start += 2000)
    await db.insert(schema.webVitals).values(vitals.slice(start, start + 2000));
}

/** Subscribers, enquiries and download requests from the last 90 days. */
async function audience(db: Database, now: Date) {
  const random = generator(27);
  const ago = (days: number) =>
    new Date(now.getTime() - days * day - random() * 8 * 3_600_000);
  const names = [
    "amelia.hart",
    "tom.okafor",
    "ines.moreau",
    "sam.whitlock",
    "priyanka.rao",
    "felix.brandt",
    "nora.lindgren",
    "kai.tanaka",
    "lucy.adebayo",
    "matt.oconnor",
    "elena.petrova",
    "jonas.weiss",
    "maya.cohen",
    "oliver.grant",
    "sara.costa",
    "dev.malhotra",
    "hana.kim",
    "luis.ortega",
    "freya.nilsen",
    "adam.price",
    "zoe.laurent",
    "ben.asante",
    "clara.ruiz",
    "theo.wright",
    "aisha.bello",
    "max.fischer",
    "rosa.mendes",
    "will.chen",
    "ella.murphy",
    "yusuf.demir",
    "lily.evans",
    "arjun.mehta",
  ];
  const domains = [
    "gmail.example",
    "fastmail.example",
    "studio.example",
    "outlook.example",
    "proton.example",
  ];
  const sources = [
    ["footer", 5],
    ["home-hero", 3],
    ["download", 3],
    ["glossary", 1],
    ["tool", 2],
  ] as const;
  const subscriberRows: (typeof schema.subscribers.$inferInsert)[] = names.map(
    (name, index) => {
      const created = ago(Math.floor(random() ** 1.3 * 88));
      const status = pick(random, [
        ["confirmed", 7],
        ["pending", 2],
        ["unsubscribed", 1],
      ] as const);
      const source = pick(random, sources);
      return {
        id: `sample_subscriber_${index}`,
        email: `${name}@${domains[index % domains.length]}`,
        status,
        consentText:
          "Send me the release notes. I can unsubscribe in one click.",
        consentAt: created,
        source,
        firstPage: pick(random, landings),
        referrer: pick(random, referrers),
        confirmTokenHash: token(),
        unsubscribeTokenHash: token(),
        confirmationSentAt: created,
        createdAt: created,
        updatedAt: created,
        confirmedAt:
          status === "pending"
            ? null
            : new Date(created.getTime() + 20 * 60_000),
        unsubscribedAt: status === "unsubscribed" ? ago(2) : null,
      };
    },
  );
  await db.insert(schema.subscribers).values(subscriberRows);

  const enquiries = [
    {
      name: "Amelia Hart",
      email: "amelia@harborline.example",
      company: "Harborline",
      topic: "Sales",
      message:
        "We're a team of six moving off a WordPress site. Could you walk us through the Team plan and how the page editor handles our existing blog?",
      page: "/pricing",
      daysAgo: 1,
      handled: false,
    },
    {
      name: "Felix Brandt",
      email: "felix@kitewire.example",
      company: "Kitewire",
      topic: "Partnerships",
      message:
        "I run a newsletter for B2B founders and would like to join the affiliate programme. Is there a minimum audience size?",
      page: "/partners",
      daysAgo: 2,
      handled: false,
    },
    {
      name: "Nora Lindgren",
      email: "nora@fjord.example",
      company: "Fjord Analytics",
      topic: "Support",
      message:
        "Our SSO is through Microsoft Entra. Does single sign-on work with a tenant-specific issuer?",
      page: "/docs/single-sign-on-and-the-audit-log",
      daysAgo: 4,
      handled: false,
    },
    {
      name: "Tom Okafor",
      email: "tom@relay.example",
      company: "Relay Health",
      topic: "Sales",
      message:
        "Do you offer annual billing on the Team plan? We'd like one invoice for the year.",
      page: "/pricing",
      daysAgo: 7,
      handled: true,
    },
    {
      name: "Ines Moreau",
      email: "ines@atelier.example",
      company: "Atelier Nord",
      topic: "Support",
      message:
        "Can the store sell digital downloads only, with no shipping address at checkout?",
      page: "/shop",
      daysAgo: 11,
      handled: true,
    },
    {
      name: "Sam Whitlock",
      email: "sam@ledgerpine.example",
      company: "Ledgerpine",
      topic: "Sales",
      message:
        "We'd like a demo of the A/B testing for our pricing page before we commit.",
      page: "/use-cases/pricing-page-tests",
      daysAgo: 16,
      handled: true,
    },
  ];
  await db.insert(schema.enquiries).values(
    enquiries.map((enquiry, index) => ({
      id: `sample_enquiry_${index}`,
      name: enquiry.name,
      email: enquiry.email,
      company: enquiry.company,
      website: null,
      topic: enquiry.topic,
      message: enquiry.message,
      page: enquiry.page,
      status: enquiry.handled ? "handled" : "new",
      createdAt: ago(enquiry.daysAgo),
      handledAt: enquiry.handled ? ago(enquiry.daysAgo - 0.5) : null,
    })),
  );

  // The site template brought its own launch checklist (PRD 106); the
  // clips show this one, with its requests.
  await db
    .delete(schema.downloads)
    .where(eq(schema.downloads.slug, "launch-checklist"));
  await db.insert(schema.downloads).values({
    id: "sample_download_launch_checklist",
    slug: "launch-checklist",
    title: "The launch checklist",
    description: "Forty things to check before you take your first payment.",
    url: "/media/launch-checklist.pdf",
    createdAt: ago(90),
    updatedAt: ago(90),
  });
  const fromDownloads = subscriberRows.filter(
    (row) => row.source === "download",
  );
  await db.insert(schema.downloadRequests).values(
    fromDownloads.map((row, index) => ({
      id: `sample_download_request_${index}`,
      downloadId: "sample_download_launch_checklist",
      subscriberId: row.id as string,
      tokenHash: token(),
      source: "guides",
      page: "/guides",
      createdAt: row.createdAt as Date,
      sentAt: row.createdAt as Date,
      firstOpenedAt:
        index % 3 === 2
          ? null
          : new Date((row.createdAt as Date).getTime() + 5 * 60_000),
    })),
  );
}

/**
 * A finished test of the home page's headline, the sample test's new
 * headline against the page: a little behind overall, well ahead on phones.
 */
async function phoneHeadlineTest(db: Database, now: Date) {
  const [sample] = await db
    .select()
    .from(schema.experimentVariants)
    .where(eq(schema.experimentVariants.id, sampleTour.variantId));
  const [test] = await db
    .select({ pageId: schema.experiments.pageId })
    .from(schema.experiments)
    .where(eq(schema.experiments.id, sampleTour.experimentId));
  if (!sample?.content || !test) return;
  const id = "stage_outcome_headline_test";
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const firstDay = today - 45 * day;
  const startedAt = new Date(firstDay + 7 * 3_600_000);
  const endedAt = new Date(startedAt.getTime() + 14 * day);
  const createdAt = new Date(startedAt.getTime() - 3_600_000);
  await db.insert(schema.experiments).values({
    id,
    name: "Outcome-first headline",
    hypothesis:
      "A headline that leads with the outcome gets more visitors to create an account.",
    kind: "page",
    status: "completed",
    allocation: "split",
    reward: "conversions",
    context: null,
    goal: {
      type: "events",
      match: "any",
      events: [{ name: "account.created" }],
    },
    pageId: test.pageId,
    winnerVariantId: null,
    startedAt,
    endedAt,
    createdBy: null,
    createdAt,
    updatedAt: endedAt,
  });
  const variants = {
    a: `${id}_a`,
    b: `${id}_b`,
  } as const;
  await db.insert(schema.experimentVariants).values([
    {
      id: variants.a,
      experimentId: id,
      key: "a",
      name: "Control",
      weight: 50,
      content: null,
      base: null,
      position: 0,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: variants.b,
      experimentId: id,
      key: "b",
      name: "Outcome headline",
      weight: 50,
      content: sample.content,
      base: sample.base,
      position: 1,
      createdAt,
      updatedAt: createdAt,
    },
  ]);
  // Sign-up rates by device: the control wins on desktops, the new
  // headline on phones, and overall it's close. Conversions come at these
  // rates exactly, so chance can't swap the leaders.
  const rates = {
    desktop: { a: 0.046, b: 0.033 },
    phone: { a: 0.024, b: 0.046 },
    tablet: { a: 0.02, b: 0.021 },
  } as const;
  const countries = [
    ["US", 34],
    ["GB", 18],
    ["DE", 11],
    ["CA", 8],
    ["FR", 7],
    ["NL", 6],
    ["AU", 6],
    ["SE", 4],
    ["ES", 3],
    ["IN", 3],
  ] as const;
  const random = generator(61);
  const rows: (typeof schema.experimentAssignments.$inferInsert)[] = [];
  const owed = new Map<string, number>();
  let n = 0;
  for (let date = 0; date < 14; date++) {
    const start = firstDay + date * day;
    const weekday = new Date(start).getUTCDay();
    const traffic =
      (weekday === 0 || weekday === 6 ? 150 : 215) * (0.9 + random() * 0.2);
    for (const key of ["a", "b"] as const)
      for (let visitor = 0; visitor < traffic / 2; visitor++) {
        n += 1;
        const roll = random();
        const device =
          roll < 0.58 ? "desktop" : roll < 0.94 ? "phone" : "tablet";
        const where = random();
        const assignedAt = new Date(
          start + 7 * 3_600_000 + random() * 15 * 3_600_000,
        );
        const due = (owed.get(device + key) ?? 0.5) + rates[device][key];
        owed.set(device + key, due >= 1 ? due - 1 : due);
        rows.push({
          id: `${id}_asg_${n}`,
          experimentId: id,
          variantId: variants[key],
          visitorId: `${id}_visitor_${n}`,
          userId: null,
          device,
          source:
            where < 0.44
              ? "search"
              : where < 0.74
                ? "direct"
                : where < 0.88
                  ? "social"
                  : "other",
          country: pick(random, countries),
          revenue: null,
          currency: null,
          assignedAt,
          convertedAt:
            due >= 1
              ? new Date(assignedAt.getTime() + (2 + random() * 88) * 60_000)
              : null,
        });
      }
  }
  for (let start = 0; start < rows.length; start += 1000)
    await db
      .insert(schema.experimentAssignments)
      .values(rows.slice(start, start + 1000));
}

/** An agent's call to a tool set to Approval, waiting for an admin. */
async function agentProposal(db: Database, adminId: string, now: Date) {
  await db.insert(schema.agentToolProposals).values({
    id: "stage_agent_proposal_cta",
    tool: "create_experiment",
    input: {
      page: "/pricing",
      name: "Pricing call to action",
      hypothesis:
        "Saying what the trial gives on the pricing page's main button gets more visitors to start one.",
      change: "cta",
      text: "Start your 14-day trial",
      goal: "signup",
    },
    userId: adminId,
    source: "mcp",
    status: "pending",
    createdAt: new Date(now.getTime() - 38 * 60_000),
  });
}

/**
 * Three weeks of agents' calls to the MCP server, written as the server
 * writes them (PRD 113): admins' sessions from Claude Code (which names its
 * conversation), Cursor and VS Code, visitors' agents reading the public
 * tools, and a client nobody knows. Cursor 2.3 keeps asking for a
 * create_page tool that doesn't exist. Finished days are rolled up, as the
 * server's hourly upkeep does.
 */
async function mcpUsage(db: Database, adminId: string, now: Date) {
  const random = generator(113);
  type Client = [name: string, version: string];
  const clients: (readonly [Client, number])[] = [
    [["claude-code", "2.1.4"], 5],
    [["cursor-vscode", "2.3.1"], 3],
    [["Visual Studio Code", "1.107.0"], 1.5],
    [[sampleMcpClient, "0.4.0"], 0.5],
  ];
  // name, weight, typical duration (ms), chance it fails and how.
  type Tool = [name: string, ms: number, fails: number, as: string];
  const adminTools: (readonly [Tool, number])[] = [
    [["get_experiments_dashboard", 90, 0.01, "internal_error"], 6],
    [["get_experiment_results", 140, 0.05, "not_found"], 5],
    [["get_page_text", 70, 0.02, "not_found"], 4],
    [["propose_page_edit", 260, 0.08, "invalid_input"], 2],
    [["list_form_submissions", 120, 0.02, "invalid_input"], 2],
    [["get_site_audit", 380, 0.03, "timeout"], 1],
  ];
  const publicTools: (readonly [Tool, number])[] = [
    [["list_site_pages", 30, 0, "tool_error"], 3],
    [["get_pricing", 25, 0, "tool_error"], 2],
  ];
  const codes: Record<string, [string, string]> = {
    not_found: ["NOT_FOUND", "No page or experiment has that id"],
    invalid_input: ["INVALID_INPUT", "fields: Expected an object"],
    internal_error: ["INTERNAL_ERROR", "Something went wrong"],
    timeout: ["TOOL_ERROR", "The tool ran past its time limit"],
    unknown_tool: ["NOT_FOUND", "No such tool"],
  };
  const visitors = ["n:sample_visitor_a", "n:sample_visitor_b"];
  const rows: (typeof schema.agentToolCalls.$inferInsert)[] = [];
  const lists = new Map<string, number>();
  for (let ago = 20; ago >= 0; ago--) {
    const dayStart = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - ago,
    );
    const sessions = 6 + Math.floor(random() * 6) + (20 - ago) / 4;
    for (let n = 0; n < sessions; n++) {
      const [clientName, clientVersion] = pick(random, clients);
      const harness = detectHarness({ clientName });
      const visitor = random() < 0.25;
      const callerKey = visitor
        ? (visitors[n % visitors.length] as string)
        : `u:${adminId}`;
      const sessionKey =
        harness === "Claude Code"
          ? `c:sample_${ago}_${n}`
          : `d:sample_${ago}_${n}`;
      let at = dayStart + (7 + random() * 12) * 3_600_000;
      const length = 3 + Math.floor(random() * 8);
      for (let call = 0; call < length && at < now.getTime(); call++) {
        const asks =
          harness === "Cursor" && !visitor && random() < 0.12
            ? (["create_page", 3, 1, "unknown_tool"] as Tool)
            : pick(random, visitor ? publicTools : adminTools);
        const [tool, ms, fails, as] = asks;
        const failed = random() < fails;
        const durationMs =
          as === "timeout" && failed
            ? 10_000
            : Math.round(ms * (0.5 + random() ** 2 * 3));
        const [errorCode, errorMessage] = failed
          ? (codes[as] ?? ["TOOL_ERROR", "The tool failed"])
          : [null, null];
        rows.push({
          id: `sample_mcp_${rows.length}`,
          tool,
          userId: visitor ? null : adminId,
          audience: visitor ? "public" : "admin",
          source: "mcp",
          ok: !failed,
          durationMs,
          errorCode,
          clientName,
          clientVersion,
          harness,
          protocolVersion:
            harness === "Claude Code" ? "2026-07-28" : "2025-06-18",
          errorType: failed ? as : null,
          errorMessage,
          callerKey,
          sessionKey,
          argKeys:
            tool === "get_experiment_results"
              ? ["experimentId"]
              : tool === "get_page_text" || tool === "propose_page_edit"
                ? ["path", "language"]
                : [],
          createdAt: new Date(at),
        });
        at += (20 + random() * 220) * 1000;
      }
      // Each session lists the tools first; legacy clients say hello too.
      const day = dayOf(dayStart);
      const methods =
        harness === "Claude Code"
          ? ["tools/list"]
          : ["initialize", "tools/list"];
      for (const method of methods) {
        const key = [day, harness, clientVersion, method].join("\n");
        lists.set(key, (lists.get(key) ?? 0) + 1);
      }
    }
  }
  for (let start = 0; start < rows.length; start += 500)
    await db
      .insert(schema.agentToolCalls)
      .values(rows.slice(start, start + 500));
  await db
    .insert(schema.mcpListCounts)
    .values(
      [...lists].map(([key, count]) => {
        const [day, harness, clientVersion, method] = key.split("\n");
        return {
          day: day as string,
          harness: harness as string,
          clientVersion: clientVersion as string,
          method: method as string,
          count,
        };
      }),
    )
    // Added to any the server counted today while staging.
    .onConflictDoUpdate({
      target: [
        schema.mcpListCounts.day,
        schema.mcpListCounts.harness,
        schema.mcpListCounts.clientVersion,
        schema.mcpListCounts.method,
      ],
      set: { count: sql`${schema.mcpListCounts.count} + excluded.count` },
    });
  // Every seeded day again, not just the last two: a second seed changes
  // days already rolled up.
  await rollUp(db, now, { from: new Date(now.getTime() - 20 * day) });
}

/**
 * A CRM's webhook, with the first payments it was sent: one answered on
 * the second try. Its address is on the reserved .example domain.
 */
async function webhookHistory(db: Database, adminId: string, now: Date) {
  const endpointId = "sample_webhook_crm";
  const ago = (days: number, minutes = 0) =>
    new Date(now.getTime() - days * day + minutes * 60_000);
  await db.insert(schema.webhookEndpoints).values({
    id: endpointId,
    url: "https://hooks.northwind.example/crm/new-customer",
    description: "New paying customers to the CRM",
    events: ["payment.first"],
    secret: `whsec_${token().slice(0, 32)}`,
    createdBy: adminId,
    createdAt: ago(70),
    updatedAt: ago(70),
  });
  const paid = [
    {
      key: "jack-thompson",
      org: "sample_org_jack-thompson",
      plan: "pro",
      amount: 1900,
      daysAgo: 68,
    },
    { key: "demo", org: orgId, plan: "team", amount: 5000, daysAgo: 64 },
    {
      key: "lucas-silva",
      org: "sample_org_lucas-silva",
      plan: "team",
      amount: 4000,
      daysAgo: 52,
    },
    {
      key: "isla-campbell",
      org: "sample_org_isla-campbell",
      plan: "pro",
      amount: 1900,
      daysAgo: 25,
      // Within the delivery log's 30 days, so the retry shows there.
      failedFirst: true,
    },
    {
      key: "zara-ahmed",
      org: "sample_org_zara-ahmed",
      plan: "pro",
      amount: 1900,
      daysAgo: 9,
    },
  ];
  for (const [index, each] of paid.entries()) {
    const [organization] = await db
      .select({ name: schema.organization.name })
      .from(schema.organization)
      .where(eq(schema.organization.id, each.org));
    const created = ago(each.daysAgo, 2);
    const eventId = `sample_evt_payment_first_${each.key}`;
    await db.insert(schema.webhookEvents).values({
      id: eventId,
      type: "payment.first",
      key: `payment.first:${each.org}`,
      payload: {
        id: eventId,
        type: "payment.first",
        created: seconds(created),
        data: {
          organization: { id: each.org, name: organization?.name ?? null },
          invoice: {
            id: `sample_in_${each.key}`,
            amount: each.amount,
            tax: 0,
            currency: "usd",
            plan: each.plan,
            paidAt: ago(each.daysAgo, 1).toISOString(),
          },
        },
      },
      createdAt: created,
    });
    const deliveryId = `sample_whd_${each.key}`;
    const tries = each.failedFirst ? 2 : 1;
    const deliveredAt = new Date(
      created.getTime() + (tries === 2 ? 61_000 : 900),
    );
    await db.insert(schema.webhookDeliveries).values({
      id: deliveryId,
      endpointId,
      eventId,
      status: "delivered",
      attempts: tries,
      nextAttemptAt: null,
      lastStatusCode: 200,
      deliveredAt,
      createdAt: created,
    });
    for (let attempt = 1; attempt <= tries; attempt++) {
      const failed = attempt < tries;
      await db.insert(schema.webhookAttempts).values({
        id: `sample_wha_${each.key}_${attempt}`,
        deliveryId,
        attempt,
        statusCode: failed ? 503 : 200,
        responseSnippet: failed
          ? "Service Unavailable"
          : `{"ok":true,"contact":"crm_${4810 + index}"}`,
        durationMs: failed ? 10_000 : 180 + index * 37,
        createdAt: failed ? new Date(created.getTime() + 800) : deliveredAt,
      });
    }
  }
}
