import { decimalAmount } from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import {
  affiliateEmailConfigured,
  type createEmailSender,
  type TransactionalEmail,
} from "../auth/email.js";

export type SendEmail = ReturnType<typeof createEmailSender>;
export type NotifyLogger = Pick<Logger, "warn"> & Partial<Pick<Logger, "info">>;

// What an affiliate can be told, and the setting that turns each off.
export type AffiliateNotice =
  | { kind: "approved" | "rejected" }
  | { kind: "commission"; amount: number; currency: string }
  | { kind: "payout"; amount: number; currency: string; month: string };
const settingFor = {
  approved: "notifyDecisions",
  rejected: "notifyDecisions",
  commission: "notifyCommissions",
  payout: "notifyPayouts",
} as const;

const money = (amount: number, currency: string) =>
  `${decimalAmount(amount, currency)} ${currency.toUpperCase()}`;

function copy(notice: AffiliateNotice) {
  switch (notice.kind) {
    case "approved":
      return {
        subject: "You're in the affiliate program",
        body: "Your application was approved. Your link is ready to share on your affiliate page.",
      };
    case "rejected":
      return {
        subject: "About your affiliate application",
        body: "Your application wasn't approved this time. You can apply again from your affiliate page.",
      };
    case "commission":
      return {
        subject: `You earned ${money(notice.amount, notice.currency)}`,
        body: `A customer you referred paid, so you earned ${money(notice.amount, notice.currency)} in commission. It's approved once the refund window ends.`,
      };
    case "payout":
      return {
        subject: `Payout of ${money(notice.amount, notice.currency)} sent`,
        body: `We recorded a payout of ${money(notice.amount, notice.currency)} for ${notice.month}.`,
      };
  }
}

// Emails for the affiliate program, through the auth module's sender. They
// never block or fail the work that caused them: callers fire and forget,
// and a failure is logged without the address. Without a template the
// notice is logged in development and skipped elsewhere.
export function createNotifier(
  db: Database,
  env: Environment,
  sendEmail: SendEmail,
  logger: NotifyLogger,
) {
  const configured = affiliateEmailConfigured(env);
  async function send(message: Omit<TransactionalEmail, "kind">) {
    if (!configured) {
      if (env.NODE_ENV === "development")
        logger.info?.(
          { subject: message.subject, url: message.url },
          "Affiliate email (not sent: set LOOPS_AFFILIATE_TEMPLATE_ID)",
        );
      return;
    }
    try {
      await sendEmail({ kind: "affiliate", ...message });
    } catch (error) {
      logger.warn(
        {
          subject: message.subject,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Affiliate email failed",
      );
    }
  }
  const affiliatePage = `${env.APP_ORIGIN}/affiliates`;

  return {
    // Tells an affiliate about their account, unless they turned it off.
    async affiliate(affiliateId: string, notice: AffiliateNotice) {
      const [row] = await db
        .select({
          email: schema.user.email,
          name: schema.user.name,
          wants: schema.affiliates[settingFor[notice.kind]],
        })
        .from(schema.affiliates)
        .innerJoin(schema.user, eq(schema.user.id, schema.affiliates.userId))
        .where(eq(schema.affiliates.id, affiliateId))
        .limit(1);
      if (!row?.wants) return;
      await send({
        email: row.email,
        name: row.name,
        url: affiliatePage,
        ...copy(notice),
      });
    },
    // Invites someone to join a group. Sent whatever their settings, since
    // they aren't an affiliate yet.
    async invite(email: string, groupName: string, url: string) {
      await send({
        email,
        name: "",
        url,
        subject: "You're invited to our affiliate program",
        body: `You're invited to join the affiliate program (${groupName}). Open the link, sign in or create an account with this email address, and add where payouts should go. You're approved straight away.`,
      });
    },
    // Tells every admin that an application is waiting.
    async newApplication(applicantName: string) {
      const admins = await db
        .select({ email: schema.user.email, name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.role, "admin"));
      for (const admin of admins)
        await send({
          email: admin.email,
          name: admin.name,
          url: `${env.APP_ORIGIN}/admin/affiliates?tab=applications`,
          subject: "New affiliate application",
          body: `${applicantName} applied to the affiliate program.`,
        });
    },
  };
}
export type Notifier = ReturnType<typeof createNotifier>;
