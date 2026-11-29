/*
 * Sample data for the demo tour (PRD 56): a finished headline test with
 * daily numbers on the home page, and an agent proposal waiting in
 * Admin → Agents. Both are labelled sample data in the admin panel.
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
 * demo login. Nothing here touches organisations, users or pages.
 */
import { createDatabase } from "@repo/db";
import {
  applySampleData,
  describeSampleData,
  planSampleData,
  removeSampleData,
  SampleDataError,
} from "../src/modules/demo/sample-data.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const remove = args.includes("--remove");
const pageAt = args.indexOf("--page");
const pageSlug = pageAt >= 0 ? args[pageAt + 1] : undefined;
const url = process.env.DATABASE_URL;
const demoEmail = process.env.DEMO_EMAIL;
if (!url) throw new Error("Set DATABASE_URL");
if (apply && remove) throw new Error("Pass --apply or --remove, not both");

const { db, pool } = createDatabase(url);
try {
  if (remove) {
    const removed = await removeSampleData(db);
    console.log(
      `Removed ${removed.experiments} sample experiment(s) (with their variants and assignments) and ${removed.proposals} sample proposal(s).`,
    );
  } else {
    if (!demoEmail) throw new Error("Set DEMO_EMAIL to the demo login");
    const plan = await planSampleData(db, { demoEmail, pageSlug });
    console.log(describeSampleData(plan));
    console.log("");
    if (!apply) {
      console.log("Dry run: nothing was written. Pass --apply to write it.");
    } else {
      const result = await applySampleData(db, plan);
      const { inserted } = result;
      console.log(
        `Inserted ${inserted.experiments} experiment, ${inserted.variants} variants, ${inserted.assignments} assignments and ${inserted.proposals} proposal.`,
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
