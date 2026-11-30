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
