/*
 * Sample data for the demo tour (PRD 56): a finished headline test with
 * daily numbers on the home page, and an agent proposal waiting in
 * Admin → Agents. Both are labelled sample data in the admin panel. And
 * (PRD 85) the demo account's organisation, Northwind Studio, with three
 * teammates and the Pro plan, and its approved affiliate account with five
 * months of visits, referred sign-ups, commissions and payouts, labelled on
 * Team and Refer and earn. And (PRD 88, part B) three draft overlays made
 * from their starters, with rules to read: a newsletter modal and a free
 * guide slide-in, each with its draft form, and a launch week top bar.
 * Drafts never reach visitors; the demo account opens them in the editor
 * over a page, read-only. And (PRD 93, part C) eight orders of the sample
 * products, paid and refunded through billing's webhook code, some
 * fulfilled and one cancelled, for Admin → Store → Orders (add the sample
 * products in Admin → Store first). And (PRD 113, part A2) 30 days of
 * sample agent calls from the teammates and visitors for Admin → Agents →
 * Analytics, which the server's hourly upkeep keeps up to date. And replies
 * by the teammates and a customer on the site template's sample community
 * posts (add the sample spaces with the site patch first), each labelled
 * Sample data in the community; nobody is notified and no thread moves up.
 *
 * A dry run by default: it prints what it would insert and writes nothing.
 *
 *   DATABASE_URL=... DEMO_EMAIL=demo@example.com \
 *     pnpm --filter @repo/server demo:sample-data            # dry run
 *   ... pnpm --filter @repo/server demo:sample-data --apply  # write it
 *   ... pnpm --filter @repo/server demo:sample-data --remove # delete it
 *
 * --page <slug> puts the test on another page (default: home). Every row has
 * a fixed `sample_` id, so running --apply again inserts nothing; it only
 * resets the pending proposal's clock. There's no need to: once applied,
 * the server does that daily, so the proposal never reads as expired.
 * DEMO_EMAIL must belong to a viewer, the same rule as the sign-in page's
 * demo login. The invoices, refund and plan go through billing's webhook
 * code as sample events and the payouts through the affiliates service, so
 * it reads the server's whole environment (run it where the server runs,
 * or with its variables); it never calls Stripe or sends email. --remove
 * deletes the sample organisations, people, affiliate account and events,
 * the sample overlays with their forms, the sample orders, the sample
 * community replies and the sample agent calls.
 */
import { createDatabase } from "@repo/db";
import { readEnvironment } from "../src/config/env.js";
import {
  applySampleData,
  describeSampleData,
  planSampleData,
  refreshSampleExperiment,
  removeSampleData,
  SampleDataError,
} from "../src/modules/demo/sample-data.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const remove = args.includes("--remove");
const refreshExperiment = args.includes("--refresh-experiment");
const pageAt = args.indexOf("--page");
const pageSlug = pageAt >= 0 ? args[pageAt + 1] : undefined;
const url = process.env.DATABASE_URL;
const demoEmail = process.env.DEMO_EMAIL;
if (!url) throw new Error("Set DATABASE_URL");
if ([apply, remove, refreshExperiment].filter(Boolean).length > 1)
  throw new Error("Pass only one of --apply, --remove or --refresh-experiment");

const { db, pool } = createDatabase(url);
try {
  if (remove) {
    const removed = await removeSampleData(db);
    console.log(
      `Removed ${removed.experiments} sample experiment(s) (with their variants and assignments) and ${removed.proposals} sample proposal(s).`,
    );
    console.log(
      `Removed ${removed.affiliates} sample affiliate account(s) with ${removed.commissions} commission(s) and ${removed.payouts} payout(s), ${removed.organizations} organisation(s), ${removed.users} sample people and ${removed.events} sample billing event(s).`,
    );
    console.log(
      `Removed ${removed.overlays} sample overlay(s) and ${removed.overlayForms} sample form(s).`,
    );
    console.log(`Removed ${removed.storeOrders} sample store order(s).`);
    console.log(
      `Removed ${removed.communityReplies} sample community reply(ies).`,
    );
    console.log(
      `Removed ${removed.agentCalls} sample agent call(s); the hourly upkeep adds no more.`,
    );
    console.log(
      `Removed showcase sample rows: ${removed.showcase.bookingTypes} booking type(s), ${removed.showcase.bookings} booking(s), ${removed.showcase.roadmapItems} roadmap item(s), ${removed.showcase.flags} flag(s), ${removed.showcase.npsResponses} NPS response(s), ${removed.showcase.creditLedger} credit ledger row(s), ${removed.showcase.reviews} review(s), ${removed.showcase.comments} comment(s), ${removed.showcase.gifts} gift(s), ${removed.showcase.paywalls} paywall(s), ${removed.showcase.videos} video(s), ${removed.showcase.flows} flow(s).`,
    );
  } else {
    if (!demoEmail) throw new Error("Set DEMO_EMAIL to the demo login");
    const plan = await planSampleData(db, {
      demoEmail,
      pageSlug,
      env: readEnvironment(),
    });
    console.log(describeSampleData(plan));
    console.log(
      "Agent calls: the last 30 days of sample MCP calls for Agents → Analytics, kept up to date by the server's hourly upkeep; calls already there stay as they are.",
    );
    console.log("");
    if (refreshExperiment) {
      const refreshed = await refreshSampleExperiment(db, plan);
      console.log(
        `Replaced ${refreshed.deleted} sample experiment(s) with ${refreshed.inserted.experiments} experiment, ${refreshed.inserted.variants} variants and ${refreshed.inserted.assignments} assignments from ${plan.page.title} (${plan.page.slug}).`,
      );
    } else if (!apply) {
      console.log("Dry run: nothing was written. Pass --apply to write it.");
    } else {
      const result = await applySampleData(db, plan);
      const { inserted } = result;
      console.log(
        `Inserted ${inserted.experiments} experiment, ${inserted.variants} variants, ${inserted.assignments} assignments and ${inserted.proposals} proposal.`,
      );
      const { affiliate } = result;
      console.log(
        `Inserted ${affiliate.organizations} organisation(s), ${affiliate.users} people, ${affiliate.members} membership(s), ${affiliate.visits} day/tag visit counts, ${affiliate.signups} sign-up(s) and ${affiliate.referrals} referral(s); billing applied ${affiliate.events} sample event(s), which earned ${affiliate.commissions} commission(s); ${affiliate.payouts} payout(s) recorded.`,
      );
      console.log(
        `Inserted ${result.overlays.overlays} draft overlay(s) and ${result.overlays.forms} draft form(s).`,
      );
      const { orders } = result;
      console.log(
        `Inserted ${orders.orders} sample order(s); billing paid ${orders.paid} and applied ${orders.refunds} refund(s); ${orders.fulfilled} fulfilled and ${orders.cancelled} cancelled.`,
      );
      console.log(
        `Inserted ${result.community.replies} sample community reply(ies) on the template's sample posts; nobody was notified and no thread moved up.`,
      );
      console.log(
        result.agentCalls
          ? `Inserted ${result.agentCalls} sample agent call(s) over the last 30 days; the hourly upkeep keeps them coming.`
          : "The sample agent calls were already there; the hourly upkeep keeps them coming.",
      );
      const s = result.showcase;
      console.log(
        `Inserted showcase sample rows: ${s.bookingTypes} booking type(s), ${s.bookings} booking(s), ${s.roadmapItems} roadmap item(s) (${s.roadmapVotes} votes), ${s.flags} flag(s), ${s.npsResponses} NPS response(s), ${s.healthSnapshots} health snapshot(s), ${s.creditLedger} credit ledger row(s), ${s.reviews} review(s), ${s.comments} comment(s), ${s.gifts} gift(s), ${s.paywalls} paywall(s), ${s.videos} video(s) (${s.videoViews} views), ${s.flows} flow(s) (${s.flowRuns} runs).`,
      );
      if (result.refreshedProposal)
        console.log(
          "The sample proposal was already stored; its created time was reset so it stays pending.",
        );
    }
  }
} catch (error) {
  if (!(error instanceof SampleDataError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
