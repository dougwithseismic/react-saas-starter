/*
 * Deterministic, labelled sample Revenue report and Subscriptions list for the
 * shared read-only demo login (`DEMO_EMAIL` viewer) when Stripe billing is off
 * on the public demo site. Real admins and paying deployments always read real
 * webhook-written data from Postgres.
 */
import type {
  AdminListQuery,
  AdminSubscription,
  AdminSubscriptionList,
  RevenueChange,
  RevenueMonth,
  RevenuePlan,
  RevenueReport,
  RevenueWindow,
} from "@repo/contracts";
import { seeded } from "../experiments/stats.js";

const hash = (text: string) =>
  [...text].reduce(
    (h, char) => Math.imul(h ^ char.charCodeAt(0), 16777619),
    2166136261,
  );

function monthKeys(months: RevenueWindow, now: Date): string[] {
  const out: string[] = [];
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    out.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
    );
  }
  return out;
}

const sampleOrgs = [
  {
    id: "sample_org_northwind",
    name: "Northwind Studio",
    plan: "pro" as const,
  },
  { id: "sample_org_brightloop", name: "Brightloop", plan: "pro" as const },
  { id: "sample_org_pastaio", name: "Pastaio Labs", plan: "team" as const },
  { id: "sample_org_ledgerly", name: "Ledgerly", plan: "pro" as const },
  { id: "sample_org_quillstack", name: "Quillstack", plan: "pro" as const },
  { id: "sample_org_fable", name: "Fable and Co", plan: "team" as const },
  { id: "sample_org_nordkit", name: "Nordkit", plan: "team" as const },
  { id: "sample_org_meridian", name: "Meridian Craft", plan: "pro" as const },
] as const;

export function sampleRevenueReport(options: {
  months: RevenueWindow;
  plan?: string;
  now?: Date;
}): RevenueReport {
  const now = options.now ?? new Date();
  const planFilter =
    options.plan === "pro" || options.plan === "team" ? options.plan : null;
  const keys = monthKeys(options.months, now);

  let proMrr = 42_000; // £420 base
  let teamMrr = 64_000; // £640 base
  let proSubs = 28;
  let teamSubs = 16;

  const series: RevenueMonth[] = [];
  const totals = {
    new: 0,
    reactivation: 0,
    expansion: 0,
    contraction: 0,
    churn: 0,
    revenue: { plans: 0, store: 0, courses: 0, gifts: 0, newsletter: 0 },
  };
  const planTotals = {
    pro: { new: 0, reactivation: 0, expansion: 0, contraction: 0, churn: 0 },
    team: { new: 0, reactivation: 0, expansion: 0, contraction: 0, churn: 0 },
  };

  for (let i = 0; i < keys.length; i++) {
    const month = keys[i] as string;
    const partial = i === keys.length - 1;
    const rand = seeded(hash(`rev:${month}`));
    const scale = partial ? 0.55 : 1;

    const proNew = Math.round(((7_500 + rand() * 4_500) * scale) / 100) * 100;
    const proReact = rand() > 0.55 ? 1_500 : 0;
    const proExp = 0;
    const proCon = 0;
    const proChurn = Math.round(((1_500 + rand() * 3_000) * scale) / 100) * 100;

    const teamNew = Math.round(((12_800 + rand() * 8_000) * scale) / 100) * 100;
    const teamReact = rand() > 0.7 ? 3_200 : 0;
    const teamExp = Math.round(((3_200 + rand() * 4_800) * scale) / 100) * 100;
    const teamCon = rand() > 0.6 ? 1_600 : 0;
    const teamChurn =
      Math.round(((3_200 + rand() * 3_200) * scale) / 100) * 100;

    proMrr = Math.max(
      15_000,
      proMrr + proNew + proReact + proExp - proCon - proChurn,
    );
    teamMrr = Math.max(
      32_000,
      teamMrr + teamNew + teamReact + teamExp - teamCon - teamChurn,
    );
    proSubs = Math.max(10, Math.round(proMrr / 1500));
    teamSubs = Math.max(6, Math.round(teamMrr / 4000));

    planTotals.pro.new += proNew;
    planTotals.pro.reactivation += proReact;
    planTotals.pro.expansion += proExp;
    planTotals.pro.contraction += proCon;
    planTotals.pro.churn += proChurn;

    planTotals.team.new += teamNew;
    planTotals.team.reactivation += teamReact;
    planTotals.team.expansion += teamExp;
    planTotals.team.contraction += teamCon;
    planTotals.team.churn += teamChurn;

    const mNew =
      planFilter === "pro"
        ? proNew
        : planFilter === "team"
          ? teamNew
          : proNew + teamNew;
    const mReact =
      planFilter === "pro"
        ? proReact
        : planFilter === "team"
          ? teamReact
          : proReact + teamReact;
    const mExp =
      planFilter === "pro"
        ? proExp
        : planFilter === "team"
          ? teamExp
          : proExp + teamExp;
    const mCon =
      planFilter === "pro"
        ? proCon
        : planFilter === "team"
          ? teamCon
          : proCon + teamCon;
    const mChurn =
      planFilter === "pro"
        ? proChurn
        : planFilter === "team"
          ? teamChurn
          : proChurn + teamChurn;
    const mMrr =
      planFilter === "pro"
        ? proMrr
        : planFilter === "team"
          ? teamMrr
          : proMrr + teamMrr;
    const mCustomers =
      planFilter === "pro"
        ? proSubs
        : planFilter === "team"
          ? teamSubs
          : proSubs + teamSubs;

    const storeRev =
      Math.round(((28_000 + rand() * 22_000) * scale) / 100) * 100;
    const courseRev =
      Math.round(((19_000 + rand() * 14_000) * scale) / 100) * 100;
    const giftRev = Math.round(((4_500 + rand() * 6_000) * scale) / 100) * 100;
    const plansRev = Math.round((mMrr * (partial ? 0.62 : 0.98)) / 100) * 100;
    const newsletterRev =
      Math.round(((plansRev + storeRev + courseRev) * 0.18) / 100) * 100;

    totals.new += mNew;
    totals.reactivation += mReact;
    totals.expansion += mExp;
    totals.contraction += mCon;
    totals.churn += mChurn;
    totals.revenue.plans += plansRev;
    totals.revenue.store += storeRev;
    totals.revenue.courses += courseRev;
    totals.revenue.gifts += giftRev;
    totals.revenue.newsletter += newsletterRev;

    series.push({
      month,
      partial,
      mrr: mMrr,
      new: mNew,
      reactivation: mReact,
      expansion: mExp,
      contraction: mCon,
      churn: mChurn,
      net: mNew + mReact + mExp - mCon - mChurn,
      customers: mCustomers,
      plans: [
        ...(planFilter !== "team" ? [{ plan: "pro", mrr: proMrr }] : []),
        ...(planFilter !== "pro" ? [{ plan: "team", mrr: teamMrr }] : []),
      ],
      revenue: {
        plans: plansRev,
        store: storeRev,
        courses: courseRev,
        gifts: giftRev,
        newsletter: newsletterRev,
      },
    });
  }

  const latest = series.at(-1);
  const lastWhole = series.at(-2) ?? latest;
  const beforeLastWhole = series.at(-3) ?? lastWhole;
  const currentMrr = latest?.mrr ?? 0;
  const currentCustomers = latest?.customers ?? 0;

  const plans: RevenuePlan[] = [
    {
      plan: "team",
      name: "Team",
      subscriptions: teamSubs,
      mrr: teamMrr,
      ...planTotals.team,
    },
    {
      plan: "pro",
      name: "Pro",
      subscriptions: proSubs,
      mrr: proMrr,
      ...planTotals.pro,
    },
  ].sort((a, b) => b.mrr - a.mrr);

  const dayStr = (daysAgo: number) =>
    new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);

  const allChanges: RevenueChange[] = [
    {
      day: dayStr(1),
      kind: "expansion",
      amount: 1600,
      mrr: 5600,
      plan: "team",
      organization: { id: "sample_org_pastaio", name: "Pastaio Labs" },
    },
    {
      day: dayStr(2),
      kind: "new",
      amount: 1500,
      mrr: 1500,
      plan: "pro",
      organization: { id: "sample_org_meridian", name: "Meridian Craft" },
    },
    {
      day: dayStr(4),
      kind: "new",
      amount: 4000,
      mrr: 4000,
      plan: "team",
      organization: { id: "sample_org_nordkit", name: "Nordkit" },
    },
    {
      day: dayStr(6),
      kind: "reactivation",
      amount: 1500,
      mrr: 1500,
      plan: "pro",
      organization: { id: "sample_org_quillstack", name: "Quillstack" },
    },
    {
      day: dayStr(9),
      kind: "churn",
      amount: 1500,
      mrr: 0,
      plan: "pro",
      organization: { id: "sample_org_ledgerly", name: "Ledgerly" },
    },
    {
      day: dayStr(12),
      kind: "expansion",
      amount: 2400,
      mrr: 6400,
      plan: "team",
      organization: { id: "sample_org_fable", name: "Fable and Co" },
    },
  ];
  const changes = planFilter
    ? allChanges.filter((c) => c.plan === planFilter)
    : allChanges;

  const startMrr = beforeLastWhole?.mrr ?? 0;
  const churned = lastWhole?.churn ?? 0;

  return {
    months: options.months,
    sample: true,
    currency: "GBP",
    currencies: ["GBP"],
    plan: planFilter,
    billing: true,
    everPaid: true,
    recordedSince: new Date(
      now.getTime() - options.months * 30 * 86_400_000,
    ).toISOString(),
    incompleteBefore: null,
    now: {
      mrr: currentMrr,
      arr: currentMrr * 12,
      customers: currentCustomers,
      subscriptions: currentCustomers,
      trials: { count: 4, mrr: 8500 },
      pastDue: { count: 1, mrr: 1500 },
      unpriced: 0,
    },
    churn: lastWhole
      ? {
          month: lastWhole.month,
          churned,
          startMrr,
          incomplete: false,
          rate: startMrr > 0 ? churned / startMrr : null,
        }
      : null,
    series,
    totals,
    plans,
    cancellations: {
      total: 9,
      reasons: [
        { reason: "too_expensive", count: 3 },
        { reason: "unused", count: 3 },
        { reason: "missing_features", count: 2 },
        { reason: "payment_failed", count: 1 },
      ],
    },
    changes,
  };
}

export function sampleAdminSubscriptions(
  query: AdminListQuery,
  now = new Date(),
): AdminSubscriptionList {
  const iso = (daysOffset: number) =>
    new Date(now.getTime() + daysOffset * 86_400_000).toISOString();

  const all: AdminSubscription[] = sampleOrgs.map((org, idx) => {
    const status =
      idx === 4
        ? "trialing"
        : idx === 5
          ? "past_due"
          : idx === 7
            ? "canceled"
            : "active";
    return {
      id: `sample_sub_${org.id}`,
      organisationId: org.id,
      organisationName: org.name,
      plan: org.plan,
      status,
      cancelAtPeriodEnd: idx === 3,
      currentPeriodEnd: status === "canceled" ? iso(-4) : iso(18 - idx),
      paymentFailedAt: status === "past_due" ? iso(-2) : null,
      createdAt: iso(-(140 - idx * 14)),
    };
  });

  const q = query.q?.trim().toLowerCase();
  const filtered = q
    ? all.filter(
        (row) =>
          row.organisationName.toLowerCase().includes(q) ||
          row.status.toLowerCase().includes(q) ||
          (row.plan ?? "").toLowerCase().includes(q),
      )
    : all;

  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 50;
  const start = (page - 1) * pageSize;
  return {
    subscriptions: filtered.slice(start, start + pageSize),
    sample: true,
    total: filtered.length,
    page,
    pageSize,
  };
}
