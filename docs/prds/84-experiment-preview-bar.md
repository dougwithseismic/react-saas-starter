# PRD 84: Step through a page's experiments on the live site

## Goal

The user's words (2026-11-30): "If there's an experiment on the page, then down at the bottom, we
should be able to toggle through active experiments and see their variants. It should maybe even
zoom to or highlight the changed parts as well."

Today an admin previews a variant only through a `?experiment=&variant=` link from the
experiment's page. An admin looking at the live page should see what's being tested on it and flip
between variants in place.

## Locked decisions

- For admins on the live site only (the same gate as the live editor: the client asks, the server
  decides). Visitors never see it, and previewing never assigns or counts anyone.
- A bar at the bottom of the page, shown only when the page has running (or draft, labelled)
  experiments: the experiment's name, its variants as a segmented switch (Control, B, C…), and
  arrows or a menu to move between experiments when there's more than one.
- Switching a variant swaps the page in place through the existing preview params (URL state, so
  it can be shared and survives a reload), then scrolls to the first block that differs from
  control and outlines every changed block for a moment; "Next change" steps through them.
- Keyboard: arrow keys move between variants while the bar has focus; Escape returns to what a
  visitor sees.

## Acceptance criteria

- WHEN an admin opens a published page with a running experiment THEN a bar SHALL list the
  experiment and its variants, and choosing a variant SHALL show that variant's content without a
  full reload.
- WHEN a variant differs from control THEN the changed blocks SHALL be outlined and the first one
  scrolled into view.
- WHEN a visitor (not an admin) opens the page THEN no bar SHALL render and no preview code SHALL
  load.

## Implementation Notes

(after shipping)
