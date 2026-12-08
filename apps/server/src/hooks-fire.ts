// Raises one of the app's events against your database and runs its hooks
// now, in the foreground (PRD 105), printing how each went. The event is
// saved as a test, so Admin → Developers shows it marked as one, and a
// failed run isn't retried. Without --payload it sends the event's sample.
//
//   pnpm hooks:fire user.signed_up
//   pnpm hooks:fire form.submitted --payload ./answer.json
//   pnpm hooks:fire --list
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { appEventNames, appEvents, isAppEventName } from "@repo/contracts";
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

const usage = "Usage: pnpm hooks:fire <event> [--payload file.json] | --list";
const args = process.argv.slice(2);
if (args.includes("--list")) {
  for (const name of appEventNames) {
    const hooks = app.forEvent(name).map((hook) => hook.name);
    console.log(
      `${name.padEnd(24)} ${appEvents[name].sentWhen}${hooks.length ? `\n${" ".repeat(25)}hooks: ${hooks.join(", ")}` : ""}`,
    );
  }
  process.exit(0);
}
const [name, flag, file] = args;
if (
  !name ||
  !isAppEventName(name) ||
  (flag && (flag !== "--payload" || !file))
) {
  console.error(
    name && !isAppEventName(name)
      ? `"${name}" isn't one of the app's events (--list shows them)`
      : usage,
  );
  process.exit(2);
}
if (!app.forEvent(name).length) {
  console.error(
    `No hook runs on ${name}. Register one in apps/server/src/app/index.ts.`,
  );
  process.exit(1);
}
// pnpm runs this inside apps/server; a relative path is from where you ran it.
const payload: unknown = file
  ? JSON.parse(
      await readFile(
        resolve(process.env.INIT_CWD ?? process.cwd(), file),
        "utf8",
      ),
    )
  : appEvents[name].sample;
const parsed = appEvents[name].schema.safeParse(payload);
if (!parsed.success) {
  console.error(`That payload isn't a ${name}:`);
  for (const issue of parsed.error.issues)
    console.error(`  ${issue.path.join(".") || "payload"}: ${issue.message}`);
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
// The same context the server gives a hook: plans as billing reads them,
// analytics, email and signed file links.
const appEventsService = createAppEvents(db, {
  app,
  logger,
  events,
  email: createTemplateEmail(env),
  beforeRun: signHookFileLinks(env),
  entitlements: (organizationId) =>
    organizationEntitlements(db, organizationId),
});
let failures = 0;
try {
  const { eventId, runs } = await appEventsService.fire(
    name,
    parsed.data as never,
  );
  for (const run of runs) {
    const last = run.attempts.at(-1);
    const ok = run.status === "succeeded";
    if (!ok) failures += 1;
    console.log(
      `${ok ? "✓" : "✗"} ${run.hook} ${last ? `${last.outcome} in ${last.durationMs} ms` : "didn't run"}`,
    );
    if (last?.error) console.log(`  ${last.error}`);
    if (last?.stack)
      console.log(
        last.stack
          .split("\n")
          .slice(1)
          .map((line) => `  ${line.trim()}`)
          .join("\n"),
      );
  }
  console.log(`Event ${eventId}; Admin → Developers shows each run.`);
} finally {
  await events.flush();
  await pool.end();
}
process.exit(failures ? 1 : 0);
