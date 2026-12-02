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
        body: "Set the address in your environment:\n\n```sh\nexport SITE_URL=https://example.com\n```\n\nThen restart the server.",
      },
    },
  }),
};
