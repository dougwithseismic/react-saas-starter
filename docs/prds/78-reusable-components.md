# PRD 78: Reusable components with variants

## Goal

Framer components are designed once and used everywhere. Each has variants (Primary or Secondary,
Hover) and props (text, image, link) that every instance sets for itself, and editing the main
updates every instance. Our section presets are copied instead, so changing one means editing every
page that uses it.

PRD 109 (the design workspace's Explore) builds on this. Your agent's variants of a site block are
saved as variants of a reusable component, so the variant shape below is a contract that both PRDs
share.

## Locked decisions

### Components

- **Making one.** Any layer or selection can become a component with ⌥⌘K or "Create component"
  in the layer's menu. It's named in place and appears in the insert panel under **Components**,
  with a live thumbnail.
- **Instances.** The selection is replaced by an instance. An instance renders the main's tree,
  with its chosen variant and its own prop values on top. On the canvas it's one layer, with a
  component badge in the layers panel.
- **Props.**
  - In the main, any text, image, link, colour, visibility or option of an inner layer can be
    exposed as a named prop ("Title", "Button link").
  - Each instance sets its props in the settings panel, as plain fields.
  - An instance can also override any other style of an inner layer.
  - Its values and overrides are keyed to the main's layer ids, so they survive edits to the main.
  - An override whose layer has been removed is dropped, and the panel says so once.
- **Editing the main.** Double-clicking an instance, or "Edit component", opens the main on its
  own canvas with a variants bar. "Back to page" returns to the page. While someone is editing the
  main, others see a soft lock with their name, as pages do (PRD 83).
- **Detach** turns an instance back into plain layers, with its variant and values applied.
- **Deleting a component** is offered only as "Detach all and delete". This turns every instance
  into plain layers first, lists the pages it touched, and is audited.

### Variants

- A variant is a named set of overrides on the main, such as Primary, Secondary or Compact. The
  main's own tree is the **Default** variant.
- An instance picks a variant from a menu. What it shows is built in this order: the main, then the
  variant's overrides, then the instance's props and overrides.
- Variants are made, renamed, duplicated, reordered and deleted from the variants bar.
  - Editing while a variant is selected changes that variant's overrides, not the main.
  - Deleting a variant moves its instances to Default, after a confirm that counts them.
- A **draft variant** shows only in the editor (and in PRD 108's workshop) until it's published. An
  instance can't pick a draft variant on a live page.

### The shared contract (`packages/contracts/src/components.ts`)

PRD 109 builds against these shapes. The builder may refine names, but must send changes to the
lead before the PR opens.

```ts
type ComponentOverride = { layer: string; prop: string; value: unknown }; // layer: a node id in the main
type ComponentVariant = {
  id: string;
  name: string;
  overrides: ComponentOverride[];
  draft: boolean; // shown only in the editor and workshop until published
};
type ComponentProp = {
  key: string;
  label: string;
  kind: "text" | "richtext" | "image" | "link" | "colour" | "toggle" | "option";
  layer: string;
  prop: string;
  default?: unknown;
  options?: string[];
};
type SiteComponent = {
  id: string;
  name: string;
  tree: Record<string, unknown>; // Craft.js serialized nodes, validated like page content
  props: ComponentProp[];
  variants: ComponentVariant[];
  updatedAt: string;
  publishedAt: string | null;
};
type ComponentInstance = {
  // the props of the instance block on a page
  component: string;
  variant: string | null; // null = Default
  values: Record<string, unknown>; // by ComponentProp.key
  overrides: ComponentOverride[];
};
```

### Drafts, publishing and the live site

- Components are stored in `site_components`, with a draft and a published copy, like pages.
  Pages keep instances by reference, never as a copy.
- The editor and preview links always show the component's draft. The live site always shows its
  published copy.
- **Publishing.**
  - A component has its own Publish. It says how many live pages it will change ("Updates 6 live
    pages") and lists them.
  - Publishing a page that uses a component with unpublished changes asks whether to publish
    those too.
  - Nothing reaches the live site without a publish.
- After a component is published, the pages that use it re-render on their next request:
  - their caches clear;
  - site search, the llms files and the sitemap's dates refresh;
  - experiments on those pages keep working.
- Component publishes are kept in versions with restore (PRD 81), and audited.
- The server renders instances with the published tree, so the HTML is the same as for plain
  layers. No layout shift, no client fetch.
- Copying and pasting an instance (PRD 77) keeps it an instance when the component exists on that
  site. Otherwise it pastes as plain layers.

### Agents

- Read-only agent tools:
  - `list_components`: names, props, variants and where each is used;
  - `get_component`.
- Page proposals can place an instance, with a variant and values.
- Writing variants is PRD 109's `save_component_variants`. It saves draft variants in the shape
  above.

## Acceptance criteria

- WHEN an admin turns a selection into a component THEN it SHALL be replaced by an instance that
  looks the same, AND the component SHALL appear under Components in the insert panel.
- WHEN the main component's text colour changes and the component is published THEN every live
  page using an instance SHALL show the change, AND no page SHALL change before that publish.
- WHEN an instance sets its title prop or overrides a style THEN that SHALL survive edits to the
  main, AND an override whose layer was removed SHALL be dropped with a note.
- WHEN an instance picks the Secondary variant THEN it SHALL render the main, then Secondary's
  overrides, then its own values.
- WHEN a variant is a draft THEN live pages SHALL never render it.
- WHEN an instance is detached THEN it SHALL become plain layers that look the same.
- WHEN a page with instances is rendered on the server THEN the HTML SHALL contain the component's
  published markup, with no client fetch and no layout shift.
- WHEN an agent calls `list_components` THEN it SHALL get every component's props, variants and
  usage.
- WHEN a component is deleted THEN every instance SHALL be detached first, AND the action SHALL be
  audited.

## Parts

- **Part A:**
  - components, instances, props and overrides;
  - variants, including drafts;
  - editing the main, detach, and Detach all and delete;
  - `site_components` with draft and published copies, the component Publish, and the prompt when
    a page is published;
  - versions, audit, the soft lock;
  - server rendering and cache refresh;
  - copy and paste;
  - the agent tools and proposals;
  - the contract, sent to the lead early for PRD 109;
  - handbook page 23, the changelog, and its catalogue entry, feature page, docs page and clip
    recipe (PRD 104's definition of done).
- **Part B:**
  - Hover and Pressed states that animate between styles;
  - components inside components, with cycles refused;
  - "Swap component" on an instance;
  - a usage view per component;
  - the starter's own repeated sections turned into components through the site patch, so the
    template shows them off.

## Implementation Notes

### Part A (2026-12-02)

Shipped as specified, with the details below. See [Site editor](../handbook/23-site-editor.md)
("Reusable components"), [Agent tools](../handbook/32-agent-tools.md) and the public page
`docs/public/60-reusable-components.md`.

**The contract, as built** (`packages/contracts/src/components.ts` and `component-instance.ts`).
The shapes above hold, with these refinements, sent to the lead:

- `ComponentInstance.variant` is optional and defaults to null (Default). Craft.js drops null
  props when it saves a page, so a saved Default instance has no `variant`; readers use
  `variant ?? null`.
- `ComponentVariant` has an optional `note` (up to 200 characters), why it was made, for PRD
  109's agent variants.
- `SiteComponent` also has `updatedBy` and `hasUnpublishedChanges`. `ComponentData` (`tree`,
  `props`, `variants`) is what a draft, a published copy and a version hold.
- A component's `tree` is page content with one layer, the main, at ROOT. `ROOT.custom.width`
  keeps the width it was made at (`componentWidth`), so its canvas and thumbnail draw it at that
  width.
- `componentRefusedBlocks`: the main can't hold the header or footer, a split test,
  members-only content, an overlay's spot or another component's instance
  (`componentTreeIssue`).
- `componentLimits`: 200 components, 20 variants, 30 props, 300 overrides, 500 layers.
- `pagePublishSchema` gained `components`, the ids to publish with the page.
- `variantNameIssue` is the one rule for variant names; `readyVariants` and `publishedCopy`
  are a publish's two steps.
- The clipboard's layers (PRD 77) gained `plain`: the same layers with their instances
  expanded, used where the component isn't known or can't go.

**Decisions made while building.**

- Creating a component names it in a small dialog over the canvas, not in place in Layers. It
  suggests a name no other component has (the layer's, or "Card 2"), and a taken one is refused
  with a message in the dialog.
- "Back to page" is **Done** in the component's top bar, beside its own Publish.
- Detach has a shortcut, ⌥⌘B, beside ⌥⌘K.
- Publishing a page asks about components with unpublished changes with two buttons, "Publish
  page and <component>" and "Page only". With Page only, its instances show the component as
  last published, and one never published is left out of the live page until it is.
- Live pages are dated by the later of their own publish and their components', so the sitemap's
  dates move with a component publish.
- Restoring a version keeps the draft variants made since, as drafts, so none is lost.
- An instance's props panel shows the component's own value until the instance sets one; a blue
  dot resets it.
- The migration is `0092_components` (`site_components`, `site_component_versions`,
  `site_component_presence`, `page_schedules.components`). Template point 41 adds the
  `features/components` page.

**After review (2026-12-02).** The review found 3 high, 10 medium and 15 low issues; the lead's
calls on them:

- Deleting a component keeps its row (`deleted_at`, `deleted_by`) and versions, hidden from
  lists and Insert. Detach all and delete locks the pages and translations it rewrites and moves
  their `updatedAt`, so an editor opened before it gets the conflict prompt. Anything that meets
  an instance of a deleted component later (a page version previewed or restored, a scheduled
  publish, a split-test variant, a template, a stale tab's save) expands it to plain layers from
  the last published copy (`settleDeleted`); it never renders blank.
- Draft saves keep props and overrides whose layer is gone, so an undo or a cut and paste on the
  main (which keeps layer ids) brings them back; a publish tidies them.
- Scheduling asks the same "publish these components too?" question; the answer is stored with
  the schedule (`page_schedules.components`) and done when it runs. Saving the schedule without
  an answer (moving it from Admin → Pages) publishes the page alone, and says so.
- Translation: an instance's text props are translated as its values, and the main's other words
  as overrides in the translation's copy, using the existing translations model
  (`pageTextFields`, `setInstanceText`). The main has no per-language copy of its own.
- Previews show what "Publish page and …", the default, would put live: component drafts, with
  the draft variants the page shows made ready and any other draft variant as Default. The
  editor and the workshop still show draft variants.
- Renaming or locking a layer on a variant's canvas is refused with a toast.
- A component's tree is a page tree, so its saves refuse a link the site doesn't allow (PRD 97
  part B) in the main or any variant, and a page's write refuses one an instance's values or
  overrides would put in, each read as its layer reads it.
- Restoring a page version shows each component as it is now; the History dialog says so.
- Undoing Create component offers Delete component in a toast once the last instance is gone.
- Insert thumbnails now draw only near the viewport.

**After the second review (2026-12-02).** Every finding fixed:

- A page's publish that readies a variant or drops settings moves the component's `updatedAt`,
  so its canvas open from before gets the conflict prompt; the variants bar and a variant's
  canvas send one variant's change (`variant` on the patch), never the whole list.
- Previews ready the variants the page shows, as above.
- The list's usage scan is kept ten seconds like the live components and forgotten after every
  admin write.
- The canvas measures its fit before the first paint, so it no longer shows a frame at 100%
  after Detach all and delete (or any open).
- One lock order for writes that meet components: pages by id, translations, `site_components`
  by id, then templates, split-test variants and audiences. Delete locks the component
  `FOR UPDATE` after the pages it rewrites and starts again (three tries) when a new holder
  appears; a save reads it `FOR SHARE`, so it waits for a delete and then sees it.
- Overrides and props set any value where the main's setting is unset or null.
- A deleted component nothing holds any more is purged a week after the delete, with its
  versions, by the hourly prune (`component.purged`, "Component cleanup").
- At the props limit, the toast says when props of removed layers fill it and that publishing
  drops them. The page's Publish prompt says how many settings each component's publish drops;
  a scheduled publish doesn't tidy.
- A translation that would pass an instance's overrides limit is refused naming the fields, and
  a person's translation save takes `baseUpdatedAt` (409 when an agent saved since).
- `isUniqueViolation` lives in the server's lib.

**After the third review (2026-12-03).** No high findings; the 2 medium and 4 low ones fixed:

- Two publishes of the same component no longer deadlock. Settling locks every component a
  write's content holds, and those it publishes with the page, in one pass by id, `FOR UPDATE`
  where it publishes and `FOR SHARE` elsewhere, so no transaction strengthens a lock it already
  holds. A scheduled publish takes the same path.
- `setVariants` settles the variants it's given (locking their components) before it deletes
  the old rows, keeping the lock order.
- A translation's editor checks every write against the draft its canvas came from: a publish
  or a title save no longer moves it on, and its writes go one after another. Publishing a
  translation reads and writes the draft in one transaction with the row lock, and takes
  `baseUpdatedAt`.
- The purge takes ten candidates a run, oldest first, on one replica (a Postgres advisory
  lock); one still held is marked (`purge_checked_at`) and not looked at again for a day. A
  component a save met in the last week (a presence row from the save) is kept.
- A save whose content has an instance of a purged component is refused with a 409 asking for a
  reload, never dropping its layers.
- The list's usage scan is forgotten after an agent tool's page write too.
- Beside Admin → Design's page map (PRD 107, part B) and Compare (PRD 110, part A), which landed
  meanwhile: their drafts come back with instances as plain layers (Compare's live and version
  sides from what's published), and the page map names an instance's card for its component,
  with Edit component.

**After the fourth review (2026-12-03).** The medium finding and the low ones fixed, the
pre-existing ones too:

- The purge scans each kind of row once for its ten candidates, reading each row's JSON once,
  rather than six scans per candidate. One candidate whose transaction fails is logged and
  marked (`purge_checked_at`), so it's left a day and the run goes on; each purge is audited
  and the usage scan forgotten as soon as it commits.
- A page's delete locks its translations before its split tests' variants, as a component's
  delete and an overlay's rename do, so neither waits in a circle with it.
- A save naming a component with no row is told which, and that it was deleted for good or
  never existed (an agent's mistyped id), rather than that it went since the tab opened.
- A translation's editor notes a draft it loads as it is, even an older one (after a restore,
  or a clock that went back), so its saves aren't all refused.
- The migration was rewritten before it merged, and is now `0092_components` (the store's
  bundle plans took 0091): a database that ran an earlier copy from this branch needs dropping
  and migrating again.

**Known limits, left for later.**

- The components clip recipe is written (`apps/web/tests/demos/recipes/build.ts`) but the clip
  hasn't been recorded yet.

**Tests.** `apps/server/tests/unit/components.test.ts` (override order, orphaned overrides,
draft variants, expansion, detach, tidying, the agent's instance),
`apps/server/tests/integration/components.test.ts` (CRUD, publish, the draft not leaking,
publishing with a page, versions, presence, previews, the agent tools, Detach all and delete with
its audit, visitors 401 and members 403),
`apps/server/tests/integration/component-safety.test.ts` (a stale editor after a delete, an old
version restored and a scheduled publish after a delete, undo keeping props and overrides,
restore clashes and limits, draft previews, split tests, audiences and templates on delete,
scheduled components, translated instances, the name race, presence after delete, and links
the site refuses), `apps/server/tests/integration/component-writes.test.ts` (a page publish
readying a variant then a stale save, one variant's patch beside another's, the list's counts
after a page save, a delete racing a save, a full instance's translation, a stale translation
save, the purge with a failing candidate and holders of every kind, concurrent publishes, a
translation's publish base, a purged or made-up instance's save, and a page's delete beside a
component's delete and an overlay's rename), `apps/web/tests/translation-save.test.tsx` (the translation editor's draft base, an older
draft reloaded), `apps/web/tests/editor-speed.test.ts` (copying
instances with their plain copy) and `apps/web/tests/e2e/components.spec.ts` (make a component
from a selection, add a variant, set an instance's prop, publish, and see the live page change
only after the publish; no frame at 100% after Detach all and delete; the publish prompt's
dropped settings).

**In production (2026-12-03):**
- Merged as c4703399 (#157). Server and web deployed at 00:50Z, and migration 0092 ran: production has 93 migrations and the `site_components`, `site_component_versions` and `site_component_presence` tables.
- The point-41 site patch, dry run first:
  - added `/features/components`;
  - replaced `/`, `/features`, `/demos` and `/pricing`, all unedited, since the feature catalogue gained a card;
  - left `/store/product` alone, as it has unpublished changes.

  A second dry run finds nothing left.
- Read-only checks as the demo viewer:
  - `/features/components` renders "Reusable components" with its points, steps and related features;
  - `GET /api/admin/components` answers 200 with no components;
  - the editor's Insert → Components shows "No components yet".
- The clip was recorded from main (21.0 s, three captions: make a component with ⌥⌘K, variants and props on its own canvas, insert it and edit once). It was published with `demos:publish components`, dry run first: 9 files, 3.3 MB, recorded in `demos/published.json`.
- **Open:** the read-only demo can't create a component, so the demo account shows an empty Components section. Next is sample components (sample ids) seeded through the site patch, used on a page, so a visitor following the feature page's steps finds one to open.

### Part A2: sample components (2026-12-03)

The open point above, fixed. See [Site editor](../handbook/23-site-editor.md) ("Sample
components").

- **Two sample components** ship with the site template (`templateComponents` in
  `packages/contracts/src/site-template/components.ts`), each published under a fixed `sample_` id
  (`sampleComponentIds`):
  - the **Feature card**: Default and Highlighted (an off-white card with dark words); icon,
    icon colour, title, text and link props;
  - the **Stat card**: Default, Mint, Rose, Lemon and Dark; value and text props.

  Each main is the card its preset already draws, so they look like the rest of the site. The
  Testimonial in the brief was dropped: no shipped page has one to replace.
- **Used on the about page.** Its eight feature cards and four stats are now instances (12 in
  all), not plain layers. The shared feature-page template is unchanged, as are the Insert tab's
  sections. Each instance sets what made its card different: its words, icon and colour as
  prop values, its fill as a variant, and its place in the slide-in order as an override. Live,
  the page draws exactly what the plain preset did; a test compares the two trees. The one
  difference is the Feature card's fill, which matches the dark grid behind it: it keeps the
  card's light words readable on its own canvas and in Insert's white thumbnail.
- **Delivery.** The site patch adds them before the pages (template point 45 on this branch,
  after 96B's 44; renumbered at merge), audited as `component.created` by the site patch in
  its transaction. Install site template (as the admin), `site:reset` and the demo stage add
  them too, and `--skip sample-components` leaves them out. A missing one is added only if the
  audit log has never seen its id, so one an admin deleted or purged stays gone. Only a copy
  whose fingerprints are on record as an older template's (`components` in
  `template-versions.json`) is brought up to the template, with a version; anything else was
  changed by a person or an agent, saved or not, and is left alone, whatever the audit log
  says. A template page holds instances only of the samples whose published copy is the
  template's: a missing, deleted, left-out or changed one's cards are written as the template's
  plain layers, so the page never draws an admin's changed component in their place. Each of
  those versions of the about page is on record, so none is taken for an edit later.
- **Review fixes** (2026-12-03): the gate's review found two medium and seven low issues, all
  fixed. An unsaved draft with no audit entry was overwritten as "untouched" (now decided by
  fingerprints, not the audit log). A published change still counted as ready, so a new about
  could show one title on all eight cards (now only the template's copy is ready). The about
  page's versions without instances weren't recorded. There was no skip. A server that cached
  the components before the patch could draw the new about without its cards for up to ten
  seconds (it now reads them again when a page holds one it doesn't have). Install's updates
  were unattributed. Some tests couldn't fail. The demo clip's recipe made a second "Stat card".
  A name taken mid-run failed the whole patch (now that sample is left out with a reason).
- **Second review** (2026-12-03): one medium (latent) and four lows, all fixed.
  - Bringing an older copy up to the template republished it live wherever it was used, so a
    later release that renamed a prop, variant or layer would have broken the overrides on an
    admin's own pages. Now `site:versions` fails when a sample drops anything a released copy
    had, and the patch, Install and `site:reset` keep an older copy that pages they don't own use
    (`used`, "used on your pages", with the pages named) unless the template's copy keeps
    everything (`componentDrops`). A compatible update names those pages too.
  - Two pages holding different never-published ids made the components be read on every
    request: the kept copies now remember every missing id met.
  - An about page replaced in the transaction that updated a sample could draw with the old copy
    for ten seconds: a page published after the kept copies were read (or up to a minute before)
    has them read again once.
  - An admin's restore and publish of an older template copy would have been replaced: an older
    copy now counts only if one of these runs published it last.
  - An orphan test comment and two overstatements in the handbook.
- **In production**, the point-41 patch reported nothing about `/about`, so it's still the
  template's copy, and the next site patch should replace it with the instances (its dry run
  says so). The demo viewer then finds both components in Insert → Components ("On 1 page"),
  each with a thumbnail. Clicking a card on the about page and then Edit component opens it on
  its own canvas.
- **Tests.**
  - `apps/server/tests/unit/sample-components.test.ts`, and the about page's sets of samples in
    `tests/unit/site-patch.test.ts`.
  - `tests/integration/sample-components.test.ts`, on new databases through the real writes
    (the component service and routes, the purge, Install, and the `site-patch`, `site:reset`
    and `demos:stage` scripts): adds, a no-op second run, an unaudited draft and an agent's
    variant kept, a published change kept with the next about drawn as layers, a delete and a
    purge staying gone, Install as the admin, the viewer's reads, an older copy on record
    brought up, and not once an admin publishes it back, an older copy kept or brought up by
    whether it fits the instances on the site's own pages, no room, a name taken mid-run, the
    skip, and a server's cached components (two dangling ids in turn, an updated sample).
    Each was checked by breaking the behaviour it covers and watching it fail. Notes pinned on
    the samples (PRD 111) stay on them through an update to the template's copy and the demo's
    site patch.
  - The install assertions in `tests/integration/admin.test.ts`, now unconditional.
  - `apps/web/tests/e2e/sample-components.spec.ts`: the demo viewer finds both in Insert and
    opens one, and nothing is written.
  - The `components` demo clip now opens the about page's Stat card, shows its variants, adds
    one and finds it in Insert; recorded locally, not published.

### Part B1: states, Swap component and the usage view (2026-12-03)

See [Site editor](../handbook/23-site-editor.md) ("States, Swap component and usage"). Part B
is split: B1 here; B2 (components inside components, cycles refused) and B3 (the starter's
repeated sections as components through the site patch) follow.

- **Hover and Pressed for the whole component.** A component now says how its states play,
  in ROOT's `custom.states`: **Whole component** plays every layer's Hover or Pressed while any
  part of an instance is under the mouse, has keyboard focus inside, or is pressed; **Each
  layer** is the old behaviour. Components made from now start whole, unless a layer inside
  already had states of its own; components made before keep playing by layer, so no page
  changes. It's pure CSS: the instance's main is a state group (`sg-<hash of the component
  id>`) and the layers inside with a state play on `.sg-…:hover`, `:has(:focus-visible)` and
  `:active`, with the transitions each layer already has. Touch screens get Pressed, not a stuck
  Hover; reduced motion keeps the colour changes only. On the component's canvas, the variants
  bar has **Rest / Hover / Pressed**: pick one and every layer previews it, select any layer and
  edit its styles in that state, and Rest plays the transition back. A variant saves its own
  state styles as overrides, so Secondary can hover differently from Default. A main that is a
  site block plays by layer only.
- **Swap component.** Click an instance's component name in its panel to swap it for another
  component that sits in the same place (sections for sections). The variant of the same name,
  the prop values whose key and kind match and still fit, and the overrides of layers the new
  main has carry over; the toast says what didn't and has Undo. One undo step, and a locked
  instance refuses.
- **Usage view.** "N instances on M pages" under an instance's name, "Shown by …" in the
  variants bar and Used on → See all open the same dialog: every page with an instance, Live or
  Draft only, each instance in the page's order with its variant, filtered by variant with
  counts, and Show to open that page with the instance selected. A page whose draft dropped it
  while its live copy still has it says so. The list's usage carries `instancesAt` (at most 100
  per page), so the dialog needs no request of its own.
- **No migration, no template point.** Everything lives in the components' and pages' jsonb.
- **Tests.** Unit: a group's selectors and names, an instance grouped and a stale group
  stripped, initial states, a site block never whole, the swap's carry-over and the instance
  order. Integration: `instancesAt` in the list. E2E (`components.spec.ts`): the live page's
  whole-component hover, the usage view, a swap with Undo, and the canvas's Hover preview.

**In production (2026-12-03).** Live in #194 (8a7a9fbb); server and web deployed. No migration
or template point. `/about`'s sample cards render as before (components made before B1 play by
layer, so the live HTML carries no state-group class), and `/api/admin/components` is 401 signed
out. In the lead's gate the full e2e had 8 failures at a load average near 90; all 8 passed when
re-run.

### Part B2: components inside components (2026-12-03)

See [Site editor](../handbook/23-site-editor.md) ("Components inside components").

- **Nesting.** A component's main can hold other components' instances: a button inside a
  card, a card inside a section. The main itself can't be an instance. On the component's own
  canvas Insert → Components, paste, Swap and the instance panel work as on a page; Edit
  component on an instance inside opens that component.
- **Cycles refused.** A component can't hold itself, or one that holds it through any chain,
  and chains go five deep at most. Both drafts and published copies count, so letting go of
  an instance in a draft while the live copy still holds it doesn't open a loop. The server
  checks every create, save and restore under an advisory lock taken after the row locks;
  the editor leaves what would loop out of Insert and Swap (and says how many), undoes a drag
  or paste that would, and pastes such an instance as its plain layers. A variant can't swap
  which component a layer inside is (overrides and prop values to `component` are refused),
  and an instance inside offers only Visible as a prop.
- **Visitors and publishing.** Live pages get nested instances expanded all the way down,
  each layer's id built from the outer instance's. Expansion stops at five deep and 5,000
  layers, and skips a component met again inside itself, so stray data can't loop. A page's
  publish counts the components inside its components as on it, and readies the draft
  variants any of their instances show; its ask lists them. Ship readies them the same way, and
  a component's own Publish names the components inside it that aren't published yet or have
  unpublished changes.
- **Usage and delete.** Each component lists the components it's inside, with how many
  instances and whether their published copy holds it, in the usage view, Used on, Publish and
  the delete confirm. Detach all and delete turns its instances inside other components into
  plain layers, in their drafts and published copies, so live pages look the same.
- **No migration, no template point.** It all lives in the existing jsonb.
- **Tests.** Unit: main as instance, nested expansion and its guards, the layer cap, the
  refused `component` override, an instance's props, what holds what and `nestingIssue`. Integration
  (`component-nesting.test.ts`): cycles, published edges and depth refused, nested live render
  and delete inside a holder. E2E: the nested card live and on the canvas, Insert on the card's
  canvas, and a badge placed inside it.

**Part B2 in production (2026-12-04).** Live in #197 (a9c00b65); server and web deployed. No migration or template point: the site patch's dry run found 113 pages up to date and the sample components up to date, `/about` and `/` return 200, and `/api/admin/components` is 401 signed out. In the lead's gate the full e2e had one failure, `rich-text.spec.ts:750` (an autosave under load, outside this part); it passed in the gates just before.

### Part B3: the template's repeated sections as components (2026-12-04)

See [Site editor](../handbook/23-site-editor.md) ("Let's talk and Page hero").

- **Two more samples.** **Let's talk** (`sample_component_lets_talk`): the home page's closing
  section, with Heading, Button, Button link and Join the section above as props and a Sky
  variant. **Page hero** (`sample_component_page_hero`): the plain page hero, with Title and
  Intro as props and a No mark variant. Neither main has a width: they take the page's.
- **The template's pages hold them.** `withSampleSections` makes a page's stock Let's talk (the
  home page's words exactly) and a hero with only a title and an intro into instances, the
  hero's words as its values: 88 Let's talk sections and 9 heroes on 89 pages. Anything those
  props can't express (a hero with crumbs or buttons, other words, a joined Let's talk) stays
  plain. Every page expanded is exactly what its plain sections draw.
- **Only where pages are written.** `templateContent(page, { sampleSections: true })` is what
  the site patch, Install site template, `site:reset`, the demo stage and `site:versions` use;
  plain `templateContent` leaves the sections plain for previews and tests that draw a page with
  no components to read. The closed site's fallback page draws any sample as plain layers.
- **Through the site patch.** The samples are added once like the cards (never one an admin
  deleted or changed); each untouched page is replaced with its instances, and an edited page
  is left alone. Deleting Let's talk with Detach all turns it back into the layers it drew on
  every page at once. The report groups samples left out for the same reason in one clause.
- **Template point 55.** The pages that hold them change. No migration.
- **Tests.** Unit: the samples' props and variants, every page's instances only with
  `sampleSections`, every page expanded equal to its plain sections, what stays plain, and the
  grouped report. Integration: four samples added and audited, pricing's instances drawn whole
  for visitors, Let's talk deleted across every page with pricing unchanged, Install on the
  shared database. E2E: the demo viewer sees about's hero and Let's talk drawn from them and all
  four in Insert.

**Part B3 in production (2026-12-04).** Live in #200 (c633bf73); server and web deployed. No
migration. The site patch at template point 55 added and published the Let's talk and Page hero
samples (production now has all four `sample_component_*` rows) and replaced the 89 untouched
pages with their instance versions. It left `/store/product` alone for its unpublished changes,
and the dry run after it found 113 pages up to date. All 89 pages return 200, and `/about` draws
its hero and the closing "Ready to build your product on the starter?" from the components. In
the lead's gate the full e2e passed 1473 with none failing. Part B is complete, which closes the PRD.
