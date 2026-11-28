# PRD 32: Experiments on measured events, created on a full page

## Goal

The New experiment dialog asks for one of four hard-coded goals (click, visit, sign-up,
subscribe), makes the admin guess today's conversion rate, and squeezes the whole setup into a
modal. With PRD 31 every event is registered and measured, so experiments should build on it:

- goals are chosen from the event registry, one or several, combined with **any** or **all**;
- the baseline conversion and visitors a day are **measured** for the chosen page and goal, so
  the estimate of how long a test takes is real;
- **fixed split** and **multi-armed bandit** are explained where they are chosen;
- creating an experiment is a **full page** (`/admin/experiments/new`), not a modal.

## Locked decisions

- **A new goal type**, `events`: `{ type: "events", match: "any" | "all", events: [{ name,
  filter? }] }`, one to five steps. A step's filter is `{ op: "equals" | "starts_with", value }`
  on the event's goal property (`path` for page views, `href` for link clicks); other events take
  no filter. Only registry events marked as goals are accepted. The four old types stay valid so
  existing tests keep counting; the new page writes `events` goals only, and the detail page
  shows either kind.
- **Conversions for `events` goals are counted on the server, from ingested events.** When an
  event is stored (from the browser or the server), running experiments whose goal names it are
  checked: the visitor's (or linked user's) assignment converts when the step's filter matches
  and, for `all`, every other step already happened after the assignment. One conversion per
  visitor per test, as today. No localStorage for these goals.
- **The baseline is PRD 31's conversion query** over the last 28 days, for the chosen page and
  goal. The page shows "Measured: 3.1% of 1,240 visitors, about 44 a day" and fills the
  estimate. The admin can override both numbers. With fewer than 100 visitors measured it says
  so and falls back to 3% until the admin types a figure.
- **Tooltips** use a new `Tooltip` primitive in `packages/ui` (Radix), on an info icon beside
  "Traffic", each allocation option, "What changes" and "Goal".
- **The page's state lives in the form, not the URL**, except `?template=` and `?pageId=`, so a
  template card or a page's "Test this page" link can deep-link into it.

## Acceptance criteria

- WHEN an admin clicks New experiment the system SHALL open `/admin/experiments/new` as a page.
- WHEN the admin opens the goal picker the system SHALL list the registry's goal events grouped
  by category with their labels and descriptions.
- WHEN the admin adds a second event the system SHALL ask whether a visitor must do any of them
  or all of them.
- WHEN a page view or link click is chosen the system SHALL offer a path or address filter
  (equals or starts with).
- WHEN the admin chooses a page and a goal the system SHALL show the measured conversion rate and
  visitors a day for the last 28 days, and the estimated visitors and days the test needs.
- WHEN the admin hovers or focuses the info icon by Fixed split or Multi-armed bandit the system
  SHALL explain what each does and when to choose it.
- WHEN a visitor assigned to a running test with an `events` goal does the goal event (all steps,
  for `all`) the system SHALL count one conversion for that visitor's variant.
- WHEN the goal is a server event (sign-up, subscribed) the system SHALL credit the assignment
  linked to that user.
- WHEN an existing test has an old goal type the system SHALL keep counting it as before.

## Tasks

1. Contracts: `events` goal member, step and filter schemas; `goalCopy` for both kinds.
2. Server: `experiments.recordEvent` called from the analytics store after each insert; running
   goals cached briefly; `all` checked against `analytics_events` since assignment.
3. UI: `Tooltip` in `packages/ui`.
4. Web: `/admin/experiments/new` page (templates, name, hypothesis, page, what changes, goal
   builder, traffic, measured estimate); remove the dialog; list's button links to it.
5. Handbook `24-experiments.md` updated; integration test for `events` conversions (any and all,
   client and server events); e2e for the new page.

## Implementation Notes

_Filled in after shipping._
