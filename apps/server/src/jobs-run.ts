// Runs one of your scheduled jobs against your database now, in the
// foreground (PRD 105, part B), and prints how it went. The run is marked
// manual, as Run now in Admin → Developers marks it, and the job's
// schedule doesn't move. A job that's running on a server right now isn't
// run twice: it says so and stops.
//
//   pnpm jobs:run weeklySignUps
//   pnpm jobs:run --list
import { createDatabase } from "@repo/db";
import app from "./app/index.js";
import { readEnvironment } from "./config/env.js";
import { createLogger } from "./lib/logger.js";
import { createEventStore } from "./modules/analytics/store.js";
import { createTemplateEmail } from "./modules/auth/email.js";
import { organizationEntitlements } from "./modules/billing/queries.js";
import { createEmailBrand, setEmailDesign } from "./modules/email/brand.js";
import { setTemplateEdits } from "./modules/email/edits.js";
import { createEmailTemplates } from "./modules/email/templates.js";
import { signHookFileLinks } from "./modules/forms/files.js";
import { createAppEvents } from "./modules/hooks/service.js";

const usage = "Usage: pnpm jobs:run <job> | --list";
const args = process.argv.slice(2);
if (args.includes("--list")) {
  if (!app.jobs.length)
    console.log("No jobs yet. Add one in apps/server/src/app/index.ts.");
  for (const job of app.jobs)
    console.log(
      `${job.name.padEnd(24)} ${job.cron.padEnd(16)} ${job.schedule}`,
    );
  process.exit(0);
}
const [name, ...rest] = args;
if (!name || rest.length) {
  console.error(usage);
  process.exit(2);
}
if (!app.job(name)) {
  console.error(
    app.jobs.length
      ? `No job is called "${name}" (--list shows them)`
      : `No job is called "${name}". Register one under \`jobs\` in apps/server/src/app/index.ts.`,
  );
  process.exit(1);
}

const env = readEnvironment();
const { db, pool } = createDatabase(env.DATABASE_URL);
const logger = createLogger(env);
// Emails go out with the edits admins saved, in the brand's design, as
// the server sends them.
setTemplateEdits(createEmailTemplates(db, env).current, (message) =>
  logger.warn(message),
);
setEmailDesign(createEmailBrand(db).current, (message) => logger.warn(message));
const events = createEventStore(db, { logger });
// The same context the server gives a job: plans as billing reads them,
// analytics and email.
const appEventsService = createAppEvents(db, {
  app,
  logger,
  events,
  email: createTemplateEmail(env),
  beforeRun: signHookFileLinks(env),
  entitlements: (organizationId) =>
    organizationEntitlements(db, organizationId),
});
let failed = true;
try {
  const run = await appEventsService.jobs.runNow(name, { wait: true });
  failed = run.status !== "succeeded";
  console.log(
    `${failed ? "✗" : "✓"} ${run.job} ${run.status.replace("_", " ")} in ${run.durationMs ?? 0} ms`,
  );
  if (run.error) console.log(`  ${run.error}`);
  if (run.stack)
    console.log(
      run.stack
        .split("\n")
        .slice(1)
        .map((line) => `  ${line.trim()}`)
        .join("\n"),
    );
  console.log(`Run ${run.id}; Admin → Developers shows it, marked manual.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
} finally {
  await events.flush();
  await pool.end();
}
process.exit(failed ? 1 : 0);
