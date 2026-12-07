# PRD 139: Find anything in the admin with ⌘K

## Goal

The user, 2026-12-07: "Get a search PRD for the admin so we can find really easily, with probably
just a Command-K, Command-Bar now, because we should be able to find all of the settings super
fucking easily, surely."

The admin has grown to dozens of sections and about a hundred settings (the docs coverage check
counts 98 screens, 25 settings and 75 server settings). Finding "where do I turn the
cookie banner on", "where's the Stripe webhook", or "where are redirects" means guessing a sidebar
group. The app's ⌘K menu (`apps/web/src/features/shell/command-menu.tsx`) only goes to a handful
of app pages and to "/admin". It knows nothing inside the admin.

## Locked decisions

- **One command bar.** ⌘K / Ctrl+K opens it anywhere in the admin, and in the app shell for
  people who can open the admin, and a search button in the admin header opens it too. It
  extends the existing `CommandMenu`, built on the `@repo/ui` Command primitives (cmdk), rather
  than adding a second palette. The page editor's own palette
  (`features/editor/command-palette.tsx`) stays as it is inside the editor.
- **Everything findable comes from code registries.** Admin screens, tabs and individual
  settings come from the registries the docs coverage check already reads (the design manifest's
  screens, the settings registry, the admin sidebar groups), not from a hand-kept list.
  - A new screen or setting is findable without touching the bar.
  - A test fails if an admin route or setting has no entry.
  - Each entry carries its label, its group path ("Site → Cookie banner"), synonyms people type
    ("GDPR", "consent", "stripe", "webhook", "SMTP", "domain", "favicon"), and the URL that lands
    on it.
- **Land on the exact setting.** Choosing a setting navigates to its page, and the tab where the
  page has one, through the URL (TanStack Router, so Back works). It then scrolls the field into
  view, focuses it and briefly highlights it. Settings get a stable anchor, for example
  `?find=<key>` or `#<key>`, read by a small hook shared by the settings pages.
- **Records too, from the server.** Pages, products, courses, posts, people, affiliates, orders,
  forms and experiments are found by name, title, email or address through one
  `GET /api/admin/search?q=` endpoint.
  - It lives in its own server module and fans out to each module's own query.
  - Each kind is limited to 5, with a "See all in …" link to that list filtered by the query.
  - Results are authorised on the server with each module's existing access rules. The
    read-only demo sees what it can see today, never more. A content editor (PRD 83 B) gets
    only pages and media.
- **Actions.** "New page", "New product", "Invite someone", "New experiment", "New post" and
  "Switch to dark mode" sit beside where they belong. They respect the same roles. Destructive
  actions are never in the bar.
- **Fast and keyboard-first.**
  - Screens, settings and actions are searched on the client, with instant results on the first
    key and fuzzy matching that tolerates typos.
  - Records are debounced (150 ms) and cancelled on the next key.
  - Recent places (the last 8 chosen) show first when the box is empty, kept in Zustand as a
    non-sensitive UI preference.
  - Arrow keys, Enter, ⌘Enter (open in a new tab) and Escape all work, and every row shows its
    group path.
- **Phone.** In the admin on a phone, the header's search button opens the bar full screen.

## Acceptance criteria

- WHEN an admin presses ⌘K (or Ctrl+K) on any admin page, the system SHALL open the command bar
  with the cursor in the box and recent places listed.
- WHEN they type "cookie", the system SHALL show Site → Cookie banner first. Choosing it SHALL
  open that page with the cookie banner setting scrolled into view, focused and highlighted, and
  the address SHALL carry where they landed.
- WHEN they type a synonym ("gdpr", "stripe", "webhook", "favicon", "smtp", "domain",
  "redirect", "password", "analytics", "tax"), the system SHALL list the matching settings and
  screens, each with its group path.
- WHEN they type a typo ("cokie", "redirct"), the system SHALL still find it.
- WHEN they type a person's email, a page's title or address, a product's name, an order
  number or an affiliate's name, the system SHALL list the matching records, grouped by kind,
  within the server's access rules, each linking to its own admin page.
- WHEN the signed-in person can't see a section (the read-only demo's hidden parts, or a content
  editor's limited admin), the system SHALL leave that section's screens, settings, records and
  actions out of the bar, decided on the server for records.
- WHEN a developer adds an admin route or a registered setting without a search entry, the
  system's tests SHALL fail and name it.
- WHEN they choose an action such as "New page", the system SHALL run it as the sidebar or page
  button does.
- WHEN they press ⌘Enter on a row, the system SHALL open it in a new tab.
- WHEN on a phone (390px), the bar SHALL open full screen from the admin header's search button,
  and SHALL fit without sideways scrolling.
- The admin handbook SHALL document the bar, how to register a new screen or setting and its
  synonyms, and the search endpoint. The public docs SHALL mention ⌘K. The changelog SHALL get an
  entry.

## Parts

One part, M. No migration expected. If the records search needs indexes, it reuses the trigram
indexes that exist, or reserves the next migration number at merge.

## Status

- [x] Built (2026-12-07): builder agent, branch `autopilot/139-admin-search`, ports
  4386/4387, test databases `starter_as_*`. In review.
- [x] Review fixes (2026-12-07): ⌘K in rich text opens the link box again; the registry test
  walks each settings schema's fields and reads admin routes from the built route tree;
  landing waits the whole 5 s for the exact field and stops when the person types or clicks;
  the same setting lands again with other parameters in the address; an older records answer
  is dimmed and can't be chosen; the full-screen editors have the bar; See all carries the
  search for courses, affiliates and community posts; only plain ⌘K opens the bar; a
  read-only account gets no Invite someone in the app's bar; the admin's empty box lists its
  screens.
- [x] With #279 (the content editor): `sectionsFor` gives a content editor Pages and Media only
  and no actions (`startsThings`), and `GET /api/admin/search` is on the content-editor
  allow-list and finds them pages only (`contentEditorSearchKinds`).

## Implementation notes

- **One bar.** `features/shell/command-menu.tsx` is rewritten around `shouldFilter={false}` and
  its own ranking, and mounted in `AdminShell` as well as the app shell, with a **Search** button
  in the admin header. ⌘K listens on the window in the bubble phase and leaves a key already
  taken (`defaultPrevented`), so ProseMirror's link box keeps it. A capture-phase listener that
  called `preventDefault()` first made ProseMirror ignore the key, which is why ⌘K in every rich
  text field opened the bar. It also waits a tick and stands down if a later listener takes the
  key, as the design canvases' find listens on the window too. On a phone the dialog fills the
  screen (`className` on `CommandDialog`) with a **Cancel** button. The full-screen editors
  mount it with `<AdminGate search>`; the page editor keeps ⌘K for quick actions and offers
  **Search the admin** there.
- **Registries.** The design manifest and the sidebar don't carry labels, trails and synonyms
  per setting, so `features/admin-search/registry.ts` holds them, checked by tests against the
  router's built route tree (every `/admin` route), the contracts' settings schemas field by
  field (each field mapped to its setting keys, reported only, or the schema set elsewhere) and
  the `find` keys in the code, both ways. 200 places at the time of writing: screens, tabs,
  settings, emails and actions.
- **Landing** uses `?find=<key>` and `data-find`, added as a `find` prop on `Field` and
  `SettingsCard` and a `data-find` attribute elsewhere: one-line edits across the settings
  pages. Keys fall back to the nearest one they fall under, only once the exact one hasn't come
  in 5 s; a key or a click stops the landing.
- **See all.** Courses and the Affiliates tab gained a search kept in the address (`q`, filtered
  in the browser as their lists load whole). Community posts have no admin list, so their See
  all is the community's own search, sent by the server, and a hit opens the post on the site:
  there's no admin view of one post.
- **Records** are a new module, `modules/admin-search`, behind `requireAdmin`. People, products,
  orders and community posts reuse their module's query and privacy. Pages, newsletter posts,
  courses, forms, experiments and affiliates use a light `ILIKE`, because their list functions
  are heavy or (affiliates) approve what's due as they read. No migration: there are no trigram
  indexes to reuse, and the lists already search with `ILIKE`.
- **Roles.** The bar's places follow the admin sidebar: every section for an admin or the
  viewer, `contentEditorSections` (Pages and Media) for a content editor (`entersAdmin`).
  Actions are for admins only (`startsThings`): the viewer changes nothing, and a content editor
  changes the words and pictures of pages that exist. Records are decided on the server, and a
  content editor's search covers pages only. Media has no record kind; its screen is a place.
- **Actions.** New page, New product and New post open their list with `?find=new.<thing>`,
  which presses the page's own button; New experiment, New form and New overlay have their own
  screens. Invite someone opens the organisation's invite. The themes and Sign out stay.
- **Speed.** The places and the records code are separate chunks: the places load in the
  background for anyone who opens the admin, the records when they first type. Matching the
  whole index takes a few milliseconds a key.

## Open

- Searching inside page content (the words on pages) is left to the site search (PRD 80).
- Searching the audit log and analytics events is left out.
