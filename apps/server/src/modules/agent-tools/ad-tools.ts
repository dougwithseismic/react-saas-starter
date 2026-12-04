/*
 * Return on ad spend for agents (PRD 103, part B): Analytics → Ads in one
 * read. Counts and sums only, no person in it; which environment
 * variables are unset, never their values.
 */
import { adLimits, analyticsWindows } from "@repo/contracts";
import { z } from "zod";
import type { Ads } from "../ads/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const inputSchema = z
  .object({
    days: z
      .literal(analyticsWindows)
      .default(30)
      .describe("The window in UTC days, today included"),
  })
  .strict();

export function adTools({ ads }: { ads?: Ads }): AgentTool[] {
  return [
    defineTool({
      name: "ad_returns",
      title: "Read return on ad spend",
      description: `Meta ad spend over the last 7, 30 or 90 UTC days (\`days\`, 30 by default) beside the Stripe revenue its visitors brought, and return on ad spend from that revenue: in total, each day, and by campaign with its ads (most spend first). Revenue is paid store orders and invoices less refunds and lost chargebacks, credited to the Meta visit nearest before the payment within ${adLimits.attributionDays} days (by the visit's utm_campaign and utm_content, which name the campaign and ad by id or name), or to Meta's click cookie for an order. Spend is converted to the store's currency at each day's rate; \`totals.accountSpend\` is as Meta billed it. \`meta\` on each row is what Meta itself reported (its purchases, their value and its return on ad spend), for comparison only. \`setup\` says whether the daily import is connected, the variables still unset, when it last imported and why the latest import failed. \`unconverted\` is spend or revenue with no exchange rate for its day, left out of the totals. Amounts are in the smallest currency unit. Reads only.`,
      audience: "admin",
      input: inputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
      async handler(input) {
        if (!ads)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "Ad spend isn't available here",
            503,
          );
        return ads.report({ days: input.days });
      },
    }),
  ];
}
