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

Filled in after shipping.
