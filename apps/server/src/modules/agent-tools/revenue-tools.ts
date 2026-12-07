/*
 * Revenue for agents (PRD 127): Analytics → Revenue in one read. Counts
 * and sums only: the latest movements come without the customer.
 */
import { type RevenueReport, revenueWindows } from "@repo/contracts";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { RevenueInput } from "../analytics/revenue.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const inputSchema = z
  .object({
    months: z
      .literal(revenueWindows)
      .default(12)
      .describe("The window in UTC months, this month included"),
    plan: z
      .string()
      .max(60)
      .optional()
      .describe("A plan id, to narrow MRR and its movements to that plan"),
    currency: z
      .string()
      .max(10)
      .optional()
      .describe("One of the report's `currencies`; the main one when left out"),
  })
  .strict();

export type RevenueReader = (
  input: Pick<RevenueInput, "months" | "plan" | "currency" | "privacy">,
) => Promise<RevenueReport>;

export function revenueTools({
  revenue,
}: {
  revenue?: RevenueReader;
}): AgentTool[] {
  return [
    defineTool({
      name: "revenue_report",
      title: "Read revenue",
      description:
        "Monthly recurring revenue over the last 6, 12 or 24 UTC months (`months`, 12 by default), from the subscriptions Stripe's webhook wrote. `now` is MRR, ARR (MRR times 12), paying customers and subscriptions, trials (what they'd add) and past-due subscriptions. `series` is each month, oldest first: MRR as it ended, new, reactivation, expansion, contraction and churn, MRR by plan, and `revenue`: plan invoices, store, course and gift takings less refunds and lost chargebacks, with what the newsletter is credited with. `plans` is each plan's MRR, subscriptions and own movements; `cancellations` counts the reasons subscribers gave in Stripe's portal; `churn` is the last whole month's churned MRR over the MRR it started with. MRR is the plan price a month times the quantity (a yearly price counts a twelfth), before discounts and tax, for active and past_due subscriptions only: trials, paused and unpaid ones count nothing. `recordedSince` is when plan, seat and price changes started being kept: before it a subscription counts at the price it had then. `plan` narrows MRR to one plan; `currency` picks one of `currencies` (amounts are never converted). `incompleteBefore` is when the last subscription with no price on record stopped counting: months before it leave such subscriptions out, and `churn.incomplete` says the rate can't be worked out for that reason. Amounts are in the smallest currency unit. No customer is named. Reads only.",
      audience: "admin",
      input: inputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
      async handler(input, { session }) {
        if (!revenue)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "Revenue isn't available here",
            503,
          );
        // Sums only: an agent's answer may be pasted anywhere, so no
        // movement names its customer. A read-only account is listed the
        // demo seed's movements alone, as on the page.
        const report = await revenue({
          ...input,
          privacy: privacyFor(session.user),
        });
        return {
          ...report,
          changes: report.changes.map((change) => ({
            ...change,
            organization: null,
          })),
        };
      },
    }),
  ];
}
