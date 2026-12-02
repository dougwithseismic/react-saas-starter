# PRD 108: The workshop — any component isolated, at three widths, in all its states

## Goal

The user, 2026-12-02 (see PRD 107 for the full ask): "We have the baseline and then lots of
different components … so we can design all we want and visually tweak just like the pages."

Before anyone can tweak a component or compare variants of it, they need to see it alone: at a
phone, tablet and desktop width, in every state it can be in (default, hover, focus, disabled,
loading, empty, error), with its props and the site's tokens to hand. That is the workshop. Every
later PRD in the batch builds on it. Explore (109) adds variants next to the baseline, compare
(110) puts two renders side by side, and annotate (111) pins notes onto a render.

## Market gaps this aims at

- Developers isolate components today with a separate workshop tool such as Storybook. It runs as
  its own app with its own stories and config, and designers rarely open it.
- Hexby's Component View isolates a component at Desktop, Tablet and Mobile, with its source in a
  code dock, and reaches states by asking the agent to "Show all states". It documents no prop
  editing (teardown in `docs/MARKET.md`).
- Here, states are typed files next to the component, and they're part of the test suite. The
  workshop sits in the admin beside the page editor. Site blocks get it for free from the
  catalogue examples they already have.

## Locked decisions

### Workshop files

- A component opts in with a colocated `<name>.workshop.tsx` that exports
  `workshop(Component, { states, widths? })` from `@repo/ui/workshop`:
  - `states` is a record of named prop sets, typed against the component's props: `default`
    always, plus any of `hover`, `focus`, `disabled`, `loading`, `empty`, `error` and custom names;
  - forced pseudo-states (hover, focus) apply through a wrapper that sets data attributes the
    styles already honour, or `:hover` emulation where they don't;
  - a state can wrap the component in providers (a query client with fixed data, a router at a
    path) through a `frame` option.
- **Site blocks** need no file. Their workshop entries come from the block catalogue's examples,
  plus `empty` from the schema's defaults.
- **UI kit:** every component in `packages/ui/src/components` has a workshop file. A coverage test
  fails when one is missing, the way the feature catalogue's test fails for a feature without docs.
- **Feature components** opt in. The design map (PRD 107) shows the ones that haven't.

### Component view

- Opened from the map, from Components, or by URL: `/admin/design/c/<id>?state=…&width=…`. All
  view state is in the URL.
- The component renders in an isolated frame (an iframe on the app's own origin, so its real CSS
  applies) at **390**, **768** and **1280** px. It shows one width or all three side by side, plus
  a custom width with a drag handle.
- A **states grid** shows every state at the chosen width, and clicking one focuses it.
- A **theme** control switches light and dark where the app has both. Site blocks render with the
  site's styles (PRD 77B) and the chosen page background.

### Live props and tokens

- **Props panel:**
  - site blocks get the same fields the page editor shows, generated from the block's schema;
  - code components get a typed form for the state's props: text, numbers, booleans, enums from
    the props' literal unions, and JSON for anything else.
  - Edits are live in the frame and kept in the URL until reset. Nothing is saved: saving a set of
    props as a named alternative is a variant (PRD 109).
- **Tokens panel:** every CSS custom property in `packages/ui/src/tokens.css` and the site's
  styles, with live editing.
  - Site style tokens save through the existing site-styles flow and its permissions.
  - App tokens are code. **Copy as CSS** gives the changed lines, and **Ask your agent** creates a
    design task (PRD 109) with the diff. The browser never writes files.
- **Code dock** (local only): the component's source, read-only, from a dev-only route that's off
  in production.

### Visual checks

- `pnpm test:visual` renders every workshop state at each width in Playwright and compares
  screenshots against committed baselines. Updating them is `pnpm test:visual --update`.
- CI runs it for `packages/ui` and the site blocks. Feature components join when they add a
  workshop file.

## Acceptance criteria

- WHEN an admin opens the Button's component view THEN it SHALL render at 390, 768 and 1280 px in
  each of its states, with hover and focus shown forced.
- WHEN a UI kit component has no workshop file THEN `pnpm verify` SHALL fail and name it.
- WHEN an admin edits the Hero block's title in the props panel THEN the frame SHALL update live,
  the URL SHALL hold the edit, and no page SHALL change.
- WHEN an admin changes `--color-accent` in the tokens panel THEN every rendered component SHALL
  update at once. For a site style token, Save SHALL store it through site styles. For an app
  token, Save SHALL NOT exist; Copy as CSS and Ask your agent SHALL.
- WHEN the production build runs THEN the code dock's route SHALL not exist.
- WHEN a workshop state changes how a component looks and its baseline isn't updated THEN
  `pnpm test:visual` SHALL fail with a diff image.

## Parts

- **Part A:**
  - the workshop format and `@repo/ui/workshop`;
  - workshop files for the whole UI kit, with the coverage test;
  - site blocks from catalogue examples;
  - the component view with widths, the states grid and theme;
  - docs and the changelog.
- **Part B:** the props panel, the tokens panel and the code dock.
- **Part C:**
  - `pnpm test:visual` with baselines in CI;
  - workshop files for the most-used feature components (from the map's usage counts);
  - a public **Components** page on the marketing site that shows the starter's UI kit live, part
    of PRD 106's "the site shows itself off".

## Implementation Notes

(Filled in as each part ships.)
