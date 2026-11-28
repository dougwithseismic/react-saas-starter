# PRD 25: Experiment templates and a sample-size estimate

## Goal

Most teams never run their first test because setting one up is work: pick a page, open the
editor, find the headline, change it, set a goal. The tests worth running first are nearly always
the same three: the hero headline, the primary call to action and the pricing layout. Make each
one click plus a line of text, and tell the admin before they start how many visitors the test
needs, so nobody calls a winner on forty visits.

## Locked decisions

- **Templates are page tests.** Choosing a template creates a draft page experiment exactly as
  today, except Variant B's tree arrives already changed. The admin can still edit it in the
  variant editor before starting.
- **Three templates** (`experimentTemplates` in `packages/contracts/src/experiment-templates.ts`):
  - `headline`: the page's first hero title or `h1` gets the admin's new headline.
  - `cta`: the page's first primary call to action (a hero's `primary` or `cta`, or the first
    Button) gets a new label. The goal is fixed to clicks on that button's address.
  - `pricing`: the first `PricingPlans` block highlights its middle plan with a label ("Most
    popular" by default), using new `featured` and `featuredLabel` props.
- **Found on the server, from the published page.** The locators are pure functions over
  `PageContent` in contracts. A page without the target is refused with 422 and a sentence saying
  what's missing.
- **The estimate is arithmetic, in the browser.** Visitors per variant for a two-sided test at 95%
  confidence and 80% power, from the current conversion rate and the smallest relative lift worth
  finding (`sampleSizePerVariant` in contracts). With visitors a day, it also gives days.

## Acceptance criteria

- WHEN an admin picks the headline template, a page and a new headline the system SHALL create a
  draft page test whose Variant B shows that headline and is otherwise the published page.
- WHEN an admin picks the call-to-action template the system SHALL set Variant B's button label
  and the goal to clicks on that button's address.
- WHEN an admin picks the pricing template the system SHALL create a Variant B whose pricing block
  highlights its middle plan with the label given.
- WHEN the page has no headline, call to action or pricing block the system SHALL refuse with 422
  and say which.
- WHEN the admin enters a conversion rate and a lift the dialog SHALL show visitors per variant
  and in total, and days when visitors a day is given.

## Implementation Notes

To be filled in after shipping.
