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

(Filled in as each part ships.)
