/*
 * Showcase sample data for the demo site's newer SaaS & creator modules:
 * Bookings, Roadmap, Feature Flags, Customer Health (NPS & snapshots),
 * Credits Ledger, Verified Reviews, Comments, Gift Memberships, Paywalls,
 * Video Analytics, and Automation Flows.
 *
 * Every row uses a deterministic `sample_` id (so re-running `--apply` inserts
 * nothing, the demo privacy layer keeps names readable, and `--remove` deletes
 * everything cleanly). Zero emails are queued (`mailPending: null`,
 * `emailedAt: now`, `sentAt: now`, flows `status: "off"`) and Stripe is never
 * called.
 */
import {
  flowStarters,
  overlayFolder,
  overlayStarterContent,
  overlayStarterSettings,
  sampleDataPrefix,
} from "@repo/contracts";
import {
  type Database,
  inArray,
  like,
  schema,
  type Transaction,
} from "@repo/db";
import { seeded } from "../experiments/stats.js";

const dayMs = 24 * 60 * 60 * 1000;
const hourMs = 60 * 60 * 1000;

export type SampleShowcaseResult = {
  bookingTypes: number;
  bookings: number;
  roadmapItems: number;
  roadmapVotes: number;
  roadmapComments: number;
  flags: number;
  npsResponses: number;
  healthSnapshots: number;
  creditLedger: number;
  reviews: number;
  comments: number;
  gifts: number;
  paywalls: number;
  videos: number;
  videoViews: number;
  flows: number;
  flowRuns: number;
};

const sampleBookingTypeIds = [
  "sample_bt_discovery",
  "sample_bt_architecture",
  "sample_bt_workshop",
] as const;

const sampleBookingIds = [
  "sample_booking_1",
  "sample_booking_2",
  "sample_booking_3",
  "sample_booking_4",
  "sample_booking_5",
] as const;

const sampleRoadmapIds = [
  "sample_rm_ai_analytics",
  "sample_rm_mor_checkout",
  "sample_rm_scim_sync",
  "sample_rm_slack_digest",
  "sample_rm_custom_domains",
  "sample_rm_mobile_editor",
  "sample_rm_usage_alerts",
] as const;

const sampleFlagIds = [
  "sample_flag_ai_analytics",
  "sample_flag_new_onboarding",
  "sample_flag_team_sso_scim",
  "sample_flag_canvas_v2",
  "sample_flag_legacy_csv",
] as const;

const sampleNpsIds = [
  "sample_nps_1",
  "sample_nps_2",
  "sample_nps_3",
  "sample_nps_4",
  "sample_nps_5",
  "sample_nps_6",
  "sample_nps_7",
  "sample_nps_8",
] as const;

const sampleCreditLedgerIds = [
  "sample_cred_1",
  "sample_cred_2",
  "sample_cred_3",
  "sample_cred_4",
  "sample_cred_5",
  "sample_cred_6",
  "sample_cred_7",
  "sample_cred_8",
  "sample_cred_9",
  "sample_cred_10",
] as const;

const sampleReviewIds = [
  "sample_rev_community_1",
  "sample_rev_community_2",
  "sample_rev_product_1",
  "sample_rev_product_2",
  "sample_rev_course_1",
] as const;

const sampleCommentIds = [
  "sample_cmt_1",
  "sample_cmt_2",
  "sample_cmt_3",
  "sample_cmt_4",
  "sample_cmt_5",
] as const;

const sampleGiftIds = [
  "sample_gift_1",
  "sample_gift_2",
  "sample_gift_3",
  "sample_gift_4",
] as const;

const samplePaywallId = "sample_overlay_paywall";

const sampleVideoKeys = [
  "media:00000000000000000000000000000001",
  "media:00000000000000000000000000000002",
  "media:00000000000000000000000000000003",
] as const;

const sampleFlowIds = [
  "sample_flow_onboarding",
  "sample_flow_upgrade_nudge",
] as const;

function nextWeekdaySlot(now: Date, daysAhead: number, hourUtc: number): Date {
  const d = new Date(now.getTime() + daysAhead * dayMs);
  d.setUTCHours(hourUtc, 0, 0, 0);
  const dow = d.getUTCDay();
  if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
  if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
  return d;
}

export async function applySampleShowcase(
  db: Database,
  options: { now?: Date } = {},
): Promise<SampleShowcaseResult> {
  const now = options.now ?? new Date();
  const ago = (days: number) => new Date(now.getTime() - days * dayMs);

  // Discover existing sample users & orgs (written by sample-affiliate.ts) plus
  // any existing store products, course lessons, and newsletter posts.
  const [sampleUsers, sampleOrgs, products, courses, lessons, posts] =
    await Promise.all([
      db
        .select({
          id: schema.user.id,
          name: schema.user.name,
          email: schema.user.email,
        })
        .from(schema.user)
        .where(like(schema.user.id, `${sampleDataPrefix}%`))
        .limit(12),
      db
        .select({ id: schema.organization.id, name: schema.organization.name })
        .from(schema.organization)
        .where(like(schema.organization.id, `${sampleDataPrefix}%`))
        .limit(12),
      db
        .select({ id: schema.storeProducts.id })
        .from(schema.storeProducts)
        .limit(3),
      db.select({ id: schema.courses.id }).from(schema.courses).limit(2),
      db
        .select({ id: schema.courseLessons.id })
        .from(schema.courseLessons)
        .limit(2),
      db
        .select({ id: schema.newsletterPosts.id })
        .from(schema.newsletterPosts)
        .limit(2),
    ]);

  const userAt = (i: number) =>
    sampleUsers[i % Math.max(1, sampleUsers.length)];
  const orgAt = (i: number) => sampleOrgs[i % Math.max(1, sampleOrgs.length)];
  const primaryOrg = orgAt(0);

  // 1. Bookings (host schedule, 3 booking types, 5 sessions)
  await db
    .insert(schema.bookingSettings)
    .values({
      id: "default",
      timeZone: "Europe/London",
      weekly: {
        "1": [{ start: "09:00", end: "17:00" }],
        "2": [{ start: "09:00", end: "17:00" }],
        "3": [{ start: "09:00", end: "17:00" }],
        "4": [{ start: "09:00", end: "17:00" }],
        "5": [{ start: "09:00", end: "15:00" }],
        "6": [],
        "7": [],
      },
    })
    .onConflictDoNothing({ target: schema.bookingSettings.id });

  const insertedBookingTypes = await db
    .insert(schema.bookingTypes)
    .values([
      {
        id: sampleBookingTypeIds[0],
        slug: "sample-discovery-call",
        title: "30-min Discovery Call",
        description:
          "Walk through your product goals, module selection, and launch timeline.",
        minutes: 30,
        price: 0,
        meetingUrl: "https://meet.example.com/sample-discovery",
        bufferMinutes: 15,
        noticeMinutes: 240,
        horizonDays: 30,
        cutoffHours: 12,
        reminders: [1440, 60],
        remindHost: false,
        status: "active",
        position: 0,
        createdAt: ago(45),
      },
      {
        id: sampleBookingTypeIds[1],
        slug: "sample-architecture-review",
        title: "60-min Architecture Review",
        description:
          "Deep dive on custom app schemas, billing flows, and upgrade boundaries.",
        minutes: 60,
        price: 15_000,
        meetingUrl: "https://meet.example.com/sample-architecture",
        bufferMinutes: 15,
        noticeMinutes: 720,
        horizonDays: 45,
        cutoffHours: 24,
        reminders: [1440, 60],
        remindHost: false,
        status: "active",
        position: 1,
        createdAt: ago(38),
      },
      {
        id: sampleBookingTypeIds[2],
        slug: "sample-launch-workshop",
        title: "90-min Launch Sprint Workshop",
        description:
          "Hands-on working session to configure payments, SEO, and analytics.",
        minutes: 90,
        price: 25_000,
        meetingUrl: "https://meet.example.com/sample-workshop",
        bufferMinutes: 30,
        noticeMinutes: 1440,
        horizonDays: 60,
        cutoffHours: 24,
        reminders: [1440, 120],
        remindHost: false,
        status: "active",
        position: 2,
        createdAt: ago(25),
      },
    ])
    .onConflictDoNothing({ target: schema.bookingTypes.id })
    .returning({ id: schema.bookingTypes.id });

  const slot1 = nextWeekdaySlot(now, 2, 10);
  const slot2 = nextWeekdaySlot(now, 4, 14);
  const slot3 = nextWeekdaySlot(now, 7, 11);
  const past1 = new Date(ago(5).getTime());
  past1.setUTCHours(10, 0, 0, 0);
  const past2 = new Date(ago(9).getTime());
  past2.setUTCHours(15, 0, 0, 0);

  const insertedBookings = await db
    .insert(schema.bookings)
    .values([
      {
        id: sampleBookingIds[0],
        typeId: sampleBookingTypeIds[0],
        title: "30-min Discovery Call",
        minutes: 30,
        bufferMinutes: 15,
        meetingUrl: "https://meet.example.com/sample-discovery",
        startsAt: slot1,
        endsAt: new Date(slot1.getTime() + 30 * 60_000),
        status: "confirmed",
        name: userAt(0)?.name ?? "Alex Morgan",
        email: userAt(0)?.email ?? "sample-alex@example.com",
        timeZone: "Europe/London",
        note: "Planning our SaaS launch on the B2B preset.",
        price: 0,
        userId: userAt(0)?.id ?? null,
        mailPending: null,
        mailedAt: ago(2),
        createdAt: ago(2),
      },
      {
        id: sampleBookingIds[1],
        typeId: sampleBookingTypeIds[1],
        title: "60-min Architecture Review",
        minutes: 60,
        bufferMinutes: 15,
        meetingUrl: "https://meet.example.com/sample-architecture",
        startsAt: slot2,
        endsAt: new Date(slot2.getTime() + 60 * 60_000),
        status: "confirmed",
        name: userAt(1)?.name ?? "Sofia Rossi",
        email: userAt(1)?.email ?? "sample-sofia@example.com",
        timeZone: "Europe/Rome",
        note: "Reviewing custom app.* Postgres tables and Paddle MoR setup.",
        price: 15_000,
        userId: userAt(1)?.id ?? null,
        mailPending: null,
        mailedAt: ago(3),
        createdAt: ago(3),
      },
      {
        id: sampleBookingIds[2],
        typeId: sampleBookingTypeIds[2],
        title: "90-min Launch Sprint Workshop",
        minutes: 90,
        bufferMinutes: 30,
        meetingUrl: "https://meet.example.com/sample-workshop",
        startsAt: slot3,
        endsAt: new Date(slot3.getTime() + 90 * 60_000),
        status: "confirmed",
        name: userAt(2)?.name ?? "Daniel Kim",
        email: userAt(2)?.email ?? "sample-daniel@example.com",
        timeZone: "America/New_York",
        note: "Setting up AI agent analytics and custom MCP tools.",
        price: 25_000,
        userId: userAt(2)?.id ?? null,
        mailPending: null,
        mailedAt: ago(1),
        createdAt: ago(1),
      },
      {
        id: sampleBookingIds[3],
        typeId: sampleBookingTypeIds[0],
        title: "30-min Discovery Call",
        minutes: 30,
        bufferMinutes: 15,
        meetingUrl: "https://meet.example.com/sample-discovery",
        startsAt: past1,
        endsAt: new Date(past1.getTime() + 30 * 60_000),
        status: "confirmed",
        name: userAt(3)?.name ?? "Omar Haddad",
        email: userAt(3)?.email ?? "sample-omar@example.com",
        timeZone: "Europe/London",
        note: "Completed walkthrough of affiliate commission workflows.",
        price: 0,
        userId: userAt(3)?.id ?? null,
        mailPending: null,
        mailedAt: ago(8),
        createdAt: ago(8),
      },
      {
        id: sampleBookingIds[4],
        typeId: sampleBookingTypeIds[1],
        title: "60-min Architecture Review",
        minutes: 60,
        bufferMinutes: 15,
        meetingUrl: "https://meet.example.com/sample-architecture",
        startsAt: past2,
        endsAt: new Date(past2.getTime() + 60 * 60_000),
        status: "cancelled",
        name: userAt(4)?.name ?? "Chloe Martin",
        email: userAt(4)?.email ?? "sample-chloe@example.com",
        timeZone: "Europe/Paris",
        note: "Rescheduling for next month.",
        price: 15_000,
        userId: userAt(4)?.id ?? null,
        cancelledAt: ago(10),
        cancelReason: "Schedule conflict — moved to next sprint",
        mailPending: null,
        mailedAt: ago(10),
        createdAt: ago(12),
      },
    ])
    .onConflictDoNothing({ target: schema.bookings.id })
    .returning({ id: schema.bookings.id });

  // 2. Roadmap items, votes & official comments
  const insertedRoadmapItems = await db
    .insert(schema.roadmapItems)
    .values([
      {
        id: sampleRoadmapIds[0],
        title: "AI Agent & Crawler Analytics",
        slug: "sample-ai-agent-crawler-analytics",
        description:
          "Track ChatGPT-User, ClaudeBot, PerplexityBot and /llms.txt reads server-side with live robots.txt policy controls.",
        status: "shipped",
        category: "feature",
        authorUserId: userAt(0)?.id ?? null,
        organizationId: orgAt(0)?.id ?? null,
        voteCount: 42,
        isPinned: true,
        isPublic: true,
        shippedAt: ago(1),
        createdAt: ago(28),
      },
      {
        id: sampleRoadmapIds[1],
        title: "Paddle, Lemon Squeezy & Whop Merchant-of-Record Checkout",
        slug: "sample-mor-payment-providers",
        description:
          "Run plans, credit top-ups, bookings, and store checkout with zero Stripe keys required.",
        status: "shipped",
        category: "integration",
        authorUserId: userAt(1)?.id ?? null,
        organizationId: orgAt(1)?.id ?? null,
        voteCount: 38,
        isPinned: false,
        isPublic: true,
        shippedAt: ago(2),
        createdAt: ago(34),
      },
      {
        id: sampleRoadmapIds[2],
        title: "SCIM Directory Sync for Enterprise Teams",
        slug: "sample-scim-directory-sync",
        description:
          "Automatic seat provisioning and deprovisioning from Okta and Entra ID alongside SAML SSO.",
        status: "in_progress",
        category: "feature",
        authorUserId: userAt(2)?.id ?? null,
        organizationId: orgAt(2)?.id ?? null,
        voteCount: 29,
        isPinned: false,
        isPublic: true,
        createdAt: ago(21),
      },
      {
        id: sampleRoadmapIds[3],
        title: "Weekly Slack Digest with AI Search Trends",
        slug: "sample-slack-ai-digest",
        description:
          "Include top AI-crawled pages and AI-to-human referrals inside the weekly Slack operator digest.",
        status: "in_progress",
        category: "improvement",
        authorUserId: userAt(3)?.id ?? null,
        organizationId: orgAt(3)?.id ?? null,
        voteCount: 24,
        isPinned: false,
        isPublic: true,
        createdAt: ago(16),
      },
      {
        id: sampleRoadmapIds[4],
        title: "Per-Workspace Custom Domains",
        slug: "sample-custom-domains",
        description:
          "Let B2B customer organisations map their own portal domain with automated TLS provisioning.",
        status: "planned",
        category: "feature",
        authorUserId: userAt(4)?.id ?? null,
        organizationId: orgAt(4)?.id ?? null,
        voteCount: 31,
        isPinned: false,
        isPublic: true,
        createdAt: ago(19),
      },
      {
        id: sampleRoadmapIds[5],
        title: "Mobile Touch Inspector in Visual Page Editor",
        slug: "sample-mobile-editor-inspector",
        description:
          "Quick text and image edits from tablet and mobile viewports without switching to desktop.",
        status: "planned",
        category: "improvement",
        authorUserId: userAt(5)?.id ?? null,
        organizationId: orgAt(5)?.id ?? null,
        voteCount: 17,
        isPinned: false,
        isPublic: true,
        createdAt: ago(11),
      },
      {
        id: sampleRoadmapIds[6],
        title: "Threshold Alerts for Prepaid Credit Wallets",
        slug: "sample-credit-threshold-alerts",
        description:
          "Trigger automated Slack and webhook notifications before high-usage teams run out of credits.",
        status: "under_review",
        category: "feature",
        authorUserId: userAt(6)?.id ?? null,
        organizationId: orgAt(6)?.id ?? null,
        voteCount: 14,
        isPinned: false,
        isPublic: true,
        createdAt: ago(6),
      },
    ])
    .onConflictDoNothing({ target: schema.roadmapItems.id })
    .returning({ id: schema.roadmapItems.id });

  const voteRows: (typeof schema.roadmapVotes.$inferInsert)[] = [];
  if (sampleUsers.length > 0) {
    for (let i = 0; i < sampleRoadmapIds.length; i++) {
      const itemId = sampleRoadmapIds[i] as string;
      const voters = Math.min(sampleUsers.length, 3 + (i % 3));
      for (let v = 0; v < voters; v++) {
        const u = sampleUsers[(i + v) % sampleUsers.length];
        const o = sampleOrgs[(i + v) % Math.max(1, sampleOrgs.length)];
        if (!u) continue;
        voteRows.push({
          id: `sample_rmv_${i}_${v}`,
          itemId,
          userId: u.id,
          organizationId: o?.id ?? null,
          createdAt: ago(Math.max(1, 20 - i * 2 - v)),
        });
      }
    }
  }
  const insertedVotes = voteRows.length
    ? await db
        .insert(schema.roadmapVotes)
        .values(voteRows)
        .onConflictDoNothing()
        .returning({ id: schema.roadmapVotes.id })
    : [];

  const insertedRoadmapComments = await db
    .insert(schema.roadmapComments)
    .values([
      {
        id: "sample_rmc_1",
        itemId: sampleRoadmapIds[0],
        userId: userAt(0)?.id ?? null,
        body: "Live now under Admin → Analytics → AI agents with one-click robots.txt presets in Site Settings.",
        isOfficial: true,
        createdAt: ago(1),
      },
      {
        id: "sample_rmc_2",
        itemId: sampleRoadmapIds[2],
        userId: userAt(1)?.id ?? null,
        body: "Okta and Entra ID SCIM v2 endpoints are in review and targeting next week's release.",
        isOfficial: true,
        createdAt: ago(4),
      },
    ])
    .onConflictDoNothing({ target: schema.roadmapComments.id })
    .returning({ id: schema.roadmapComments.id });

  // 3. Feature Flags (5 flags covering rollout %, plan targeting, org allowlist, kill-switch)
  const insertedFlags = await db
    .insert(schema.featureFlags)
    .values([
      {
        id: sampleFlagIds[0],
        key: "sample_ai_agents_analytics",
        name: "AI agents analytics",
        description:
          "Enables server-side AI crawler tracking and the AI agents dashboard.",
        enabled: true,
        rolloutPercent: 100,
        plans: [],
        allowOrganizations: [],
        denyOrganizations: [],
        allowUsers: [],
        denyUsers: [],
        createdAt: ago(14),
      },
      {
        id: sampleFlagIds[1],
        key: "sample_guided_onboarding_v2",
        name: "Guided onboarding v2",
        description:
          "Gradual 50% rollout of the streamlined 2-step workspace onboarding flow.",
        enabled: true,
        rolloutPercent: 50,
        plans: [],
        allowOrganizations: [],
        denyOrganizations: [],
        allowUsers: [],
        denyUsers: [],
        createdAt: ago(10),
      },
      {
        id: sampleFlagIds[2],
        key: "sample_team_scim_sync",
        name: "Enterprise SCIM sync",
        description:
          "Restricts automated directory sync to Team plan workspaces.",
        enabled: true,
        rolloutPercent: 100,
        plans: ["team"],
        allowOrganizations: [],
        denyOrganizations: [],
        allowUsers: [],
        denyUsers: [],
        createdAt: ago(18),
      },
      {
        id: sampleFlagIds[3],
        key: "sample_visual_canvas_beta",
        name: "Visual canvas grid beta",
        description:
          "Early access enabled specifically for Northwind Studio design team.",
        enabled: true,
        rolloutPercent: 0,
        plans: [],
        allowOrganizations: primaryOrg ? [primaryOrg.id] : [],
        denyOrganizations: [],
        allowUsers: [],
        denyUsers: [],
        createdAt: ago(7),
      },
      {
        id: sampleFlagIds[4],
        key: "sample_legacy_csv_importer",
        name: "Legacy CSV importer",
        description:
          "Kill-switched off after moving all imports onto the streaming parser.",
        enabled: false,
        rolloutPercent: 0,
        plans: [],
        allowOrganizations: [],
        denyOrganizations: [],
        allowUsers: [],
        denyUsers: [],
        createdAt: ago(30),
      },
    ])
    .onConflictDoNothing({ target: schema.featureFlags.id })
    .returning({ id: schema.featureFlags.id });

  // 4. Customer Health: NPS responses, activation state, and workspace health snapshots
  const npsFixtures = [
    {
      id: sampleNpsIds[0],
      score: 10,
      category: "promoter",
      comment:
        "Replaced four separate SaaS tools in one weekend. Worth every penny.",
      daysAgo: 2,
    },
    {
      id: sampleNpsIds[1],
      score: 9,
      category: "promoter",
      comment:
        "The visual page editor + first-party analytics combo is a game changer for our marketing team.",
      daysAgo: 5,
    },
    {
      id: sampleNpsIds[2],
      score: 10,
      category: "promoter",
      comment:
        "Zero-conflict linear upgrades and isolated app schema gave our engineers complete confidence.",
      daysAgo: 8,
    },
    {
      id: sampleNpsIds[3],
      score: 9,
      category: "promoter",
      comment:
        "Loved being able to ship Paddle checkout without wiring Stripe.",
      daysAgo: 11,
    },
    {
      id: sampleNpsIds[4],
      score: 8,
      category: "passive",
      comment:
        "Very strong starter — looking forward to SCIM sync for larger accounts.",
      daysAgo: 14,
    },
    {
      id: sampleNpsIds[5],
      score: 7,
      category: "passive",
      comment:
        "Fast setup overall; would love a few more email template starters.",
      daysAgo: 18,
    },
    {
      id: sampleNpsIds[6],
      score: 5,
      category: "detractor",
      comment:
        "Hit a snag configuring custom SMTP headers during initial migration.",
      daysAgo: 22,
    },
    {
      id: sampleNpsIds[7],
      score: 9,
      category: "promoter",
      comment:
        "MCP tools let Claude Code draft our changelog and experiments directly.",
      daysAgo: 25,
    },
  ] as const;

  const insertedNps = sampleUsers.length
    ? await db
        .insert(schema.npsResponses)
        .values(
          npsFixtures.map((row, idx) => ({
            id: row.id,
            userId: (userAt(idx) as (typeof sampleUsers)[number]).id,
            organizationId: orgAt(idx)?.id ?? null,
            score: row.score,
            category: row.category,
            comment: row.comment,
            createdAt: ago(row.daysAgo),
          })),
        )
        .onConflictDoNothing({ target: schema.npsResponses.id })
        .returning({ id: schema.npsResponses.id })
    : [];

  let insertedSnapshots = 0;
  for (let i = 0; i < sampleOrgs.length; i++) {
    const org = sampleOrgs[i];
    if (!org) continue;
    const score =
      i === 0 ? 92 : i % 5 === 4 ? 38 : i % 3 === 2 ? 64 : 84 + (i % 12);
    const band = score >= 75 ? "healthy" : score >= 50 ? "at_risk" : "critical";
    const expansionReady = score >= 85;
    await db
      .insert(schema.orgActivationState)
      .values({
        organizationId: org.id,
        completedSteps:
          band === "critical"
            ? ["create_workspace"]
            : band === "at_risk"
              ? ["create_workspace", "invite_teammate"]
              : [
                  "create_workspace",
                  "invite_teammate",
                  "publish_first_page",
                  "connect_billing",
                ],
      })
      .onConflictDoNothing({
        target: schema.orgActivationState.organizationId,
      });

    const snap = await db
      .insert(schema.orgHealthSnapshots)
      .values({
        organizationId: org.id,
        score,
        band,
        expansionReady,
        factors:
          band === "healthy"
            ? [
                {
                  key: "activity",
                  label: "Active weekly usage",
                  impact: "positive",
                  detail: "4+ teammates active in the past 7 days",
                },
                {
                  key: "nps",
                  label: "Promoter feedback",
                  impact: "positive",
                  detail: "Latest NPS score 9/10",
                },
              ]
            : band === "at_risk"
              ? [
                  {
                    key: "activity",
                    label: "Declining logins",
                    impact: "warning",
                    detail: "No admin publish in the last 14 days",
                  },
                ]
              : [
                  {
                    key: "onboarding",
                    label: "Incomplete activation",
                    impact: "negative",
                    detail: "Only 1 of 4 onboarding milestones completed",
                  },
                  {
                    key: "nps",
                    label: "Detractor response",
                    impact: "negative",
                    detail: "Recent 5/10 NPS score needs follow-up",
                  },
                ],
        metrics: {
          activeDaysLast30:
            band === "healthy" ? 24 : band === "at_risk" ? 9 : 2,
          seatUtilization: band === "healthy" ? 0.92 : 0.4,
        },
        computedAt: ago(0),
      })
      .onConflictDoNothing({ target: schema.orgHealthSnapshots.organizationId })
      .returning({ id: schema.orgHealthSnapshots.organizationId });
    insertedSnapshots += snap.length;
  }

  // 5. Credits Balances & Ledger across sample organisations
  const ledgerFixtures = [
    {
      id: sampleCreditLedgerIds[0],
      orgIdx: 0,
      kind: "grant",
      delta: 1000,
      after: 1000,
      reason: "Pro plan monthly credit allowance",
      daysAgo: 28,
    },
    {
      id: sampleCreditLedgerIds[1],
      orgIdx: 0,
      kind: "topup",
      delta: 2500,
      after: 3500,
      reason: "Prepaid top-up pack (2,500 credits)",
      daysAgo: 21,
    },
    {
      id: sampleCreditLedgerIds[2],
      orgIdx: 0,
      kind: "debit",
      delta: -640,
      after: 2860,
      reason: "API batch enrichment run",
      daysAgo: 15,
    },
    {
      id: sampleCreditLedgerIds[3],
      orgIdx: 0,
      kind: "debit",
      delta: -420,
      after: 2440,
      reason: "Automated report exports",
      daysAgo: 7,
    },
    {
      id: sampleCreditLedgerIds[4],
      orgIdx: 0,
      kind: "refund",
      delta: 120,
      after: 2560,
      reason: "Refund for aborted job retry",
      daysAgo: 3,
    },
    {
      id: sampleCreditLedgerIds[5],
      orgIdx: 1,
      kind: "grant",
      delta: 1000,
      after: 1000,
      reason: "Team plan monthly allowance",
      daysAgo: 20,
    },
    {
      id: sampleCreditLedgerIds[6],
      orgIdx: 1,
      kind: "debit",
      delta: -780,
      after: 220,
      reason: "PDF generation pipeline",
      daysAgo: 9,
    },
    {
      id: sampleCreditLedgerIds[7],
      orgIdx: 2,
      kind: "topup",
      delta: 5000,
      after: 5000,
      reason: "Growth pack top-up (5,000 credits)",
      daysAgo: 16,
    },
    {
      id: sampleCreditLedgerIds[8],
      orgIdx: 2,
      kind: "debit",
      delta: -1350,
      after: 3650,
      reason: "Customer API v1 metered calls",
      daysAgo: 4,
    },
    {
      id: sampleCreditLedgerIds[9],
      orgIdx: 3,
      kind: "adjustment",
      delta: 500,
      after: 500,
      reason: "Onboarding bonus credits",
      daysAgo: 12,
    },
  ] as const;

  let insertedCreditLedger = 0;
  if (sampleOrgs.length > 0) {
    const balanceTargets = [
      { orgIdx: 0, balance: 2560, granted: 3620, spent: 1060 },
      { orgIdx: 1, balance: 220, granted: 1000, spent: 780 },
      { orgIdx: 2, balance: 3650, granted: 5000, spent: 1350 },
      { orgIdx: 3, balance: 500, granted: 500, spent: 0 },
    ];
    for (const target of balanceTargets) {
      const org = orgAt(target.orgIdx);
      if (!org) continue;
      await db
        .insert(schema.creditBalances)
        .values({
          organizationId: org.id,
          balance: target.balance,
          lifetimeGranted: target.granted,
          lifetimeSpent: target.spent,
          lowBalanceThreshold: 250,
        })
        .onConflictDoNothing({ target: schema.creditBalances.organizationId });
    }
    const inserted = await db
      .insert(schema.creditLedger)
      .values(
        ledgerFixtures.map((entry) => ({
          id: entry.id,
          organizationId: (orgAt(entry.orgIdx) as (typeof sampleOrgs)[number])
            .id,
          kind: entry.kind,
          delta: entry.delta,
          balanceAfter: entry.after,
          reason: entry.reason,
          idempotencyKey: entry.id,
          actorUserId: userAt(entry.orgIdx)?.id ?? null,
          metadata: { sample: true },
          createdAt: ago(entry.daysAgo),
        })),
      )
      .onConflictDoNothing({ target: schema.creditLedger.id })
      .returning({ id: schema.creditLedger.id });
    insertedCreditLedger = inserted.length;
  }

  // 6. Verified Reviews (community + existing sample store product + sample course)
  const reviewRows: (typeof schema.reviews.$inferInsert)[] = [];
  if (sampleUsers.length >= 2) {
    reviewRows.push(
      {
        id: sampleReviewIds[0],
        kind: "community",
        productId: null,
        courseId: null,
        userId: (userAt(0) as (typeof sampleUsers)[number]).id,
        rating: 5,
        body: "Active, practical community — got two architecture questions answered inside an hour.",
        verifiedBy: "membership",
        memberDays: 94,
        createdAt: ago(18),
      },
      {
        id: sampleReviewIds[1],
        kind: "community",
        productId: null,
        courseId: null,
        userId: (userAt(1) as (typeof sampleUsers)[number]).id,
        rating: 5,
        body: "Having the courses, newsletter, and member threads under one roof feels super cohesive.",
        verifiedBy: "membership",
        memberDays: 62,
        createdAt: ago(10),
      },
    );
    if (products[0]) {
      reviewRows.push({
        id: sampleReviewIds[2],
        kind: "product",
        productId: products[0].id,
        courseId: null,
        userId: (userAt(2) as (typeof sampleUsers)[number]).id,
        rating: 5,
        body: "Clear, no-fluff frameworks we applied straight to our pricing page and onboarding.",
        verifiedBy: "purchase",
        memberDays: null,
        createdAt: ago(14),
      });
    }
    if (products[1]) {
      reviewRows.push({
        id: sampleReviewIds[3],
        kind: "product",
        productId: products[1].id,
        courseId: null,
        userId: (userAt(3) as (typeof sampleUsers)[number]).id,
        rating: 4,
        body: "Great digital download experience — instant access link worked smoothly.",
        verifiedBy: "purchase",
        memberDays: null,
        createdAt: ago(7),
      });
    }
    if (courses[0]) {
      reviewRows.push({
        id: sampleReviewIds[4],
        kind: "course",
        productId: null,
        courseId: courses[0].id,
        userId: (userAt(4) as (typeof sampleUsers)[number]).id,
        rating: 5,
        body: "Short, punchy lessons with worked examples. Finished the entire track in one afternoon.",
        verifiedBy: "completion",
        memberDays: null,
        createdAt: ago(5),
      });
    }
  }
  const insertedReviews = reviewRows.length
    ? await db
        .insert(schema.reviews)
        .values(reviewRows)
        .onConflictDoNothing()
        .returning({ id: schema.reviews.id })
    : [];

  // 7. Comments (4 published + 1 held for moderation; emailedAt set so zero emails send)
  const commentRows: (typeof schema.comments.$inferInsert)[] = [];
  if (sampleUsers.length >= 2 && (lessons[0] || posts[0])) {
    const targetLesson = lessons[0]?.id ?? null;
    const targetPost = targetLesson ? null : (posts[0]?.id ?? null);
    commentRows.push(
      {
        id: sampleCommentIds[0],
        lessonId: targetLesson,
        postId: targetPost,
        parentId: null,
        authorId: (userAt(0) as (typeof sampleUsers)[number]).id,
        body: "The worked example on segment scoring clicked immediately — thank you!",
        publishedAt: ago(9),
        emailedAt: ago(9),
        createdAt: ago(9),
      },
      {
        id: sampleCommentIds[1],
        lessonId: targetLesson,
        postId: targetPost,
        parentId: sampleCommentIds[0],
        authorId: (userAt(1) as (typeof sampleUsers)[number]).id,
        body: "Same here! We ran the same scoring sheet on our top 10 accounts this morning.",
        publishedAt: ago(8),
        emailedAt: ago(8),
        createdAt: ago(8),
      },
      {
        id: sampleCommentIds[2],
        lessonId: posts[0] ? null : targetLesson,
        postId: posts[0]?.id ?? targetPost,
        parentId: null,
        authorId: (userAt(2) as (typeof sampleUsers)[number]).id,
        body: "Really appreciated the breakdown of first-party analytics vs. third-party cookies.",
        publishedAt: ago(5),
        emailedAt: ago(5),
        createdAt: ago(5),
      },
      {
        id: sampleCommentIds[3],
        lessonId: posts[0] ? null : targetLesson,
        postId: posts[0]?.id ?? targetPost,
        parentId: null,
        authorId: (userAt(3) as (typeof sampleUsers)[number]).id,
        body: "Bookmarking this issue for our Q1 launch checklist.",
        publishedAt: ago(3),
        emailedAt: ago(3),
        createdAt: ago(3),
      },
      {
        id: sampleCommentIds[4],
        lessonId: targetLesson,
        postId: targetPost,
        parentId: null,
        authorId: (userAt(4) as (typeof sampleUsers)[number]).id,
        body: "First comment here — quick question about exporting the template workbook?",
        heldAt: ago(1),
        heldWhy: "first",
        publishedAt: null,
        emailedAt: ago(1),
        createdAt: ago(1),
      },
    );
  }
  const insertedComments = commentRows.length
    ? await db
        .insert(schema.comments)
        .values(commentRows)
        .onConflictDoNothing({ target: schema.comments.id })
        .returning({ id: schema.comments.id })
    : [];

  // 8. Gift Memberships (4 lifecycle states, sentAt populated so zero emails queue)
  const insertedGifts = await db
    .insert(schema.gifts)
    .values([
      {
        id: sampleGiftIds[0],
        plan: "pro",
        months: 12,
        status: "paid",
        amount: 18_000,
        currency: "gbp",
        buyerUserId: userAt(0)?.id ?? null,
        buyerEmail: userAt(0)?.email ?? "sample-alex@example.com",
        fromName: userAt(0)?.name ?? "Alex Morgan",
        recipientEmail: userAt(1)?.email ?? "sample-sofia@example.com",
        recipientName: userAt(1)?.name ?? "Sofia Rossi",
        message: "Happy launch year — enjoy 12 months of Pro!",
        sendAt: ago(25),
        sentAt: ago(25),
        checkoutSessionId: "sample_cs_gift_1",
        paymentIntentId: "sample_pi_gift_1",
        paidAt: ago(25),
        redeemedAt: ago(23),
        redeemedBy: userAt(1)?.id ?? null,
        organizationId: orgAt(1)?.id ?? null,
        createdAt: ago(25),
      },
      {
        id: sampleGiftIds[1],
        plan: "pro",
        months: 3,
        status: "paid",
        amount: 4500,
        currency: "gbp",
        buyerUserId: userAt(2)?.id ?? null,
        buyerEmail: userAt(2)?.email ?? "sample-daniel@example.com",
        fromName: userAt(2)?.name ?? "Daniel Kim",
        recipientEmail: "sample-maya@example.com",
        recipientName: "Maya Lin",
        message: "Thought your team would love trying this out.",
        sendAt: ago(6),
        sentAt: ago(6),
        checkoutSessionId: "sample_cs_gift_2",
        paymentIntentId: "sample_pi_gift_2",
        paidAt: ago(6),
        createdAt: ago(6),
      },
      {
        id: sampleGiftIds[2],
        plan: "pro",
        months: 6,
        status: "paid",
        amount: 9_000,
        currency: "gbp",
        buyerUserId: userAt(3)?.id ?? null,
        buyerEmail: userAt(3)?.email ?? "sample-omar@example.com",
        fromName: userAt(3)?.name ?? "Omar Haddad",
        recipientEmail: "sample-priya@example.com",
        recipientName: "Priya Nair",
        message: "Six months of Team seats for the new product squad.",
        sendAt: new Date(now.getTime() + 14 * dayMs),
        sentAt: ago(2),
        checkoutSessionId: "sample_cs_gift_3",
        paymentIntentId: "sample_pi_gift_3",
        paidAt: ago(2),
        createdAt: ago(2),
      },
      {
        id: sampleGiftIds[3],
        plan: "pro",
        months: 1,
        status: "refunded",
        amount: 1500,
        currency: "gbp",
        buyerUserId: userAt(4)?.id ?? null,
        buyerEmail: userAt(4)?.email ?? "sample-chloe@example.com",
        fromName: userAt(4)?.name ?? "Chloe Martin",
        recipientEmail: "sample-leo@example.com",
        recipientName: "Leo Grant",
        message: "Duplicate gift purchase — refunded.",
        sendAt: ago(15),
        sentAt: ago(15),
        checkoutSessionId: "sample_cs_gift_4",
        paymentIntentId: "sample_pi_gift_4",
        paidAt: ago(15),
        refundedAt: ago(14),
        createdAt: ago(15),
      },
    ])
    .onConflictDoNothing({ target: schema.gifts.id })
    .returning({ id: schema.gifts.id });

  // 9. Paywall overlay (draft so live pages are never locked, visible in Admin → Paywalls)
  const paywallTitle = "Sample: Members-only paywall";
  const paywallSlug = `${overlayFolder}/sample-members-paywall`;
  const paywallSettings = overlayStarterSettings("paywall-keep-reading");
  const paywallContent = overlayStarterContent("paywall-keep-reading", {
    title: paywallTitle,
    settings: paywallSettings,
  });
  const insertedPaywalls = await db
    .insert(schema.pages)
    .values({
      id: samplePaywallId,
      slug: paywallSlug,
      title: paywallTitle,
      content: paywallContent,
      published: null,
      publishedAt: null,
      createdAt: ago(12),
      updatedAt: ago(12),
    })
    .onConflictDoNothing({ target: schema.pages.id })
    .returning({ id: schema.pages.id });

  // 10. Video Analytics (3 sample videos + realistic 100-bucket retention views + markers)
  const videoSpecs = [
    {
      key: sampleVideoKeys[0],
      title: "WithSeismic Starter — 2-Minute Product Tour",
      duration: 124,
      path: "/",
      views: 22,
      markers: [
        {
          id: "sample_vm_1",
          at: 15,
          label: "Page editor walkthrough",
          public: true,
        },
        {
          id: "sample_vm_2",
          at: 62,
          label: "Billing & affiliates",
          public: true,
        },
        { id: "sample_vm_3", at: 102, label: "Linear upgrades", public: true },
      ],
    },
    {
      key: sampleVideoKeys[1],
      title: "Visual Page Editor & A/B Experiments",
      duration: 86,
      path: "/features/page-editor",
      views: 14,
      markers: [
        {
          id: "sample_vm_4",
          at: 18,
          label: "Live canvas editing",
          public: true,
        },
        {
          id: "sample_vm_5",
          at: 54,
          label: "Split test results",
          public: true,
        },
      ],
    },
    {
      key: sampleVideoKeys[2],
      title: "Storefront, Courses & Community in One Codebase",
      duration: 98,
      path: "/features/store",
      views: 11,
      markers: [
        {
          id: "sample_vm_6",
          at: 32,
          label: "Hosted checkout flow",
          public: true,
        },
      ],
    },
  ] as const;

  const insertedVideos = await db
    .insert(schema.videos)
    .values(
      videoSpecs.map((v, i) => ({
        key: v.key,
        title: v.title,
        duration: v.duration,
        path: v.path,
        firstSeenAt: ago(26 - i * 3),
        lastSeenAt: ago(0),
      })),
    )
    .onConflictDoNothing({ target: schema.videos.key })
    .returning({ key: schema.videos.key });

  const viewRows: (typeof schema.videoViews.$inferInsert)[] = [];
  const markerRows: (typeof schema.videoMarkers.$inferInsert)[] = [];
  for (let vIdx = 0; vIdx < videoSpecs.length; vIdx++) {
    const spec = videoSpecs[vIdx] as (typeof videoSpecs)[number];
    for (const m of spec.markers) {
      markerRows.push({
        id: m.id,
        videoKey: spec.key,
        at: m.at,
        label: m.label,
        public: m.public,
        createdAt: ago(20),
      });
    }
    for (let i = 0; i < spec.views; i++) {
      const rand = seeded(1000 + vIdx * 100 + i);
      const deepest = Math.min(100, Math.round(28 + rand() * 72));
      const completed = deepest >= 92;
      const buckets = Array.from({ length: 100 }, (_, b) =>
        b < deepest ? (b >= 15 && b <= 25 && rand() > 0.7 ? 2 : 1) : 0,
      );
      const coverage = deepest / 100;
      const watched = Math.round(spec.duration * coverage * 10) / 10;
      const startedAt = new Date(
        now.getTime() -
          (1 + Math.floor(rand() * 25)) * dayMs -
          Math.floor(rand() * 12) * hourMs,
      );
      viewRows.push({
        id: `sample_vv_${vIdx}_${i}`,
        videoKey: spec.key,
        visitorId: `sample_vid_${i % 15}`,
        path: spec.path,
        device: i % 3 === 0 ? "phone" : "desktop",
        duration: spec.duration,
        watched,
        deepest,
        coverage,
        buckets,
        seeks: rand() > 0.7 ? [{ from: 12, to: 38 }] : [],
        skips: rand() > 0.7 ? 1 : 0,
        completed,
        startedAt,
        updatedAt: startedAt,
      });
    }
  }
  const insertedVideoViews = await db
    .insert(schema.videoViews)
    .values(viewRows)
    .onConflictDoNothing({ target: schema.videoViews.id })
    .returning({ id: schema.videoViews.id });
  await db
    .insert(schema.videoMarkers)
    .values(markerRows)
    .onConflictDoNothing({ target: schema.videoMarkers.id });

  // 11. Automations → Flows (status: "off" so background runner never sends real emails,
  //     with completed historical runs & steps so flow metrics show up immediately)
  const onboardingStarter = flowStarters[0];
  const secondStarter = flowStarters[1] ?? flowStarters[0];
  const insertedFlows = onboardingStarter
    ? await db
        .insert(schema.automationFlows)
        .values([
          {
            id: sampleFlowIds[0],
            name: `Sample: ${onboardingStarter.name}`,
            description: onboardingStarter.description,
            status: "off",
            trigger: onboardingStarter.trigger as Record<string, unknown>,
            conditions: onboardingStarter.conditions as Record<
              string,
              unknown
            >[],
            steps: onboardingStarter.steps as Record<string, unknown>[],
            repeat: onboardingStarter.repeat,
            starter: onboardingStarter.id,
            createdAt: ago(24),
            updatedAt: ago(2),
          },
          ...(secondStarter && secondStarter.id !== onboardingStarter.id
            ? [
                {
                  id: sampleFlowIds[1],
                  name: `Sample: ${secondStarter.name}`,
                  description: secondStarter.description,
                  status: "off",
                  trigger: secondStarter.trigger as Record<string, unknown>,
                  conditions: secondStarter.conditions as Record<
                    string,
                    unknown
                  >[],
                  steps: secondStarter.steps as Record<string, unknown>[],
                  repeat: secondStarter.repeat,
                  starter: secondStarter.id,
                  createdAt: ago(19),
                  updatedAt: ago(3),
                },
              ]
            : []),
        ])
        .onConflictDoNothing({ target: schema.automationFlows.id })
        .returning({ id: schema.automationFlows.id })
    : [];

  const firstStepId = onboardingStarter?.steps[0]?.id ?? "welcome";
  const flowRunRows: (typeof schema.automationFlowRuns.$inferInsert)[] = [];
  const flowStepRows: (typeof schema.automationFlowSteps.$inferInsert)[] = [];
  if (onboardingStarter) {
    for (let i = 0; i < 6; i++) {
      const u = userAt(i);
      const email = (
        u?.email ?? `sample-runner-${i}@example.com`
      ).toLowerCase();
      const runId = `sample_frun_${i}`;
      const started = ago(20 - i * 2);
      const finished = ago(18 - i * 2);
      flowRunRows.push({
        id: runId,
        flowId: sampleFlowIds[0],
        email,
        userId: u?.id ?? null,
        name: u?.name ?? `Sample Member ${i + 1}`,
        context: { sample: 1 },
        entryKey: `sample-once-${i}`,
        status: "done",
        stepId: firstStepId,
        stepStartedAt: started,
        dueAt: null,
        startedAt: started,
        finishedAt: finished,
      });
      flowStepRows.push({
        id: `sample_fstep_${i}`,
        runId,
        flowId: sampleFlowIds[0],
        stepId: firstStepId,
        outcome: "sent",
        detail: "Delivered in sample run",
        email,
        tries: 1,
        sentAt: started,
        createdAt: started,
      });
    }
  }
  const insertedFlowRuns = flowRunRows.length
    ? await db
        .insert(schema.automationFlowRuns)
        .values(flowRunRows)
        .onConflictDoNothing({ target: schema.automationFlowRuns.id })
        .returning({ id: schema.automationFlowRuns.id })
    : [];
  if (flowStepRows.length) {
    await db
      .insert(schema.automationFlowSteps)
      .values(flowStepRows)
      .onConflictDoNothing({ target: schema.automationFlowSteps.id });
  }

  return {
    bookingTypes: insertedBookingTypes.length,
    bookings: insertedBookings.length,
    roadmapItems: insertedRoadmapItems.length,
    roadmapVotes: insertedVotes.length,
    roadmapComments: insertedRoadmapComments.length,
    flags: insertedFlags.length,
    npsResponses: insertedNps.length,
    healthSnapshots: insertedSnapshots,
    creditLedger: insertedCreditLedger,
    reviews: insertedReviews.length,
    comments: insertedComments.length,
    gifts: insertedGifts.length,
    paywalls: insertedPaywalls.length,
    videos: insertedVideos.length,
    videoViews: insertedVideoViews.length,
    flows: insertedFlows.length,
    flowRuns: insertedFlowRuns.length,
  };
}

/** Removes every `sample_` showcase row written by `applySampleShowcase`. */
export async function removeSampleShowcase(db: Database | Transaction) {
  const bookings = await db
    .delete(schema.bookings)
    .where(inArray(schema.bookings.id, [...sampleBookingIds]))
    .returning({ id: schema.bookings.id });
  const bookingTypes = await db
    .delete(schema.bookingTypes)
    .where(inArray(schema.bookingTypes.id, [...sampleBookingTypeIds]))
    .returning({ id: schema.bookingTypes.id });
  const roadmapItems = await db
    .delete(schema.roadmapItems)
    .where(inArray(schema.roadmapItems.id, [...sampleRoadmapIds]))
    .returning({ id: schema.roadmapItems.id });
  const flags = await db
    .delete(schema.featureFlags)
    .where(inArray(schema.featureFlags.id, [...sampleFlagIds]))
    .returning({ id: schema.featureFlags.id });
  const npsResponses = await db
    .delete(schema.npsResponses)
    .where(inArray(schema.npsResponses.id, [...sampleNpsIds]))
    .returning({ id: schema.npsResponses.id });
  const creditLedger = await db
    .delete(schema.creditLedger)
    .where(inArray(schema.creditLedger.id, [...sampleCreditLedgerIds]))
    .returning({ id: schema.creditLedger.id });
  const reviews = await db
    .delete(schema.reviews)
    .where(inArray(schema.reviews.id, [...sampleReviewIds]))
    .returning({ id: schema.reviews.id });
  const comments = await db
    .delete(schema.comments)
    .where(inArray(schema.comments.id, [...sampleCommentIds]))
    .returning({ id: schema.comments.id });
  const gifts = await db
    .delete(schema.gifts)
    .where(inArray(schema.gifts.id, [...sampleGiftIds]))
    .returning({ id: schema.gifts.id });
  const paywalls = await db
    .delete(schema.pages)
    .where(inArray(schema.pages.id, [samplePaywallId]))
    .returning({ id: schema.pages.id });
  const videos = await db
    .delete(schema.videos)
    .where(inArray(schema.videos.key, [...sampleVideoKeys]))
    .returning({ key: schema.videos.key });
  const flows = await db
    .delete(schema.automationFlows)
    .where(inArray(schema.automationFlows.id, [...sampleFlowIds]))
    .returning({ id: schema.automationFlows.id });

  return {
    bookings: bookings.length,
    bookingTypes: bookingTypes.length,
    roadmapItems: roadmapItems.length,
    flags: flags.length,
    npsResponses: npsResponses.length,
    creditLedger: creditLedger.length,
    reviews: reviews.length,
    comments: comments.length,
    gifts: gifts.length,
    paywalls: paywalls.length,
    videos: videos.length,
    flows: flows.length,
  };
}
