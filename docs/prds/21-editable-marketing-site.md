# PRD 21: starter, an editable marketing site

## Goal

The starter ships a complete marketing site (home, about, features, pricing, guides, blog,
contact, legal and a not-found page), and every word, link and image on it can be changed in the
page editor from PRD 20 without a deploy. The layout, type scale, spacing, motion and page
transitions are measured from the Framer template "Pactum" so the site looks finished from the
first run.

## Locked decisions

- **Pages live at their own address.** The public site renders published Craft pages from the
  database: `/` is the page with slug `home`, `/features/billing` is `features/billing`. Slugs
  can have up to four parts. Addresses the app routes itself (`admin`, `api`, `sign-in`,
  `sign-up`, `p`, and the rest of `reservedPaths` in `packages/contracts/src/site.ts`) can't
  be taken. The old `/p/<slug>` addresses redirect.
- **One header and one footer.** They are pages with the slugs `site-header` and `site-footer`,
  edited like any other page and drawn around every public page. They aren't reachable at their
  own address. A page chooses whether the header sits on white or over its hero.
- **A missing address shows the `not-found` page** with `noindex`. Before the template is
  installed, the site says how to install it.
- **Site blocks are whole sections** (hero, feature tabs, pricing plans, FAQ and so on). Text,
  links and images inside them are edited in place on the canvas; every other prop is edited in
  a Style panel generated from the block's field list. Lists (cards, plans, questions) can be
  added to, reordered and trimmed there.
- **The server validates site blocks like the basic ones:** known block names only, and every
  link and image at any depth of a block's props passes the same safe-URL check, with the same
  length limits.
- **Admins edit on the live page.** For a session whose role is admin, the site asks the
  role-checked admin API for the page list; only if the server answers does an "Edit page"
  button appear. Editing turns the header, the page and the footer into Craft editors over their
  drafts, laid out exactly as visitors see them, with a floating style card for the selected
  block. Drafts save themselves and Publish publishes every part with changes. The editing code
  is a separate chunk that visitors never download.
- **Installing the template** is one admin action (Admin → Pages → Install site template), which
  creates only the pages that don't exist yet and never overwrites an edited page.
- **Visual rules come from the reference; its content doesn't.** No Pactum copy, photos, logos
  or fonts. Copy describes this starter honestly. Slots where the template shows invented proof
  (testimonials, ratings, logo walls, team names, case results) carry honest material of the
  same shape: questions buyers ask with real answers, the integrations the starter actually
  ships with, sample data labelled as such. Art is original and stylised, in the site's teal
  palette.
- **Responsive rules are container queries on the page,** so the editor's Desktop, Tablet and
  Phone frames show the real breakpoints (1280 and 810, as in the reference).
- **Motion:** first-fold entrances run on CSS from first paint; scroll reveals only hide content
  once the script that reveals them is running, and never in the editor; everything respects
  reduced motion. Internal links navigate in place with a view transition.

## Acceptance criteria

1. WHEN an admin installs the site template THE site SHALL serve every template page at its own
   address, between the shared header and footer, and a second install SHALL create nothing.
2. WHEN an admin edits text, a link or an image in a site block and publishes THE public page
   SHALL show the change, and the shared header or footer SHALL change on every page at once.
3. WHEN a visitor opens an address with no page THE site SHALL show the not-found page with
   `noindex`.
4. WHEN a save puts an unsafe link or image anywhere in a site block's props, or uses an unknown
   block, THE server SHALL refuse it with 400.
5. WHEN the editor shows a page at Tablet or Phone width THE blocks SHALL lay out as they do for
   visitors at that width.
6. WHEN an admin opens a public page THE site SHALL offer "Edit page" only after the server
   confirms the role, and edits made on the page SHALL save as drafts and publish from there.
   A member, a visitor, or a session the server refuses SHALL get no editing tools.
7. WHEN a visitor prefers reduced motion THE site SHALL show every section without entrance,
   reveal, ticker or count-up motion.

## Implementation Notes

Built on `claude/shad-cm-admin-craft-editor-293df1`, on top of PRD 20.

### Contracts and server
- `site.ts` lists the site block names, the shared parts and the reserved first segments.
  `pageSlugSchema` takes up to four lowercase parts; `pageContentSchema` checks every link and
  image at any depth of a block's props.
- `site-template/` holds the 24 pages as data (`global.ts`, `home.ts`, `inner.ts`, `pages/*`),
  validated in a unit test. `GET /api/pages?path=` returns `{page, header, footer}`;
  `POST /api/admin/pages/template` installs missing pages; `pnpm site:reset` (server) reinstalls
  them all into a dev database.

### Web
- `features/site/kit` is the shared layer: tokens and type scale in `site.css` (container
  queries at 1280 and 810), motion (`Reveal`, `Line`, `CharReveal`, `FillText`, `CountUp`,
  `Ticker`), inline editing (`EText`, `ELink`, `EImage`) and the schema-driven Style panel.
- 35 blocks: `SiteNav` and `SiteFooter`, 18 home sections, 15 inner-page sections.
- `features/site/page.tsx` renders header, page and footer as three read-only Craft trees.
  Routes `/` and `$` load the page before rendering, so view transitions crossfade; navigating
  keeps the current page up with a thin top bar, and `index.html` shows the same bar on a cold
  load. `/p/<slug>` redirects.
- `features/site/live-editor.tsx` (its own 12 KB chunk) is the on-page editor.
- The autosave baseline is now the first fully loaded tree, so opening a page in either editor
  no longer saves it (Craft normalises display names, which made every open look like an edit).

### Content
- Copy is about the starter only. Figures come from the code (plans, trial length, webhook
  events, affiliate terms, module and block counts). Proof slots carry common questions with
  answers, the real stack and the starter's modules. Contact forms open a `mailto:`; legal pages
  carry a notice that they're templates.
- Art is original and stylised (Codex), in `apps/web/public/site/`.

### Tests
- Unit: nested and reserved slugs, path mapping, deep prop checks, every template page valid.
- Integration: addresses, reserved slugs, template install (admin only, idempotent), parts
  hidden at their own address.
- E2E: pages at their own address, not-found with `noindex`, `/p/` redirect, live editing and
  publishing, and no editing tools unless the server confirms the role.

### Open
- Fewer cards than the reference where only three honest guides and posts exist.
- Contact and consultation forms have no backend beyond `mailto:`.
