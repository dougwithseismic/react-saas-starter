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

Shipped 2026-11-28 (68ab994), live on web and server at 14:38Z. Production checks: the API's
OpenAPI document lists the `template` ids and the 422 on create, `/api/changelog` leads with
the PRD 25 entry, and `/pricing` still renders unhighlighted. Creating a templated test in
production needs an admin sign-in, so it was checked locally end to end instead (dialog, 201,
Variant B's highlighted plan in the admin preview).

- Contracts: `packages/contracts/src/experiment-templates.ts` holds `experimentTemplateIdSchema`,
  `experimentTemplateInputSchema`, `experimentTemplates` (label, description, text label,
  placeholder, what's missing), the finders (`findHeadline`, `findPrimaryCta`, `findPricing`),
  `applyExperimentTemplate` and `sampleSizePerVariant`. Finders walk visible nodes in reading
  order from ROOT; a hidden node hides its subtree. `experimentCreateSchema` gained an optional
  `template`.
- Server: `create` applies the template to the published page for Variant B, forces a page test,
  sets a click goal on the button's address for `cta`, and answers 422 ("This page has no pricing
  plans section to test…") when there's no target. The route documents the 422.
- PricingPlans: `featured` (1-based, 0 for none) and `featuredLabel` props with fields. The
  highlighted card is outlined, its button stays lime and a lime badge carries the label. The
  template's pricing page sets `featuredLabel: "Most popular"` and highlights nothing, so
  production looks the same until a test or an editor turns it on.
- Dialog: "Start from" (a blank test or a template), the template's text field with its
  description, a prefilled name, the page preselected (pricing for the pricing template, home
  otherwise), "What changes" hidden for templates, the goal replaced by a sentence for `cta`,
  and "How long it takes" (rate, lift, optional visitors a day). The dialog scrolls when it's
  taller than the screen.
- Tests: `tests/unit/experiment-templates.test.ts` (finders and transforms on the real template
  pages, a Button/h1 fallback with a hidden node, the schema, sample sizes against the textbook
  figures: 3% with a 20% lift is 13,914 per variant), the integration test (headline and cta
  templates create, cta's goal is forced, pricing on a page without plans is a 422), and the
  estimate copy in `apps/web/tests/ui.test.tsx`.
- Note for checks: headless Chrome counts as a bot, and bots always get the control, even with an
  admin preview link. Use a normal browser user agent when checking variants with Playwright.
