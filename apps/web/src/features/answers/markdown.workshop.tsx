/*
 * An answer's body in the workshop (PRD 108, part C1): Markdown as the
 * public answer page and the editor's preview draw it.
 */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../design/feature-frames";
import { AnswerMarkdown } from "./markdown";

const body = `Refunds go back to the card you paid with, in **5 to 10 working days**.

## Asking for one

1. Open **Billing** in your account.
2. Pick the invoice, then **Ask for a refund**.
3. Say why in a line: it helps us fix what went wrong.

## What you get back

| Plan | Within 14 days | After 14 days |
| --- | --- | --- |
| Monthly | Everything | The unused days |
| Yearly | Everything | The unused months |

> A refund cancels the plan at the end of the day it's made.

See [changing your plan](/answers/changing-plan) to move to a cheaper one instead.`;

export default {
  AnswerMarkdown: workshop(AnswerMarkdown, {
    frame: onSiteInset,
    states: {
      default: { body },
      short: { body: "Yes. Every plan includes **unlimited** projects." },
      code: {
        body: `Register a typed hook in \`apps/server/src/app/index.ts\`:

\`\`\`ts title="apps/server/src/app/index.ts"
import { defineApp, type Hook } from "../modules/hooks/index.js";

export const welcomeEmail: Hook<"user.signed_up"> = async ({ user }, ctx) => {
  await ctx.notify({
    userId: user.id,
    category: "system",
    title: "Welcome aboard",
  });
};

export default defineApp({
  hooks: { "user.signed_up": [welcomeEmail] },
});
\`\`\`

Then test it locally with \`pnpm hooks:fire user.signed_up\`.`,
      },
    },
  }),
};
