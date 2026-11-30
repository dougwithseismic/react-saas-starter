# PRD 87: Forms built like pages, with designed thank-you, error and closed screens

## Goal

The user's words (2026-11-30), about Admin → Forms → a form's Build tab: "We should be able to
design the thanks and error stuff etc too here. and we should be able to build it just like a page
(so we can insert all types of stuff)".

**Today:**
- The form builder has its own outline, a fixed renderer and two content items (heading and paragraph).
- What a visitor sees after sending is a title and a line of text, or a redirect.
- When sending fails, they get a generic message.
- A closed form shows one line.

**Framer and Webflow** let you design every one of those states, and put anything between fields: images, columns, video, a testimonial, a price.

**What we want:**
- Every state of a form is designed in the same editor as pages, with the same blocks, styles and breakpoints.
- The definition (fields, rules, keys) stays the one source the server validates against. So answers, exports, destinations and results keep working unchanged.

## Locked decisions

### States are canvases

- A form has a layout for each state, each one a Craft.js tree like a page's:
  - **Form:** the steps and fields;
  - **Thank you:** after a send;
  - **Error:** sending failed, network or server;
  - **Closed:** the form is closed or over its daily cap.
- A state picker at the top of the canvas switches between them, like a variant switcher.
- Each state starts from a good default made of ordinary blocks:
  - Thank you: a tick, a heading, a line, and a button back to the page;
  - Error: a heading, a line, and "Try again", which re-sends without losing the answers;
  - Closed: a heading and a line.
- So the old `successTitle`, `successMessage` and `closedMessage` become the defaults' text. Existing forms migrate with their wording.
- The redirect option stays, as "After sending: show the Thank you screen, or go to a page".

### Build like a page

- The Build tab hosts the page editor (the same Craft.js editor, Insert panel, styles and breakpoints) with the form's layout open.
- Fields are blocks:
  - inserting a field adds it to the definition and drops a Field block bound to it by id;
  - deleting the block removes the field, behind an undo;
  - the field's settings (label, key, required, options, rules, width) are the block's inspector, so they live in the existing field inspector moved into the editor's right panel.
- Any site block can sit between fields or around them: images, columns, rich text, video, embeds, testimonials, buttons.
- Each step is a Step container on the Form canvas. Fields can be dragged between steps, as the outline allows today.
- The definition is always derived from the tree on save: steps in order, fields in order inside them. `formDefinitionSchema` and `checkFormAnswers` don't change shape.
- The outline view and keyboard shortcuts stay (⌘D, ⌫, ⌥↑/↓, ⌘Z), now as the editor's layers panel.

### Rendering

- The Form block on a page, and overlays (PRD 79C), render the published layout through the site renderer:
  - fields draw with the form renderer's controls (`.fm`);
  - validation, steps, rules, files, hidden fields and spam checks behave exactly as now;
  - server rendering still puts the form in the HTML.
- A form with no layout yet (every existing form, until opened) renders from its definition as today. Opening it in the editor creates the layout from the definition, field for field, and adds the default states.

### Other rules

- Draft and live as today: autosave of the draft layout, Publish copies the draft layout and definition together, and versions (PRD 81) cover forms if cheap, or come later.
- **Per page:** the Form block keeps its layout, tone and card options. A page can't restyle a form's states in this PRD (parked).
- **Agent tools:** the existing form tools keep working on the definition. The layout tools follow the page edit tools later.
- Accessibility: the states announce themselves (focus moves to the Thank you or Error heading) as the renderer does now.

### Parts

Split so each part ships on its own:

- **Part A: designed states.**
  - Thank you, Error and Closed become Craft.js canvases designed in a page-editor surface inside the form's Build tab (a "Screens" switcher).
  - The Form block and overlays render them.
  - The migration seeds them from today's wording.
  - The field builder stays as it is.
  - This is what the user can see first.
- **Part B: build the form like a page.**
  - The Form state moves into the page editor, with fields as blocks bound to the definition and any block in between.
  - The builder's outline becomes the layers panel, and the inspector moves.
  - The definition is derived from the tree.

## Acceptance criteria

- WHEN an admin opens a form's Build tab THEN they SHALL switch between Form, Thank you, Error and Closed, and design each with any site block.
- WHEN a visitor sends a form THEN they SHALL see the designed Thank you screen (or go to the redirect page), server-rendered styles intact.
- WHEN sending fails THEN the visitor SHALL see the designed Error screen with "Try again", and their answers SHALL still be there.
- WHEN a form is closed or over its daily cap THEN visitors SHALL see the designed Closed screen.
- WHEN an admin inserts an image, columns or a video between fields (part B) THEN it SHALL show between those fields on the live form, and answers SHALL still validate on the server against the definition.
- WHEN an existing form is opened after the change THEN its fields, rules and wording SHALL be unchanged, and its states SHALL show its old messages.

## Implementation Notes

### Part A: designed states (built 2026-11-30)

Branch `autopilot/87a-form-screens`, migration `0062_form-screens` (`forms.screens` jsonb, not
null, default `{}`; `forms.published_screens` jsonb).

**What was built**

- Contract `packages/contracts/src/form-screens.ts`: `formScreenKinds`, labels and help,
  `formScreenSchema` (page content rules, plus no Form, nav, footer or split test, no overlay
  root, at most 400 blocks), `formScreensSchema`, the form actions (`#form-retry`, `#form-edit`,
  `#form-reset`) and `defaultFormScreen` / `formScreenContent`. `formDetailSchema` gains
  `screens` and `publishedScreens`, `formUpdateSchema` takes `screens`, and `publicFormSchema`
  gains `screens` and `full`. `formDefinitionSchema` and `checkFormAnswers` are unchanged.
- Server (`modules/forms/service.ts`): screens save with the draft (same `PATCH`, stale check
  and `form.updated` audit), count toward "Publish changes", copy on Publish and Duplicate, and
  the public form returns the published screens and whether a live form is over its daily cap
  today.
- Build tab: a Screens switcher (`admin/screen-switcher.tsx`) in the canvas toolbar, in the URL
  as `?screen=`. Thank you, Error and Closed open in `admin/screens.tsx`, a lazy Craft.js editor
  made from the page editor's own pieces (Layers, Insert without Form and Split test, the Style
  panel, breakpoints, undo, delete and Esc keys) with a light and dark preview and Reset to
  default. Form is the field builder, unchanged. Viewers see the screens read-only.
- Settings: After sending is "Show the Thank you screen" or "Go to a page", with Design links
  to the screens; the title, message and closed-message inputs are gone (the defaults still
  read them).
- Site: `features/forms/screen.tsx` renders a screen with the page resolver inside the form's
  tone, so it server-renders with its layer styles. The Form block shows Closed for closed or
  full forms. Focus moves to the screen's heading after a send or failure. Buttons and links in
  a screen get "Act on the form" in Link to.
- Tests: server unit and integration (`form-screens.test.ts`), web SSR
  (`ssr-form-screens.test.tsx`) and e2e (`form-screens.spec.ts`, desktop and mobile).

**Decisions**

- Screens live in their own columns, not in the definition, so its shape stays the same and the
  agent tools that write `draft` can't drop a screen.
- No data migration: a missing screen is drawn from the form's current wording
  (`successTitle`, `successMessage`, `closedMessage`), so existing forms look as before and
  wording changes still reach screens nobody designed.
- Thank you's default button is "Send another" (starts the form over) instead of a link back to
  the page, since the form already sits on the page; an overlay has its own close.
- A screen's page root has no container of its own, so its breakpoints follow the page around
  the form; the editor's canvas is a page at the chosen width for the same reason.
- A send refused with 409 (closed meanwhile) shows Closed, not Error.

**Finished before shipping (review and polish)**

- Colour fields name theme tokens with a swatch (`features/site/kit/palette.ts` for the site,
  `features/forms/tokens.ts` for a screen, through `PaletteContext`), in the page editor too.
- Insert in a screen offers column blocks only (no Section, site sections or Split test); an
  image dropped on a screen joins its band.
- A page's media manifest covers its forms' published screens, so screen images get `srcset`
  and `sizes`; the media library's Used on counts images only a screen uses.
- Try it honours the preview's width (Phone gives the frame a `@container/page`) and can show
  each outcome: Sends, Send fails (Try again and Back to the answers work) and Closed.
- Try again spends a fresh Turnstile token: the Error screen draws its own check and Try again
  waits for it. Each set of answers carries an `attempt` UUID kept in the submission context
  (unique per form through `form_submissions_attempt_idx`, so two sends at once store one);
  the server answers a repeat with the first result instead of filing it twice, so a retry
  after a lost reply can't file a spam copy. The index is in the screens migration.
- Closed forms send `form_viewed` with `closed: true`; Results show `closedViews`.
- Enter finishes a heading (any h1–h6, or a Heading layer) and a button's label in the shared
  `EText`, so the page editor has it too; Shift+Enter breaks a heading's line.
- Saving: the browser checks a screen with `formScreenSchema` before sending and says why it
  refused; a 400 drops `screens` from the retried patch; Publish is off while a change is
  unsaved and saves anything waiting first.
- Publish runs `assertStoriesApproved` on each screen, with the pages' message.
- A page carries the overlays its forms' published screens link to.
- Stored screens are read one by one: an unreadable one shows its default with a notice
  (`unreadableScreens`), and the others are kept.
- A 404 on send (form deleted) shows Closed; a 5xx says the server had a problem.
- Each screen's editor stays mounted once opened, so undo survives switching screens.
- Form actions are limited per screen (`formScreenActionsFor`): Try again and Back to the
  answers on Error, Send another on Thank you, none on Closed; the editor offers only those and
  the site ignores the rest.
- Focus moving to a screen scrolls it into view when it's off screen.
- The canvas toolbars keep each control at its own width and wrap under the Screens switcher on
  a narrow canvas; "Try it as" and its hint sit above the form. The Layers list no longer
  scrolls sideways in a screen.

**In production (2026-11-30)**

- Merged as #94 (680efdc); server and web deployed 15:16Z, migration 0062 applied.
- Checked as the demo viewer: a form's detail returns `screens` and `publishedScreens`; Build →
  Thank you opens the screen editor (Tick, heading, message, "Send another") with no console
  errors; Results include `closedViews`. The only production form is a draft, so the public
  form endpoint answers 404 for it, as before.

**Open (part B)**

- The Form state in the page editor: fields as blocks bound to the definition, any block between
  them, steps as containers, the outline as the layers panel and the inspector in the right
  panel, with the definition derived from the tree.

### Part B: the Form screen built like a page (built 2026-11-30)

Branch `autopilot/87b-form-canvas`, migration `0064_form-layout` (`forms.layout` and
`forms.published_layout`, jsonb, null until a form is laid out).

**What was built**

- Contract `packages/contracts/src/form-layout.ts`: `formLayoutSchema` (the page content checks,
  now shared through `contentTreeSchema` in `pages.ts`, plus `FormStep` and `FormField` blocks;
  no Form, site parts or split tests, no overlay root, steps only at the top, fields only
  directly in a step and holding nothing, ids only, nothing hidden, no site sections, at most
  600 blocks around the fields),
  `formLayoutIssues`, `layoutFromDefinition`, `reconcileFormLayout`, `inflateFormLayout`,
  `deriveForm` and `layoutHasBlocks`. `formDetailSchema` gains `layout`, `publishedLayout` and
  `unreadableLayout`, `formUpdateSchema` takes `layout`, and `publicFormSchema` gains `layout`.
  `formDefinitionSchema` and `checkFormAnswers` are unchanged.
- Server (`modules/forms/service.ts`): the layout saves with the draft (same `PATCH`, stale
  check and `form.updated` audit) after `formLayoutIssues` checks it names only the draft's
  steps and fields; a definition saved alone (the API, `draft_form`) leaves the stored layout
  as it is, and reads, Publish, Duplicate and the public form reconcile it (a gone step's
  blocks move to the step in its place). An unreadable layout is kept until replaced on
  purpose, and Publish refuses it. A layout change counts
  toward "Publish changes" (compared key-order-free, no layout reading as the plain one).
  Publish copies it live and runs `assertStoriesApproved` on it. An unreadable stored layout is
  reported, not served. Media "Used on", a page's media manifest and the overlays a page carries
  include the forms' layouts.
- Build → Form: `admin/canvas.tsx` (lazy) is the page editor's Craft.js surface with the form's
  own blocks (`admin/blocks.tsx`): a root, a Step per step (progress, intro and inert buttons as
  visitors see them, a label above when there are several) and a Field per field (drawn inert,
  with its "Edit …" button for the keyboard). Layers (rooted at "Form"), Insert (the form's
  field types and Step, then the page's column blocks), the Style panel, Desktop, Tablet and
  Phone, light and dark, undo and redo, and Try it. The field and step inspectors are the
  right panel for a selected Field or Step. Each edit derives `{ definition, layout }` from the
  tree and autosaves both. The old outline builder is gone; `FieldInspector` and
  `StepInspector` (`admin/inspector.tsx`) stand alone for editing fields from a sheet.
- Shared editor pieces, small changes: `LayersTab` and `Breadcrumb` take a `rootLabel`; a block
  can name its own layers (`LayerNamer` in `editor/icons.tsx`) and draw its own selection label
  (`labelled`, read by `RenderNode`); an image dropped on the Form canvas joins the last step.
- Site: `features/forms/layout.tsx` draws a layout read-only inside the renderer
  (`FormRunContext`): only the step on show, each field as the renderer's own question, the
  blocks in their places, server-rendered with their styles. A form with no layout, or one with
  nothing between its fields, renders exactly as before.
- Tests: server unit and integration (`form-layout.test.ts`), web SSR
  (`ssr-form-layout.test.tsx`) and e2e (`form-canvas.spec.ts`, desktop and mobile).

**Decisions**

- The layout lives in its own columns next to the definition, which stays the one source of
  what a form asks; the editor derives the definition from the tree, everything else writes the
  definition and the layout follows. Steps and fields store only their ids.
- Reconciling is one deterministic function used everywhere (read, save, render): the
  definition wins, a new field appears right after the field before it in its step, fields fill
  their step's field places in the definition's order so blocks between them stay put, and gone
  steps and fields lose their blocks.
- No data migration: a form gets its layout from its definition when first opened, and stores
  it on the first edit. Opening a form and saving nothing new isn't a change to publish.
- All steps show on the canvas, one under the other, so fields can be dragged between them;
  on the site only the step on show draws, with the renderer's own progress, checks and rules.
- A field can't sit inside another block (columns hold page blocks, not fields), so a field's
  place and width keep working as the renderer's grid; blocks between fields take a full row.
- Viewers get the canvas and the inspectors disabled, as with the screens.

**Finished before shipping (review and polish)**

- Inserting places by the selection: a field or block goes after the selected field or block
  in its step, into a selected step, or at the end of the last step; a field opens its
  settings with the label ready to type. Duplicating a field gives it a new id and key;
  duplicating a step copies its fields and blocks with new ids.
- ⌥↑ and ⌥↓ move across into the next or previous step at a step's edge, and move steps among
  steps. Deleting the last step is refused with a note; a form keeps one step.
- "Fix N problems" in the header selects the first field or step with one (opening the Form
  screen if needed), puts the cursor in its setting, and a flagged field reads "Needs
  attention" on the canvas. A layout the browser refuses says why above the canvas and isn't
  sent; a 400 drops `layout` from the retried save, as with screens.
- An empty step says how to fill it; a form with no questions says so in the right panel; the
  right panel's help lists the keys.
- Below 810px the panels open over the canvas from the toolbar, one at a time, selecting
  something brings its settings, Esc closes them, and the canvas starts at the phone's width.
  The panel toggles sit beside the Screens switcher so the toolbar wraps cleanly.
- Try it hides the side panels and runs the layout as it stands (rules, checks, screens and
  the send outcomes).
- A selected step's own label turns into the selection label instead of a second one over it.
- Insert's Content fields (Heading, Paragraph) note that they show and hide with rules, and
  point to Basic → Heading or Text for styled words.
- Long labels shorten in Layers; the canvas's Edit buttons name the field for screen readers.

**In production (part B, 2026-11-30)**

- Live in #96 (migration `0064_form-layout`). Server and web were deployed at 17:56Z.
- Checked as the read-only demo viewer:
  - The Newsletter signup form's Build tab opens on the canvas, with Layers showing Form, Step 1 (Email and the opt-in) and Step 2 (Name). The Form, Thank you, Error and Closed switcher sits beside it.
  - `GET /api/admin/forms/:id` returns `layout` and `publishedLayout`. Both are null on the two existing forms until someone lays them out; reads build the layout from the fields.
