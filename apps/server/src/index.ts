import { serve } from "@hono/node-server";
import { createDatabase } from "@repo/db";
import { createApp } from "./app.js";
import { readEnvironment } from "./config/env.js";
import { withClientIp } from "./lib/client-ip.js";
import { createLogger } from "./lib/logger.js";
import { createAffiliates } from "./modules/affiliates/service.js";
import { createAnalytics } from "./modules/analytics/analytics.js";
import { createAttribution } from "./modules/analytics/attribution.js";
import { createEventStore } from "./modules/analytics/store.js";
import { createAuth } from "./modules/auth/auth.js";
import {
  createEmailSender,
  missingEmailSettings,
} from "./modules/auth/email.js";
import { missingBillingSettings } from "./modules/billing/config.js";
import { combineHooks } from "./modules/billing/hooks.js";
import { createBilling } from "./modules/billing/service.js";
import { createFlagDigest } from "./modules/experiments/digest.js";
import { createExperiments } from "./modules/experiments/service.js";

const env = readEnvironment();
const { db, pool } = createDatabase(env.DATABASE_URL);
const logger = createLogger(env);
pool.on("error", (error) => {
  const code =
    "code" in error && typeof error.code === "string" ? error.code : undefined;
  logger.error(
    { errorName: error.name, errorCode: code },
    "Idle database connection failed",
  );
});
const events = createEventStore(db, { logger });
const analytics = createAnalytics(env, logger, events);
const affiliates = createAffiliates(db, env, { analytics, logger });
const experiments = createExperiments(db, {
  logger,
  appOrigin: env.APP_ORIGIN,
});
const attribution = createAttribution(db, { logger });
const billing = createBilling(db, env, {
  analytics,
  logger,
  hooks: combineHooks(affiliates.hooks, experiments.hooks, attribution.hooks),
});
const app = createApp(
  db,
  createAuth(db, env, analytics, logger),
  env,
  logger,
  billing,
  affiliates,
  experiments,
  events,
  undefined,
  attribution,
);
const server = serve({
  fetch: (request, bindings) =>
    app.fetch(
      withClientIp(
        request,
        bindings.incoming.socket.remoteAddress,
        env.TRUSTED_PROXY_IPS,
      ),
    ),
  port: env.PORT,
});
logger.info({ port: env.PORT }, "API started");
const missingEmail = missingEmailSettings(env);
if (missingEmail.length)
  logger.warn(
    { missing: missingEmail },
    "Email delivery is not fully configured; affected password reset, verification and invitation emails will not send",
  );
const missingBilling = missingBillingSettings(env);
if (missingBilling.length)
  logger.warn(
    { missing: missingBilling },
    "Billing is switched off; set the Stripe keys to take payments",
  );
else if (
  env.NODE_ENV !== "production" &&
  /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY ?? "")
)
  logger.warn("A live Stripe key is set outside production");
// Approve commissions whose refund window has passed, so the table is
// current for anything that reads it directly. Reads through the API do this
// too.
async function approveCommissions() {
  try {
    await affiliates.approveDue();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Approving due affiliate commissions failed; the next run retries",
    );
  }
}
void approveCommissions();
const approvals = setInterval(approveCommissions, 60 * 60 * 1000);
approvals.unref();
// Analytics events past the retention window are deleted once a day.
async function pruneEvents() {
  try {
    await events.prune();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Pruning old analytics events failed; the next run retries",
    );
  }
}
void pruneEvents();
const pruning = setInterval(pruneEvents, 24 * 60 * 60 * 1000);
pruning.unref();
// The daily email to admins about experiments that need a decision. Checked
// every hour; it goes once a day, from 08:00 UTC.
const flagDigest = createFlagDigest(db, env, {
  experiments,
  sendEmail: createEmailSender(env),
  logger,
});
async function sendFlagDigest() {
  try {
    await flagDigest.run();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "The experiment flags email failed",
    );
  }
}
void sendFlagDigest();
const digests = setInterval(sendFlagDigest, 60 * 60 * 1000);
digests.unref();
// Scheduled starts and stops (PRD 43), every five minutes.
async function runSchedule() {
  try {
    const done = await experiments.runSchedule();
    if (done.started || done.stopped)
      logger.info(done, "Experiment schedule applied");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "The experiment schedule failed",
    );
  }
}
void runSchedule();
const schedule = setInterval(runSchedule, 5 * 60 * 1000);
schedule.unref();
// Coupon codes of affiliates no longer approved are turned off in Stripe
// (PRD 45). A decision does this at once; this catches account deletions
// and calls Stripe refused.
async function sweepCoupons() {
  try {
    const done = await affiliates.sweepCoupons();
    if (done) logger.info({ done }, "Turned off coupon codes");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Turning off coupon codes failed; the next run retries",
    );
  }
}
void sweepCoupons();
const sweeps = setInterval(sweepCoupons, 5 * 60 * 1000);
sweeps.unref();
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(approvals);
  clearInterval(pruning);
  clearInterval(digests);
  clearInterval(schedule);
  clearInterval(sweeps);
  server.close(async () => {
    await analytics.shutdown();
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
