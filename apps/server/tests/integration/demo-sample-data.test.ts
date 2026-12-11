/*
 * The demo tour's sample data (PRD 56): planning writes nothing, the first
 * apply writes one finished test and one pending proposal, a second apply
 * inserts nothing, and no organisation, user or page changes. The screens'
 * guards keep the sample rows from being decided or shown to visitors. The
 * daily refresh keeps an applied proposal pending and creates nothing.
 * The sample overlays (PRD 88, part B) are drafts with valid rules, never
 * carried to visitors, and their draft forms go with them on --remove.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  formDefinitionSchema,
  overlaySettingsOf,
  overlayStarterContent,
  sampleTour,
  starterPageContent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { createAgentTools } from "../../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import {
  applySampleData,
  createSampleProposalRefresh,
  describeSampleData,
  planSampleData,
  refreshSampleExperiment,
  removeSampleData,
  SampleDataError,
  sampleTestDays,
} from "../../src/modules/demo/sample-data.js";
import {
  sampleOverlayFormIds,
  sampleOverlayIds,
} from "../../src/modules/demo/sample-overlays.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { publishedOverlays } from "../../src/modules/overlays/site.js";
import { createPageRules } from "../../src/modules/personalisation/service.js";

test("the sample-data seed is idempotent and touches nothing else", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const suffix = crypto.randomUUID().slice(0, 8);
  const ids = {
    demo: `demo-${suffix}`,
    admin: `admin-${suffix}`,
    page: `page-${suffix}`,
    org: `org-${suffix}`,
    guide: `guide-${suffix}`,
  };
  const slug = `sample-home-${suffix}`;
  const now = new Date("2026-11-29T12:00:00.000Z");
  const counts = async () => {
    const [row] = await db
      .execute<{
        organisations: string;
        members: string;
        users: string;
        pages: string;
        forms: string;
        experiments: string;
        proposals: string;
      }>(sql`select
      (select count(*) from organization where id not like 'sample\\_%') as organisations,
      (select count(*) from member where id not like 'sample\\_%') as members,
      (select count(*) from "user" where id not like 'sample\\_%') as users,
      (select count(*) from pages where id not like 'sample\\_%') as pages,
      (select count(*) from forms where id not like 'sample\\_%') as forms,
      (select count(*) from experiments where id not like 'sample\\_%') as experiments,
      (select count(*) from agent_tool_proposals where id not like 'sample\\_%') as proposals`)
      .then((result) => result.rows);
    return row;
  };
  const sampleRows = async () => {
    const [row] = await db
      .execute<{
        experiments: string;
        variants: string;
        assignments: string;
        proposals: string;
      }>(sql`select
      (select count(*) from experiments where id = ${sampleTour.experimentId}) as experiments,
      (select count(*) from experiment_variants where experiment_id = ${sampleTour.experimentId}) as variants,
      (select count(*) from experiment_assignments where experiment_id = ${sampleTour.experimentId}) as assignments,
      (select count(*) from agent_tool_proposals where id = ${sampleTour.proposalId}) as proposals`)
      .then((result) => result.rows);
    return {
      experiments: Number(row?.experiments),
      variants: Number(row?.variants),
      assignments: Number(row?.assignments),
      proposals: Number(row?.proposals),
    };
  };

  try {
    // A leftover from an interrupted run would make the first apply a no-op.
    await removeSampleData(db);
    await db.insert(schema.user).values([
      {
        id: ids.demo,
        name: "Demo",
        email: `${ids.demo}@example.com`,
        role: "viewer",
      },
      {
        id: ids.admin,
        name: "Admin",
        email: `${ids.admin}@example.com`,
        role: "admin",
      },
    ]);
    await db.insert(schema.organization).values({
      id: ids.org,
      name: "Demo workspace",
      slug: ids.org,
      createdAt: now,
    });
    await db.insert(schema.member).values({
      id: `member-${suffix}`,
      organizationId: ids.org,
      userId: ids.demo,
      role: "owner",
      createdAt: now,
    });
    const content = starterPageContent("Ship your SaaS");
    // A live overlay the owner published before part B (PRD 88, part A):
    // settings with no rule. The samples leave it as it is.
    const blank = overlayStarterContent("blank-modal", { title: "Free guide" });
    const guide = {
      ...blank,
      ROOT: {
        ...blank.ROOT,
        props: {
          ...(blank.ROOT?.props ?? {}),
          overlay: {
            kind: "corner",
            position: "bottom-right",
            pages: { show: "all", include: [], exclude: [] },
            triggers: {
              exitIntent: false,
              delay: null,
              scroll: 50,
              countries: [],
            },
            frequency: { cap: "days", days: 14 },
          },
        },
      },
    };
    await db.insert(schema.pages).values({
      id: ids.guide,
      slug: `overlays/free-guide-${suffix}`,
      title: "Free guide",
      content: guide,
      published: { title: "Free guide", description: "", content: guide },
      publishedAt: now,
    });
    await db.insert(schema.pages).values({
      id: ids.page,
      slug,
      title: "Home",
      content,
      published: { title: "Home", description: "", content },
      publishedAt: now,
    });
    const options = {
      demoEmail: `${ids.demo.toUpperCase()}@example.com`,
      pageSlug: slug,
      now,
      env: readEnvironment({
        DATABASE_URL: process.env.TEST_DATABASE_URL,
        BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
        BETTER_AUTH_URL: "http://localhost:4300",
        APP_ORIGIN: "http://localhost:4300",
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        STRIPE_PRICE_PRO: "price_sample_pro",
        STRIPE_PRICE_TEAM: "price_sample_team",
      }),
    };

    // Only the read-only demo account, and only a page that exists.
    await assert.rejects(
      planSampleData(db, { ...options, demoEmail: `${ids.admin}@example.com` }),
      (error) =>
        error instanceof SampleDataError && /not a viewer/.test(error.message),
    );
    await assert.rejects(
      planSampleData(db, { ...options, pageSlug: `missing-${suffix}` }),
      SampleDataError,
    );

    // A dry run reads and describes; it writes nothing.
    const before = await counts();
    const plan = await planSampleData(db, options);
    assert.equal(plan.demoUser.id, ids.demo);
    assert.equal(plan.page.id, ids.page);
    assert.equal(plan.existing.experiment, false);
    assert.equal(plan.existing.proposal, null);
    assert.ok(plan.assignments.length > 2000);
    assert.ok(plan.assignments.every((row) => row.id?.startsWith("sample_")));
    assert.equal(plan.experiment.name?.startsWith("Sample:"), true);
    assert.equal(plan.experiment.reward, "conversions");
    assert.ok(plan.assignments.every((row) => row.revenue === null));
    const description = describeSampleData(plan);
    assert.match(description, /sample_tour_headline_test/);
    assert.match(description, /no revenue is recorded/);
    assert.deepEqual(await sampleRows(), {
      experiments: 0,
      variants: 0,
      assignments: 0,
      proposals: 0,
    });
    // The same inputs build the same rows.
    const again = await planSampleData(db, options);
    assert.deepEqual(again.assignments, plan.assignments);

    // The first apply writes everything.
    const first = await applySampleData(db, plan);
    assert.deepEqual(first.inserted, {
      experiments: 1,
      variants: 2,
      assignments: plan.assignments.length,
      proposals: 1,
    });
    assert.equal(first.refreshedProposal, false);
    const written = await sampleRows();
    assert.deepEqual(written, {
      experiments: 1,
      variants: 2,
      assignments: plan.assignments.length,
      proposals: 1,
    });

    // A second run inserts nothing; it only keeps the proposal pending.
    const later = new Date(now.getTime() + 6 * 24 * 60 * 60 * 1000);
    const replan = await planSampleData(db, { ...options, now: later });
    assert.equal(replan.existing.experiment, true);
    assert.equal(replan.existing.assignments, plan.assignments.length);
    const second = await applySampleData(db, replan);
    assert.deepEqual(second.inserted, {
      experiments: 0,
      variants: 0,
      assignments: 0,
      proposals: 0,
    });
    assert.equal(second.refreshedProposal, true);
    assert.deepEqual(await sampleRows(), written);
    // The organisation and affiliate history count back from the first
    // apply, so a later run adds nothing there either (PRD 85).
    assert.ok(first.affiliate.commissions > 0);
    assert.deepEqual(second.affiliate, {
      users: 0,
      organizations: 0,
      members: 0,
      visits: 0,
      signups: 0,
      referrals: 0,
      events: 0,
      commissions: 0,
      payouts: 0,
    });

    // A month of sample agent activity (PRD 113, part A2), once: a second
    // run adds only calls made in the seconds between.
    assert.ok(first.agentCalls > 1000, `${first.agentCalls} agent calls`);
    assert.ok(second.agentCalls < 3, `${second.agentCalls} agent calls`);

    // Three draft overlays, two with a draft form, once (PRD 88, part B).
    assert.deepEqual(first.overlays, { overlays: 3, forms: 2 });
    assert.deepEqual(second.overlays, { overlays: 0, forms: 0 });
    assert.deepEqual(
      replan.overlays.existing.sort(),
      [
        ...Object.values(sampleOverlayIds),
        ...Object.values(sampleOverlayFormIds),
      ].sort(),
    );
    assert.match(description, /Overlays, as drafts no visitor sees/);
    const overlays = await db
      .select()
      .from(schema.pages)
      .where(inArray(schema.pages.id, Object.values(sampleOverlayIds)));
    assert.equal(overlays.length, 3);
    for (const overlay of overlays) {
      assert.match(overlay.slug, /^overlays\/sample-/);
      assert.equal(overlay.published, null);
      assert.equal(overlay.publishedAt, null);
      const settings = overlaySettingsOf(overlay.content);
      assert.ok(settings, `${overlay.slug} has valid settings`);
      assert.ok(settings.audience.conditions.length >= 2);
    }
    const forms = await db
      .select()
      .from(schema.forms)
      .where(inArray(schema.forms.id, Object.values(sampleOverlayFormIds)));
    assert.equal(forms.length, 2);
    for (const form of forms) {
      assert.equal(form.status, "draft");
      assert.equal(form.published, null);
      assert.ok(formDefinitionSchema.safeParse(form.draft).success);
    }
    // The newsletter's Form block names its own draft form.
    const newsletter = overlays.find(
      (overlay) => overlay.id === sampleOverlayIds.newsletter,
    );
    assert.match(
      JSON.stringify(newsletter?.content),
      new RegExp(sampleOverlayFormIds.newsletter),
    );
    // Drafts: the live site carries none of them, and still carries the
    // owner's overlay, unchanged.
    const live = await publishedOverlays(db);
    assert.ok(
      live.every(
        (row) =>
          !(Object.values(sampleOverlayIds) as string[]).includes(row.id),
      ),
    );
    const owners = async () =>
      (
        await db
          .select({
            content: schema.pages.content,
            live: schema.pages.published,
          })
          .from(schema.pages)
          .where(eq(schema.pages.id, ids.guide))
      )[0];
    assert.deepEqual(await owners(), {
      content: guide,
      live: { title: "Free guide", description: "", content: guide },
    });
    assert.ok(live.some((row) => row.id === ids.guide));

    // Organisations, members, users, pages, forms and real tests are untouched:
    // the sample's own rows all have `sample_` ids.
    assert.deepEqual(await counts(), before);
    const [page] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, ids.page));
    assert.deepEqual(page?.content, content);

    // The results read as a finished test with a day per variant.
    const experiments = createExperiments(db, { now: () => later });
    const stored = await experiments.get(sampleTour.experimentId);
    assert.equal(stored.status, "completed");
    assert.equal(stored.winnerVariantId, null);
    const results = await experiments.results(sampleTour.experimentId);
    assert.equal(results.daily.length, sampleTestDays * 2);
    assert.ok(results.variants.every((variant) => variant.visitors > 1000));
    const lift = results.variants.find((variant) => variant.key === "b");
    assert.ok(lift && lift.uplift !== null && lift.uplift > 0);

    // The proposal waits, and can't be decided or shown to visitors.
    const agentTools = createAgentTools(db, {} as AgentToolServices, {
      now: () => later,
      tools: [],
    });
    const pending = await agentTools.proposals({
      status: "pending",
      limit: 100,
    });
    const proposal = pending.proposals.find(
      (entry) => entry.id === sampleTour.proposalId,
    );
    assert.equal(proposal?.status, "pending");
    assert.equal(proposal?.user?.id, ids.demo);
    assert.equal(proposal?.source, "mcp");
    await assert.rejects(
      agentTools.decline(sampleTour.proposalId, ids.admin, null),
      /sample data/,
    );
    await assert.rejects(
      createPageRules(db, { gateFor: async () => null }).create(
        {
          experimentId: sampleTour.experimentId,
          variantId: sampleTour.variantId,
          segment: "device",
          value: "phone",
        },
        ids.admin,
      ),
      /sample data/,
    );
    await assert.rejects(
      experiments.apply(ids.admin, sampleTour.experimentId),
      /Choose a winner/,
    );

    // --remove takes it all away.
    const removed = await removeSampleData(db);
    assert.equal(removed.experiments, 1);
    assert.equal(removed.proposals, 1);
    assert.equal(removed.affiliates, 1);
    assert.equal(removed.overlays, 3);
    assert.equal(removed.overlayForms, 2);
    assert.equal(removed.agentCalls, first.agentCalls + second.agentCalls);
    assert.equal(
      (
        await db
          .select({ id: schema.pages.id })
          .from(schema.pages)
          .where(inArray(schema.pages.id, Object.values(sampleOverlayIds)))
      ).length,
      0,
    );
    // The owner's overlay stays.
    assert.deepEqual((await owners())?.content, guide);
    assert.deepEqual(await sampleRows(), {
      experiments: 0,
      variants: 0,
      assignments: 0,
      proposals: 0,
    });
  } finally {
    await removeSampleData(db);
    await db
      .delete(schema.pages)
      .where(inArray(schema.pages.id, [ids.page, ids.guide]));
    await db
      .delete(schema.organization)
      .where(eq(schema.organization.id, ids.org));
    await db
      .delete(schema.user)
      .where(inArray(schema.user.id, [ids.demo, ids.admin]));
    await pool.end();
  }
});

test("the daily refresh keeps an applied sample proposal pending and creates nothing", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const jobName = "demo-sample-proposal";
  const dayMs = 24 * 60 * 60 * 1000;
  const now = new Date("2026-11-29T09:30:00.000Z");
  const refresh = createSampleProposalRefresh(db);
  const stored = async () => {
    const [proposal] = await db
      .select({
        status: schema.agentToolProposals.status,
        createdAt: schema.agentToolProposals.createdAt,
      })
      .from(schema.agentToolProposals)
      .where(eq(schema.agentToolProposals.id, sampleTour.proposalId));
    const [job] = await db
      .select({ lastRunAt: schema.jobRuns.lastRunAt })
      .from(schema.jobRuns)
      .where(eq(schema.jobRuns.name, jobName));
    const [experiment] = await db
      .select({ id: schema.experiments.id })
      .from(schema.experiments)
      .where(eq(schema.experiments.id, sampleTour.experimentId));
    return { proposal, job, experiment };
  };
  const reset = async () => {
    await removeSampleData(db);
    await db.delete(schema.jobRuns).where(eq(schema.jobRuns.name, jobName));
  };

  try {
    await reset();

    // The seed was never applied: nothing is created, not even a job row.
    assert.equal(await refresh.run(now), "nothing");
    assert.deepEqual(await stored(), {
      proposal: undefined,
      job: undefined,
      experiment: undefined,
    });

    // An applied proposal six days old reads as new again.
    await db.insert(schema.agentToolProposals).values({
      id: sampleTour.proposalId,
      tool: "create_experiment",
      input: { name: "Sample: Clearer call to action" },
      source: "mcp",
      status: "pending",
      createdAt: new Date(now.getTime() - 6 * dayMs),
    });
    assert.equal(await refresh.run(now), "refreshed");
    const fresh = await stored();
    assert.equal(fresh.proposal?.status, "pending");
    assert.equal(
      fresh.proposal?.createdAt.toISOString(),
      new Date(now.getTime() - 40 * 60 * 1000).toISOString(),
    );
    assert.equal(fresh.job?.lastRunAt.toISOString(), now.toISOString());
    assert.equal(fresh.experiment, undefined);

    // Once a day: a later run the same UTC day leaves it alone.
    const laterToday = new Date(now.getTime() + 10 * 60 * 60 * 1000);
    assert.equal(await refresh.run(laterToday), "not-due");
    assert.deepEqual(
      (await stored()).proposal?.createdAt,
      fresh.proposal?.createdAt,
    );

    // The next day it runs again.
    const tomorrow = new Date(now.getTime() + dayMs);
    assert.equal(await refresh.run(tomorrow), "refreshed");
    assert.equal(
      (await stored()).proposal?.createdAt.toISOString(),
      new Date(tomorrow.getTime() - 40 * 60 * 1000).toISOString(),
    );

    // A decided proposal keeps its time.
    const decidedAt = new Date(now.getTime() - 3 * dayMs);
    await db
      .update(schema.agentToolProposals)
      .set({ status: "declined", createdAt: decidedAt })
      .where(eq(schema.agentToolProposals.id, sampleTour.proposalId));
    assert.equal(
      await refresh.run(new Date(now.getTime() + 2 * dayMs)),
      "nothing",
    );
    const decided = await stored();
    assert.equal(decided.proposal?.status, "declined");
    assert.equal(
      decided.proposal?.createdAt.toISOString(),
      decidedAt.toISOString(),
    );
  } finally {
    await reset();
    await pool.end();
  }
});

test("refreshSampleExperiment rebuilds Variant B from the updated live page without touching other sample data", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const suffix = crypto.randomUUID().slice(0, 8);
  const demoId = `demo-refresh-${suffix}`;
  const pageId = `page-refresh-${suffix}`;
  const slug = `refresh-home-${suffix}`;
  const now = new Date("2026-12-11T12:00:00.000Z");
  const firstContent = starterPageContent("Old hero headline");
  const updatedContent = starterPageContent(
    "The platform you own,\ndown to the code.",
  );
  try {
    await removeSampleData(db);
    await db.insert(schema.user).values({
      id: demoId,
      name: "Demo",
      email: `${demoId}@example.com`,
      role: "viewer",
    });
    await db.insert(schema.pages).values({
      id: pageId,
      slug,
      title: "Home",
      content: firstContent,
      published: {
        title: "Home",
        description: "",
        content: firstContent,
      },
      publishedAt: now,
    });
    const env = readEnvironment({
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
      BETTER_AUTH_URL: "http://localhost:4300",
      APP_ORIGIN: "http://localhost:4300",
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      STRIPE_PRICE_PRO: "price_sample_pro",
      STRIPE_PRICE_TEAM: "price_sample_team",
    });
    const initialPlan = await planSampleData(db, {
      demoEmail: `${demoId}@example.com`,
      pageSlug: slug,
      now,
      env,
    });
    await applySampleData(db, initialPlan);

    // Update the published homepage and refresh ONLY the sample experiment.
    await db
      .update(schema.pages)
      .set({
        content: updatedContent,
        published: {
          title: "Home",
          description: "",
          content: updatedContent,
        },
        publishedAt: now,
      })
      .where(eq(schema.pages.id, pageId));

    const freshPlan = await planSampleData(db, {
      demoEmail: `${demoId}@example.com`,
      pageSlug: slug,
      now,
      env,
    });
    const refreshed = await refreshSampleExperiment(db, freshPlan);
    assert.equal(refreshed.deleted, 1);
    assert.equal(refreshed.inserted.experiments, 1);
    assert.equal(refreshed.inserted.variants, 2);
    assert.ok(refreshed.inserted.assignments > 0);

    const [variantB] = await db
      .select()
      .from(schema.experimentVariants)
      .where(eq(schema.experimentVariants.id, sampleTour.variantId));
    assert.ok(variantB);
    assert.deepEqual(variantB.base, updatedContent);
    assert.match(JSON.stringify(variantB.content), /Own your whole stack/);
    assert.doesNotMatch(JSON.stringify(variantB.content), /Old hero headline/);

    // Other sample data (e.g. pending proposal) stayed intact.
    const [proposal] = await db
      .select()
      .from(schema.agentToolProposals)
      .where(eq(schema.agentToolProposals.id, sampleTour.proposalId));
    assert.ok(proposal);
  } finally {
    await removeSampleData(db);
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await db.delete(schema.user).where(eq(schema.user.id, demoId));
    await pool.end();
  }
});
