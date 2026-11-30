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

(Filled in after shipping.)
