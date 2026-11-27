# PRD 20: starter, the admin panel and the page editor

## Goal

An app made from the starter has one admin panel for everything an operator looks after: users,
organisations, subscriptions, affiliates and the site's pages. Pages are built in a visual
editor with inline text editing and published without a deploy. The panel and the editor look
and behave like Framer's editor, so they feel familiar to anyone who has used it.

## Locked decisions

- One admin panel at `/admin`, gated by the user `role` from PRD 19. The web app only hides what
  a non-admin can't use; every admin route checks the role on the server (401 signed out, 403
  without the role).
- The design system copies Framer's editor ("fresco" theme), measured from a live project:
  12px Inter at weight 450, 30px controls with 8px corners, 51px top bar, 260px side panels,
  48px panel sections, 30px rows, 40px property rows, 15px settings cards, the floating 18px
  toolbar, the CMS table and the menus. Values are tokens in `packages/ui/src/tokens.css`; the
  shadcn variables map onto them, so primitives only read semantic names. Light and dark
  themes. No Framer assets: icons are Lucide, the font is Inter from Fontsource.
- The UI primitives are shadcn-style components (Radix, `cva`, `data-slot`), hand-written into
  `packages/ui`, plus Framer's chrome as layout primitives. They carry no behaviour.
- The editor is Craft.js. Pages are stored as Craft's serialized node tree in Postgres, a draft
  and a published copy. Visitors only ever get the published copy.
- Blocks are a fixed set: Page, Section, Stack, Heading, Text, Button, Image, Spacer, Divider.
  Text is plain text, never HTML. Links and image addresses must be `http(s)`, `mailto:`, a
  site path or an anchor. The server validates every save (known blocks only, a single Page
  root, children that exist, at most 500 nodes, string lengths) and the renderer checks links
  again.
- Roles: admins change other people's roles, never their own, so the last admin can't lock
  everyone out.

## Acceptance criteria

1. WHEN someone without the admin role opens any admin route THE server SHALL refuse it, and
   THE web app SHALL say the panel is for admins.
2. WHEN an admin searches users, organisations or subscriptions THE list SHALL filter on the
   server, page through results and keep the search and selection in the URL.
3. WHEN an admin double-clicks text on the canvas THE text SHALL become editable in place, and
   THE draft SHALL save itself shortly after the change.
4. WHEN an admin publishes THE public address `/p/<slug>` SHALL show that version, and later
   draft edits SHALL stay hidden until the next publish.
5. WHEN a save contains an unknown block, an unsafe link or more than 500 nodes THE server SHALL
   refuse it with 400.

## Implementation Notes

Built on the `claude/shad-cm-admin-craft-editor-293df1` branch, which is stacked on PRD 19's
unmerged commits (it needs the user `role` column).

### Server

- `apps/server/src/modules/admin`: overview counts, users (search, detail with memberships and
  sessions, role change), organisations (members, the plan from the entitling subscription,
  else the latest one), subscriptions. Lists take `q`, `page` and `pageSize` (1-100); search
  escapes LIKE wildcards. Subqueries are raw qualified SQL, because Drizzle renders columns
  unqualified in single-table selects and a correlated `"id" = "id"` silently compares the
  inner table with itself.
- `apps/server/src/modules/pages`: create (with starter content), update, publish, unpublish,
  delete, and the public `GET /api/pages/{slug}` (cached 60s). A taken address is a 409.
  Publishing copies the draft into `published`; `hasUnpublishedChanges` compares the two.
- Migration `0005_pages` adds the `pages` table only.
- `middleware/admin.ts` is the one role check for both modules.

### Web

- The admin panel (`features/admin`) has Framer's chrome: a mode menu with ⌥1-6 shortcuts and
  the theme, a left panel of sections with counts, CMS-style tables with keyboard-selectable
  rows, and an inspector on the right (an overlay below 1100px). Affiliates moved inside it.
- The editor (`features/editor`) fills the window: Pages / Layers / Insert on the left, the
  canvas with a frame title pill and Desktop 1200 / Tablet 810 / Phone 390 widths, zoom (fit,
  50, 75, 100), the floating toolbar, and the style panel on the right built from each block's
  settings. Selection outlines and labels are drawn in screen space, so they stay 1px at any
  zoom. Insert by dragging onto the canvas or by clicking (into the selected container, or
  after the selected block). Undo and redo (⌘Z, ⇧⌘Z), delete (⌫), Escape to select the parent
  or leave preview, ⌘S to save now. Autosave waits 800ms, sends one request at a time, and
  warns before leaving with unsaved changes. Page title, address and description edit in the
  right panel when nothing is selected.
- Published pages render at `/p/<slug>` from the same blocks, read-only, outside the app shell.
  Craft.js is in its own lazy chunk (103 kB, 31 kB gzipped), loaded only by the editor and
  public pages.
- The app's old `.grid` class set two columns on every element with Tailwind's `grid`
  utility, which broke the new layouts. It is now `.card-grid`, and the app's own classes sit
  in a cascade layer so utilities win.

### Tests

- `apps/server/tests/integration/admin.test.ts`: authorization on every admin route, overview,
  search and paging limits, role changes (including your own, refused), organisation plan and
  members, and the page lifecycle (address clashes, publish, draft hidden until republish,
  unsafe links and unknown blocks refused, unpublish, delete). Accounts are created through
  Better Auth directly, because the HTTP sign-up rate limit is shared with the suites running
  in parallel.
- `apps/server/tests/unit/pages.test.ts`: safe links, the content schema, addresses.
- `apps/web/tests/e2e/admin.spec.ts` (stubbed API, desktop and phone): the refusal, user search
  and role change, inline editing with autosave, layers and the style panel, publishing, and
  the public page (including a 404).
- Checked by hand against a local API and database: inline edits saved to Postgres, a block
  inserted from the Insert panel, published, and visible at `/p/pricing`.

### Open

- No resize handles on the canvas and no drag-to-reorder in the layer tree (drag on the canvas
  works).
- Images are addresses only; there is no upload.
- The public page renders in the browser, so its title and description are set client-side.
  Search engines that don't run JavaScript see the app shell.
- On phones the editor keeps the canvas, inline editing and publishing; the side panels need a
  wider screen, as in Framer.
- No version history beyond the draft and the published copy.
