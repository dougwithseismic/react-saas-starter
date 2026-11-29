# PRD 78: Reusable components with variants

## Goal

Framer components are designed once and used everywhere, with variants (Primary/Secondary,
Hover) and props (text, image, link) set per instance; editing the main updates every instance.
Our section presets are copied, so a change means editing every page.

## Locked decisions

- Turn any layer into a component (⌥⌘K); it moves to Assets → Components. Instances render the
  main's tree with per-instance overrides of exposed props; detach turns an instance back into
  layers.
- Variants: named alternatives of the main (each a set of overrides), plus Hover and Pressed
  states that animate between styles; an instance picks its variant.
- Stored in a `site_components` table (draft + published); publishing the site publishes
  component changes; instances on unpublished pages preview the draft.
- Agent tools can list components and place an instance in a proposal.

## Acceptance criteria

- WHEN the main component's text colour changes and the site is published THEN every page
  using an instance SHALL show the change.
- WHEN an instance overrides its title THEN that override SHALL survive edits to the main.

## Implementation Notes

(after shipping)
