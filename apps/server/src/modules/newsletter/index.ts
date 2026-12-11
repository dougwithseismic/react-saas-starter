/*
 * The newsletter (PRD 100), put together: posts and what readers see
 * (service.ts), and sending (sending.ts), sharing one block check; and
 * growing it (part B): welcome emails, referrals and revenue per post.
 */
import type { Database } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { Audience } from "../audience/service.js";
import type { Audit } from "../audit/service.js";
import { currentEmailDesign } from "../email/brand.js";
import { providerFromEnv } from "../email/transport.js";
import { createPolls } from "../polls/service.js";
import { emailDomain } from "../sso/domain.js";
import type { DnsResolver } from "./dns.js";
import { createNewsletterPolls } from "./polls.js";
import { createReferrals } from "./referrals.js";
import { createVisitRecorder, revenueReport } from "./revenue.js";
import { createSending, type ProviderInfo } from "./sending.js";
import { createNewsletterPosts } from "./service.js";
import { createWelcome } from "./welcome.js";

export type NewsletterOptions = {
  logger: Pick<Logger, "info" | "warn">;
  audience: Pick<
    Audience,
    "unsubscribeToken" | "unsubscribe" | "byUnsubscribeToken"
  >;
  audit?: Pick<Audit, "record">;
  analytics?: AnalyticsSink;
  /** The provider; without one, the environment's (tests pass a fake). */
  provider?: ProviderInfo;
  resolver?: DnsResolver;
  now?: () => Date;
};

export function createNewsletter(
  db: Database,
  env: Pick<
    Environment,
    | "APP_ORIGIN"
    | "APP_NAME"
    | "BETTER_AUTH_SECRET"
    | "NODE_ENV"
    | "EMAIL_FROM"
    | "EMAIL_PROVIDER"
    | "NEWSLETTER_PROVIDER"
    | "RESEND_API_KEY"
    | "RESEND_WEBHOOK_SECRET"
    | "AWS_SES_REGION"
    | "AWS_SES_ACCESS_KEY_ID"
    | "AWS_SES_SECRET_ACCESS_KEY"
    | "AWS_SES_CONFIGURATION_SET"
    | "AWS_SES_SNS_TOPIC_ARN"
  >,
  options: NewsletterOptions,
) {
  const provider =
    options.provider ??
    providerFromEnv(env, (line) =>
      options.logger.info(line, "Newsletter email (development log)"),
    );
  // Sending's block decides whether posts may go by email; posts are
  // what sending reads. Each gets the other through this late binding.
  let block: () => Promise<string | null> = async () => null;
  // The site's addresses come from the routes, which are made after this.
  let sitePaths: (() => Promise<Set<string>>) | undefined;
  const polls = createPolls(db, { now: options.now });
  const posts = createNewsletterPosts(db, {
    now: options.now,
    sendBlock: () => block(),
    polls,
    emailDesign: currentEmailDesign,
  });
  const sending = createSending(db, {
    origin: env.APP_ORIGIN,
    siteName: env.APP_NAME,
    secret: env.BETTER_AUTH_SECRET,
    provider,
    posts,
    audience: options.audience,
    audit: options.audit,
    logger: options.logger,
    resolver: options.resolver,
    sesRegion: env.AWS_SES_REGION,
    // EMAIL_FROM is an address, or a name and an address in <>.
    accountDomain:
      emailDomain(env.EMAIL_FROM?.match(/<([^>]+)>/)?.[1] ?? env.EMAIL_FROM) ??
      undefined,
    sitePaths: () =>
      sitePaths ? sitePaths() : Promise.reject(new Error("No site addresses")),
    polls,
    now: options.now,
  });
  block = sending.block;
  const welcome = createWelcome(db, {
    sending,
    logger: options.logger,
    now: options.now,
  });
  const referrals = createReferrals(db, {
    origin: env.APP_ORIGIN,
    audience: options.audience,
    audit: options.audit,
    analytics: options.analytics,
    logger: options.logger,
    now: options.now,
  });
  // A schedule that comes due changes the site as a click does: the
  // renderer clears its pages when told.
  const published: (() => void)[] = [];
  return {
    posts,
    sending: {
      ...sending,
      async tick() {
        // Welcome emails too late to send are skipped before the queue runs.
        const late = await welcome.skipLate();
        const result = await sending.tick();
        if (result.published) for (const listener of published) listener();
        return { ...result, late };
      },
    },
    welcome,
    referrals,
    /** A post's poll: votes on the site and from the email (PRD 120). */
    polls: createNewsletterPolls(db, { polls, voteFrom: sending.voteFrom }),
    /** For Analytics' event store: newsletter visits, for revenue per post. */
    recordVisit: createVisitRecorder(db, { logger: options.logger }),
    revenue: (days: number) =>
      revenueReport(db, { days, now: options.now?.() ?? new Date() }),
    provider,
    onPublished(listener: () => void) {
      published.push(listener);
    },
    /** Where the pre-send check finds the site's addresses. */
    readsAddresses(paths: () => Promise<Set<string>>) {
      sitePaths = paths;
    },
  };
}
export type Newsletter = ReturnType<typeof createNewsletter>;
