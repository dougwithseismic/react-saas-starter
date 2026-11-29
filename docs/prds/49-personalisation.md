# PRD 49: Show a variant to a segment without testing

## Goal

Once results by device and source (PRD 44) show a variant wins for phones or for search visitors,
an admin can keep showing it to that segment, instead of only shipping it to everyone or not at
all. Parked as "Personalisation rules".

## Locked decisions

- Thin until reached. A rule is a page, a segment (device, source, country or UTM campaign) and a
  variant's content. From a finished test's By audience panel: "Show this to <segment>".
- Rules render on the server like variants do, so crawlers and cold loads get the same page.
- Bots always get the base page. Rules are listed on the page in the editor and can be removed.
- Migration 0026.

## Acceptance criteria

- WHEN a visitor matches a rule THEN the page SHALL render that rule's content on first load.
- WHEN no rule matches THEN the page SHALL render as published.
- WHEN an admin removes a rule THEN visitors SHALL get the published page on their next load.

## Implementation Notes

Live 2026-11-29 (ac5440d, PR #30, migration 0026). Production check: `/api/admin/page-rules`
returns 200 with no rules for the demo viewer and 401 signed out; `POST /api/site/personalise`
for pricing answers `{ruleId: null, content: null}`; `/pricing` reports `personalised: false`.

- Audiences offered are device (desktop, phone, tablet) and source (search, social, direct,
  other). Country and UTM campaign are not offered: neither is recorded per visitor yet. Add
  them to `pageRuleAudiences` once first touches store them.
- `page_rules` holds one row per page and audience (unique on page, segment, value), copied
  from a completed page test's variant. Making a rule for an audience that already has one
  replaces it. Removing the variant's test leaves the rule (experiment set null).
- Admin: a completed page test's By audience panel offers "Show <variant> to <audience>" on
  each eligible group; the Pages inspector lists "Shown to audiences" with remove buttons.
  Both writes are audited (`page_rule.created`, `page_rule.removed`).
- Visitors: `/api/pages` says `personalised` when a page has a rule; the browser then asks
  `POST /api/site/personalise` (no-store, rate limited) for its content. On a cold load the
  server holds the page body until that answer, as it does for running tests, so first paint
  is already the audience's version. Bots and signed-in admins get the published page.
- A running page test on the same page wins over a rule, so a rule never skews a new test.
- Source comes from the visitor's first touch, or the referrer the browser sends when there
  isn't one yet.

