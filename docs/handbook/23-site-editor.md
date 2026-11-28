---
title: Site editor and pages
summary: How the marketing site's pages are stored, built from blocks in a Craft.js editor, edited in place, and published without a deploy.
area: Product
order: 23
---

## What it does

The starter ships a full marketing site: home, about, features and six feature pages, pricing,
guides, a blog, contact, terms, privacy and a not-found page. Every word, link and image on it
can be changed in the browser by an admin and published without a deploy.

Admins can:

- install the site template in one click (Admin → Pages → Install site template);
- create a new page, build it from blocks and publish it at its own address;
- edit a page in the full-window editor, or in place on the live page;
- keep working on a draft while visitors see the last published version.

## How it works

**Storage.** One `pages` table (`packages/db/src/schema/pages.ts`, migration
`0005_pages.sql`). Each row has a unique `slug`, a `title`, a `description`, and two copies of
the page:

| Column | What it holds |
| --- | --- |
| `content` | The draft: Craft.js's serialized node tree. Every save writes here. |
| `published` | `{ title, description, content }` copied from the draft on publish. Visitors only ever get this. `null` means unpublished. |
| `publishedAt`, `updatedAt` | `updatedAt` moves on draft edits only. `hasUnpublishedChanges` is true when `updatedAt` is later than `publishedAt`, or nothing is published. |

**Drafts and publishing** (`apps/server/src/modules/pages/service.ts`). `update` writes the
draft. `publish` copies the draft into `published`. `unpublish` sets `published` to `null`.
Later draft edits stay hidden until the next publish. The admin list shows Draft, Published, and
Edited (published with unpublished changes).

**Addresses.** A page lives at `/<slug>`. The page with slug `home` is `/`. Slugs are lowercase
words joined by single hyphens, up to four parts split by `/` (`pageSlugSchema` in
`packages/contracts/src/pages.ts`). First segments the app routes itself (`reservedPaths` in
`packages/contracts/src/site.ts`: `account`, `admin`, `api`, `p`, `sign-in` and others) are
refused. A taken slug is 409. Old `/p/<slug>` links redirect to `/<slug>` (`legacyPage` in
`apps/web/src/app/router.tsx`).

**Shared header and footer.** The pages `site-header` and `site-footer` (`siteParts`) are
drawn around every public page. They are edited like other pages but have no address of their
own. The page's root `Page` block has a `nav` prop: `light` (header on white) or `transparent`
(header over the hero).

**Validation.** Every save is checked by `pageContentSchema`:

- only names in `pageComponentNames` (basic, site and experiment blocks) are accepted;
- `ROOT` must be a `Page`, and every listed child must exist;
- at most `pageLimits.nodes` (500) nodes, strings up to 10,000 characters, titles up to 200;
- every `href` and `src` at any depth of a block's props must pass `isSafeUrl`: `http(s)://`,
  `mailto:`, a site path starting with a single `/`, or `#`.

A failed check is 400. The basic `Button` and `Image` blocks check `isSafeUrl` again when they
render.

**Blocks.** Three groups, all resolved by name:

| Group | Names | Defined in |
| --- | --- | --- |
| Basic (9) | `Page`, `Section`, `Stack`, `Heading`, `Text`, `Button`, `Image`, `Spacer`, `Divider` | `apps/web/src/features/editor/blocks.tsx`, settings in `settings.tsx` |
| Site sections (35) | `SiteNav`, `SiteFooter`, 18 home sections (`HomeHero` … `LetsTalk`), 15 inner-page sections (`PageHero` … `RelatedCards`) | `apps/web/src/features/site/blocks/` |
| Experiments (2) | `SplitTest`, `SplitArm` | `apps/web/src/features/experiments/split-test.tsx` |

`resolver` in `features/editor/blocks.tsx` joins them. The editor, the live editor and the
public renderer all use it. `Section` and `Stack` are the only nestable containers today.
Nestable layout blocks are being added in PRD 23.

**Site section blocks.** Each is a component wrapped by `defineBlock(View, { label, fields })`
from `features/site/kit/ui.tsx`. Content lives in nested props. Inline-edit components read and
write one prop by path, like `"cards.2.title"`:

- `EText`: text, double-click to edit;
- `ELink`: a `{ label, href }` button or link;
- `EImage`: a `{ src, alt }` image.

All three are in `kit/editable.tsx`. `fields` drives the generated Style panel (`SchemaSettings`
in `kit/fields.tsx`). Field types are `text`, `link`, `href`, `image`, `choice`, `number`,
`toggle`, `icon` and `list` (add, reorder and remove items, with `make()` and `max`). When a
section is inserted, `templateProps(name)` in `features/site/registry.ts` gives it the props of
its first use in the site template.

**The full editor** (`features/editor/editor.tsx`, route `/admin/pages/$pageId/edit`):

- left panel: Pages, Layers and Insert (groups Sections, Layout, Basic, Testing);
- canvas: Desktop 1440, Tablet 810 and Phone 390 widths, zoom (fit, 50, 75, 100);
- right panel: the selected block's settings, or the page's title, address and description when
  nothing is selected;
- inserting: drag onto the canvas, or click to add into the selected container (sections go
  after the selected section);
- keys: ⌘Z / ⇧⌘Z undo and redo, ⌫ deletes, Escape selects the parent, ⌘S saves now;
- Publish saves, then calls `POST /api/admin/pages/{id}/publish`.

Selection outlines are drawn in screen space by `RenderNode` in `features/editor/overlay.tsx`.

**Autosave** (`features/editor/autosave.tsx`). `useAutosave` waits 800ms after a change, sends
one `PATCH /api/admin/pages/{id}` at a time with `{ content }`, and warns before leaving with
unsaved changes. The first fully loaded tree is the baseline, so opening a page doesn't save it.
`persist` lets the variant editor save to an experiment variant instead.

**Public rendering** (`features/site/page.tsx`). The `/` and `$` routes call `loadSite`
(`features/site/queries.ts`). It fetches `GET /api/pages?path=<pathname>`, which returns
`{ page, header, footer, experiments }` from published copies only, with
`Cache-Control: public, max-age=60`. A 404 falls back to the `not-found` page, rendered with
`<meta name="robots" content="noindex">`. With no pages at all it says to install the template.
Header, page and footer render as three read-only Craft `Editor`s. Title and description are set
in the browser.

**On-page editing** (`features/site/live-editor.tsx`, a lazy chunk loaded only when the
session's role is `admin`). It asks `GET /api/admin/pages`. Only if the server answers does a
toolbar appear with "Edit page" and a link to the full editor. Editing turns header, page and
footer into three Craft editors over their drafts, each autosaving. A floating card styles the
selected block, and Publish publishes every part with unpublished changes.

**Theme.** The site's design tokens are CSS variables on `.site` in `features/site/kit/site.css`
(`--ink`, `--deep`, `--lime`, `--paper`, `--font-body`, `--font-display`, easing curves). Fonts
are DM Sans and Rethink Sans from Fontsource, imported in `registry.ts`. Breakpoints are
container queries on the page (`@container/page`, 1280 and 810), so the editor's widths show the
real layouts. The admin and editor chrome use separate tokens in `packages/ui/src/tokens.css`.

**Template.** `packages/contracts/src/site-template/` holds the 24 template pages as data:
`global.ts` (header and footer props, `brand`), `home.ts`, `inner.ts` and `pages/*.ts`.
`buildContent` turns a list of `BlockSpec`s into a node tree. `sitemap.ts` lists every address
so links point at real pages. Two ways to load it:

- `POST /api/admin/pages/template` (the Install site template button) creates published pages
  for missing slugs only and never overwrites;
- `pnpm --filter @repo/server site:reset` (`apps/server/scripts/site-reset.ts`) deletes and
  reinstalls every template slug in the `DATABASE_URL` database. Edits to template pages are
  lost; other pages are kept. For development only.

## Where it lives

- `packages/contracts/src/pages.ts`: block names, `pageLimits`, `isSafeUrl`, `pageContentSchema`, `starterPageContent`, slug and page DTOs.
- `packages/contracts/src/site.ts`: `siteBlockNames`, `homeSlug`, `notFoundSlug`, `siteParts`, `reservedPaths`, `pagePath`, `slugFromPath`.
- `packages/contracts/src/site-template/`: the template pages, `buildContent`, `sitemap`.
- `packages/db/src/schema/pages.ts`: the `pages` table.
- `apps/server/src/modules/pages/routes.ts`: `GET /api/pages` (public) and `/api/admin/pages/*` (admin).
- `apps/server/src/modules/pages/service.ts`: list, create, update, publish, unpublish, remove, `site`, `installTemplate`.
- `apps/server/scripts/site-reset.ts`: the reset script.
- `apps/web/src/features/editor/`: `editor.tsx` (full editor, `EditorShell`), `blocks.tsx` (basic blocks, `resolver`, `insertables`), `settings.tsx`, `autosave.tsx`, `overlay.tsx`, `icons.tsx`.
- `apps/web/src/features/site/registry.ts`: `siteResolver`, `templateProps`, fonts and CSS.
- `apps/web/src/features/site/blocks/global.tsx`, `blocks/home/*`, `blocks/pages/*`: the section blocks; `home/index.ts` and `pages/index.ts` register them.
- `apps/web/src/features/site/kit/`: `editable.tsx`, `fields.tsx`, `ui.tsx`, `motion.tsx`, `glyph.tsx`, `social.tsx`, `site.css`.
- `apps/web/src/features/site/page.tsx`, `queries.ts`, `live-editor.tsx`: rendering and on-page editing.
- `apps/web/src/features/admin/pages.tsx`: Admin → Pages list, new page dialog, inspector, template install.
- `apps/web/public/site/`: the template's images (`.webp`), listed in `siteImages` in `kit/fields.tsx`.

## Change it

### Add a new block type

1. Add the name to `siteBlockNames` in `packages/contracts/src/site.ts`. Without it the server
   refuses any save that uses the block.
2. Write the component in `apps/web/src/features/site/blocks/pages/<file>.tsx` (or `home/`).
   Use `Section` from `blocks/pages/shared.tsx` (or `Block` from `kit/ui.tsx`) as the root so
   it can be selected and dragged. Use `EText`, `ELink` and `EImage` with prop paths for
   editable content. Use container queries (`@max-[810px]/page:`) for responsive rules.
3. Export it as `defineBlock(View, { label, fields })`, listing every editable prop in `fields`.
4. Register it in `pageBlocks` in `blocks/pages/index.ts` (or `homeBlocks` in
   `blocks/home/index.ts`). It then appears in the resolver and under Sections in Insert.
5. Give it default content by using it in a template page in
   `packages/contracts/src/site-template/`. `templateProps` copies the first use. Otherwise it
   inserts with empty props.
6. Run `pnpm --filter @repo/server exec tsx --test tests/unit/pages.test.ts`. It checks that
   every template page is valid and uses only site blocks.

### Add a page

1. In the browser: Admin → Pages → New page. Enter a title and address. It starts as a draft
   with `starterPageContent`: a `Section` with a heading, a paragraph and a "Get started" button.
2. Build it in the editor that opens, then Publish. It is live at `/<slug>`.
3. Add it to the header or footer by editing `site-header` or `site-footer`.
4. To ship it with the template instead: add a `TemplatePage` in
   `packages/contracts/src/site-template/pages/`, list it in `inner.ts`, add its address to
   `sitemap.ts`, then click Install site template (missing pages only) or run
   `pnpm --filter @repo/server site:reset` locally.

### Change the theme

1. Colours, fonts and easing: edit the variables on `.site` in
   `apps/web/src/features/site/kit/site.css`.
2. Fonts: add the Fontsource package with `pnpm --filter @repo/web add <pkg>@latest`, import it
   in `features/site/registry.ts`, and set `--font-body` or `--font-display`.
3. A page's fill and text colour: select nothing, then use the Page settings (`PageSettingsPanel`
   in `features/editor/settings.tsx`).
4. Brand name, navigation and footer links: `packages/contracts/src/site-template/global.ts`
   for new installs, or edit `site-header` and `site-footer` in the editor for an existing site.
5. Images: add files to `apps/web/public/site/` and their names to `siteImages` in
   `kit/fields.tsx`.

### Edit a page inline

1. Sign in as an admin and open the page on the site, for example `/pricing`.
2. Click "Edit page" in the toolbar at the bottom.
3. Double-click text to edit it. Select a block to change its links, images and other props in
   the floating card. Drafts save themselves.
4. Click Publish. Every part (header, page, footer) with changes is published.
5. For layout changes (inserting blocks, layers, widths), use the full editor from the toolbar's
   "Open in the full editor" button.

## Rules

- Visitors only ever get `published`. Never serve `content` from a public route.
- Every admin page route goes through `requireAdmin`. On-page editing appears only after the
  server answers an admin request; the client role alone is not enough.
- A block name must be in `pageComponentNames` and in `resolver`. Removing a name breaks every
  saved page that uses it.
- Text is plain text, never HTML. Links and images must pass `isSafeUrl`.
- Don't take a first path segment the app routes. Add new app routes to `reservedPaths`.
- Installing the template never overwrites. `site:reset` does; never run it against production.
- Keep site tokens in `site.css` and admin tokens in `packages/ui/src/tokens.css`. Blocks hold
  content and layout, not data fetching or auth.

## Check it

```sh
pnpm verify
pnpm --filter @repo/server exec tsx --test tests/unit/pages.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/admin.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/admin.spec.ts
pnpm --filter @repo/server site:reset
```

- `apps/server/tests/unit/pages.test.ts`: safe links, the content schema, slugs, reserved
  paths, deep prop checks, and every template page.
- `apps/server/tests/integration/admin.test.ts` (needs `TEST_DATABASE_URL`): slug clashes,
  publish, draft hidden until republish, unsafe links and unknown blocks refused, template
  install (admin only, idempotent), shared parts hidden at their own address.
- `apps/web/tests/e2e/admin.spec.ts`: inline editing with autosave, layers and the style panel,
  publishing, public pages, not-found with `noindex`, the `/p/` redirect, on-page editing, and no
  tools when the server refuses. Stub `/api/admin/pages` and `/api/admin/pages/{id}` for the
  editors and on-page editing. Stub public pages with
  `page.route((url) => url.pathname === "/api/pages", ...)`.
- By hand: install the template, edit a heading on `/`, publish, and reload signed out.
