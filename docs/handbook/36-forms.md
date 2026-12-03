---
title: Forms
summary: Admin → Forms builds forms on a page-editor canvas, with steps, show/hide rules, any block between the fields and designed Thank you, Error and Closed screens, the Form block puts them on any page, the server validates and files every answer with where it came from, and each form has an inbox and results.
area: Product
order: 36
---

## What it does

An admin builds a form at Admin → Forms (`/admin/forms`). They pick a template or start blank,
add fields, split them into steps, and set rules that show or hide a field or a whole step. The
form is laid out like a page: an image, columns, text, a button or a video can sit between its
fields.
Publish puts the form live. Then, in the page editor, they insert a **Form** block and choose the
form. Visitors fill it in on the live page. Each answer lands in the form's inbox with the page,
campaign, first touch and tests the visitor came through. The form's Results tab shows how many
visitors saw it, started it and sent it.

| Tab | What it's for |
| --- | --- |
| Build | the Screens switcher (Form, Thank you, Error, Closed), each a page-editor canvas; Form holds the steps and fields, with any block between them, and the selected field's or step's settings on the right |
| Submissions | the inbox: filter, search, star, archive, mark spam, bulk actions, the detail drawer and CSV export |
| Results | views, starts, sends, conversion, where people stop between steps, each day, and sources |
| Settings | slug, button words, what happens after sending (the Thank you screen or a page), quiz mode (right answers, explanations, pass mark and tries), the daily cap and where the form is used (the form detail's `pages`: pages whose Form block shows it, then pages holding a reusable component whose draft or published main shows it, as "<page> (in <component>)", a deleted component left out; PRD 78) |
| Connect | where answers go next: email the team, Slack, an auto-reply, the newsletter and the form's webhooks, each with a test send |

The three fixed forms (signup, contact and download, see [Audience](audience)) still exist. This
page is for the forms admins build themselves.

## How it works

### The definition

A form is a definition: `{ steps, settings }`, typed and validated by `formDefinitionSchema` in
`packages/contracts/src/forms.ts`.

- **Steps** each have an `id`, an optional title and description, `fields`, and an optional
  `showIf` rule.
- **Fields** each have a short stable `id` and a `key`, which names the field's column in answers
  and the CSV. They also have a `type`, `label`, placeholder, help, `required`, `width` (`full` or
  `half`), type-specific options and an optional `showIf`.
- **Field types**: short text, email, phone, number, URL, long text, select, radio, checkboxes,
  checkbox (consent), date, rating (1–5 by default; set the range for NPS), file (see "Files"
  below), hidden (filled from a URL parameter or a fixed value), and two content items, heading
  and paragraph, that take no answer.
- **Formatted text (PRD 97 part B).** A Paragraph's text (its `label`) and a step's intro
  (`description`) are written in the compact formatted text editor (`ShortTextField`: bold,
  italic, links and lists) on the Build tab and on the form's canvas. Once edited there they're
  saved as Markdown with `format: "markdown"` (a step's `descriptionFormat`) and rendered on the
  server by `ShortText`; a form saved before keeps plain text, lines as typed, until it's edited.
  The schema refuses a `javascript:` link or the like in either (`checkShortText` in
  `packages/contracts/src/short-text.ts`), and its limit counts the words people read, so the
  Markdown a formatted field is saved as never pushes it over (the stored Markdown is capped at
  four times the limit). A form's designed screens and layout are page trees, refused the same
  way as a page (400) when a block in them has such a link.
- **Rating styles (PRD 95).** A rating's `style` (`formRatingStyles`) is `numbers` (a row of
  buttons, 0–10 or 1–5), `stars`, `faces` (always 1–5) or `thumbs` (0 down, 1 up), with
  `lowLabel` and `highLabel` under the ends. Unset, it's stars for 1 to 5 or fewer and numbers
  otherwise, as before (`ratingStyle`, `ratingRange`). Every style is a group of native radio
  inputs, so arrow keys move along it, each point has a name (`ratingPointLabel`: "9 of 10",
  "Very happy", "Thumbs up", with the end labels), and each target is at least 44px on a phone.
  The inbox, CSV and notifications show faces and thumbs by those names.
- **Other with a box (PRD 95).** A radio or checkboxes field with `other: true` gets a last
  option, `otherLabel` ("Other" by default). Picking it shows a text box (up to `formOtherMax`,
  180 characters) that takes focus, and the answer is stored as `other`, or `other:` and the
  text (`otherAnswer`, `isOtherAnswer`, `otherAnswerText`). A field with Other can't also have an
  option whose value is `other`. A rule on "equals other" matches either form, and the inbox, CSV
  and notifications show "Other: <text>".
- **Score (PRD 95).** A field's `score` (`formScoreTypes`: `nps`, `csat`, `pmf`, `thumbs`,
  `choices`, or `off`) picks the number its results show; unset, `formFieldScore` finds one from
  its settings (see "Scores" below). The Inspector's Score menu offers Auto and the ones that
  suit it (`formScoreOptions`).
- **Audience (PRD 95, part B).** A text, number, choice, rating or hidden field with
  `audience: true` saves its answer on the visitor's audience record under its key
  (`formAudienceProperty`). It's off unless turned on, so a job form's `role` stays with its
  answers; the starters' Which best describes you? and How did you hear about us? come with it
  on. The Inspector's **Remember** switch sets it; see [Audience](audience) for where it shows.
- **Rules**: `showIf` is `{ match: "all" | "any", conditions: [{ field, op, value? }] }`, with the
  ops equals, not equals, contains, is filled, is empty, greater than and less than.
  `formVisibility` works out what is showing. A hidden field is never required, and the server
  drops any value posted for it. A step hidden by a rule is skipped.
- **Limits** live in `formLimits`: 10 steps, 60 fields, 50 options and 10 conditions; 1,000
  characters for short text and 10,000 for long text.

`checkFormAnswers` is the one validator. The renderer runs it before sending and the submit route
runs it on the server, so the messages a visitor sees match what the server would say.

### Draft and live

The builder edits `forms.draft`. Autosave sends one `PATCH` 0.6 seconds after the last change,
and the header shows Saving… and then Saved. Publish copies the draft to `forms.published`
and sets the status to `live`. A live form keeps taking answers on its published version while
its draft changes. The button reads "Publish changes" until the next Publish.

A draft form can also go live with the page or overlay it's on (PRD 88, part A): the page's
Publish offers it, and the publish route's `{ forms }` runs `forms.publishWithin` inside the
page's transaction. It locks each form, makes the same checks as Publish (`goLive`: a
definition that reads, screens and a layout that read, approved case studies) and writes
`form.published` per form, so the page and its forms go live together or not at all. A
scheduled page publish is refused while a form on it is a draft (see
[Site editor](site-editor)).

The menu has Close and Reopen. A closed form shows its Closed screen in place of the fields.
Undo and redo (⌘Z, ⇧⌘Z) cover the session's edits in each canvas: the Form screen and each
designed screen keep their own. Typing in one setting counts as one step.

A field's `key` follows its label (`formFieldKey`) until the form is first published. After that
it's fixed, because changing it starts a new column in answers and exports. The inspector says
which applies.

### The Form block

The block is in the page editor's Insert tab. It's registered in `features/site/registry.ts`,
with its code in `features/site/blocks/form.tsx`. Its settings pick the form, a split, card or
plain layout and a light or dark tone. With no form chosen, it shows a picker. Plain (PRD 79,
part C) fits a narrow overlay and leaves room for its close button; see [Site editor](site-editor).

On the live site the loader prefetches the published definition (`GET /api/forms/{form}`), so the
form is in the server-rendered HTML and then hydrates. `features/forms/renderer.tsx` draws it.
The builder's preview and the template gallery use the same renderer.

The renderer styles its own controls under `.fm`. The site reset in `pages.css` skips them with
`:where(input, select, textarea):not(.fm *)`. Without that, the reset's higher specificity wiped
the form's input styles on live pages but not in the builder.

### Screens (PRD 87, part A)

A form has three screens a visitor can see instead of its fields: **Thank you** after a send,
**Error** when sending fails (network or server), and **Closed** when the form is closed or has
had its daily cap of answers. Each is a Craft.js tree, the same shape as a page's content, built
from the same blocks.

- **Storage.** `forms.screens` holds the draft screens and `forms.published_screens` the live
  ones, both `{ success?, error?, closed? }` (`formScreensSchema` in
  `packages/contracts/src/form-screens.ts`). They are separate from `draft` and `published`, so
  `formDefinitionSchema` and `checkFormAnswers` don't change and agent tools that write the
  definition can't drop a screen.
- **Defaults.** A missing screen is drawn from `defaultFormScreen(kind, settings)`, ordinary
  blocks with the form's own wording: Thank you is a tick, `successTitle`, `successMessage` and a
  "Send another" link; Error is a heading, a line, "Try again" and "Back to your answers";
  Closed is a heading and `closedMessage`. Nothing is migrated: existing forms show their old
  messages until someone designs a screen, and the first edit stores it. A form an overlay
  starter makes (PRD 95) is created with its Thank you stored already, from
  `defaultFormScreen("success", settings, { again: false })`: no Send another, since a second
  NPS from the same visitor would count twice.
- **Saving.** The screen editor sends `{ screens }` in the same autosaving `PATCH
  /api/admin/forms/{formId}` as the fields, with the same stale-save check, audited as
  `form.updated`. Publish copies `screens` to `published_screens` with the definition, and like a
  page's Publish refuses a case study its client hasn't approved (`assertStoriesApproved` on each
  screen, the same 409 message). A screen change makes the form read "Publish changes".
  Duplicate copies the draft screens.
- **A screen that can't be saved.** The browser runs `formScreenSchema` on each change before
  saving. A screen it refuses isn't sent: the screen editor says why ("…, so this change isn't
  saved") and Undo carries on. If the server still answers 400, `admin/save.ts` drops `screens`
  from the patch it keeps for the next try, so the fields and later changes still save. While a
  change is unsaved (a failed save or a refused screen) Publish is off, with "Your last change
  isn't saved", and Publish saves anything waiting before it publishes.
- **Reading stored screens.** Each stored screen is checked on its own (`screensOf` in the
  forms service). One this version can't read shows its default, the others are kept, the
  admin detail lists it in `unreadableScreens`, and its editor says so. Publish only takes the
  readable ones live.
- **What a screen can hold.** `formScreenSchema` refuses a Form block (no nesting), the site's
  nav and footer, split tests, an overlay root and more than 400 blocks, and the page content
  rules (safe links, image sources) apply. Screen links to `#form-retry`, `#form-edit` and
  `#form-reset` act on the form instead of navigating: Try again, Back to the answers and Send
  another. Each screen does only what fits it (`formScreenActionsFor`): Error has Try again and
  Back to the answers, Thank you has Send another, Closed has none. In the editor a Button's or
  link's "Link to" has "Act on the form" with that screen's actions only; a link to one the
  screen can't do says it does nothing there, and on the site it does nothing.
- **The editor.** `?screen=success|error|closed` on the Build tab opens
  `features/forms/admin/screens.tsx` (lazy): Craft's editor with the page editor's Layers and
  Insert panels, the Style panel, undo and redo, Desktop, Tablet and Phone widths, and a light or
  dark preview of the form's tone. Insert offers what suits a form's column: layout, basic,
  interactive and embed blocks, without Section, the site's section blocks or Split test (a
  screen's blocks go in its band). An image dropped on the canvas joins the band too. The canvas
  is a page at that width with the form's 600px column, so breakpoints act as on a page. Each
  screen's editor stays open (hidden) once opened, so switching screens keeps its undo. The
  right panel says what the screen is for and has Reset to default. Viewers can look but not
  change anything (the server refuses their `PATCH` with 403).
- **Colours.** The Style panel's colour fields name theme tokens and show a swatch: the site's
  palette (`features/site/kit/palette.ts`) everywhere, and in a screen the form's own tokens
  (`features/forms/tokens.ts`, "Form text", "Form accent" and so on) through `PaletteContext`.
  A token reads as its name, not `var(--fm-ink)`.
- **Try it.** The builder's Try it draws the form in a page of the preview's width (Phone gives
  it a `@container/page`, so screens take their phone styles) and runs the draft's screens.
  "Try it as", above the form, picks Sends, Send fails (the Error screen; Try again fails again
  and Back to the answers keeps them) or Closed. Nothing is sent. On a narrow canvas the
  toolbar's controls wrap under the Screens switcher rather than squeeze.
- **On the site.** `GET /api/forms/{form}` returns the published `screens` and `full` (a live
  form that has had its daily cap today). The renderer (`features/forms/renderer.tsx`) draws a
  screen with `FormScreen` (`features/forms/screen.tsx`), a read-only Craft editor with the
  page's resolver, inside the form's `.fm` tone, so the screen's layer styles are collected in
  the server render like the page's. The Form block passes `closed` when the form is closed or
  full, so the Closed screen is in the HTML. After a send or a failure, focus moves to the
  screen's first heading, scrolling it into view when it's off screen. A 409 (closed meanwhile)
  or 404 (deleted meanwhile) on send shows Closed, not Error. Error says "Something went wrong on
  our side" for a 5xx and keeps the network wording for a lost connection.
- **What a page carries for its forms' screens.** A page's response includes the media manifest
  entries for images in the published screens of the forms it shows (`siteManifest`), so a
  screen's images get `srcset` and `sizes` like the page's, and the overlays those screens'
  links open (`formScreensIn` in the pages service). The media library's "Used on" counts
  images used only in `screens` or `published_screens`.
- **Try again.** A Turnstile token is good for one send, so every send spends the token and
  starts the widget again. The Error screen draws its own Turnstile; Try again waits for its
  token ("Sending again once the check below is done") and then sends, so a check that wants a
  click shows there. If Turnstile can't load or run, sends go without a token and the server
  files them as spam rather than losing them. Each set of answers has an `attempt` id
  (`crypto.randomUUID()`, new after any change); the server stores it in the context and
  answers a repeat with the first send's result instead of storing it again. Two sends of the
  same attempt at the same instant can both store (there's no unique index).
- **Redirect.** Settings → After sending is "Show the Thank you screen" or "Go to a page". With
  a page set, the Thank you editor says visitors won't see it.
- **Routes (PRD 106).** `settings.routes` sends visitors to a page by their answers: each route is
  a rule (`formRuleSchema`, any field in the form) and an address, and `formRouteFor` picks the
  first whose rule passes, reading only answers the visitor could see. None passing, the form
  does what After sending says. Settings → After sending → By their answer edits one-condition
  routes ("If What are you building? is A shop, go to /features/store"); a longer rule set by an
  agent keeps its rule and shows as one. The builder's preview says where the answers would go.

### The Form screen (PRD 87, part B)

Build → Form is a page-editor canvas too. Its tree is the form's **layout**: the root holds one
**Step** block per step, in order, and each step holds its fields as **Field** blocks, bound to
the definition by id, with any site block between them.

- **Storage.** `forms.layout` holds the draft's layout and `forms.published_layout` the live
  one (migration `0064_form-layout.sql`), `formLayoutSchema` in
  `packages/contracts/src/form-layout.ts`. A stored step or field carries only its id; the
  definition holds the rest. `formDefinitionSchema` and `checkFormAnswers` don't change:
  answers are checked against the definition alone.
- **The definition comes from the tree.** Each edit derives the definition from the tree
  (`deriveForm`: steps in order, each step's fields in order, the draft's settings) and saves
  `{ draft, layout }` in the same autosaving `PATCH`, with the same stale-save check. The
  browser runs `formLayoutSchema` and `formLayoutIssues` first; a layout it refuses isn't
  sent, the canvas says why and Undo carries on, and `admin/save.ts` drops a refused `layout`
  like refused `screens`. A layout made while the draft has a problem waits, and goes with the
  next draft that saves, from the canvas or the Settings tab.
- **Stale copies.** The builder's saves build only on versions this tab wrote (`wroteVersion`
  in `admin/save.ts`: its saves, publish, close, reopen and rename). A newer version from
  anywhere else, such as a refetch after an agent or another tab saved, stops saving at once
  and the header offers Reload, since the canvas's tree would undo their work; the server's
  409 backs it up. The builder opens on a fresh copy: a cached one gone stale waits for its
  refetch.
- **Reconciling.** `reconcileFormLayout(layout, definition)` brings any layout in line with a
  definition, and the definition wins: a gone field loses its block, a new field appears in its
  step right after the field before it, fields fill their step's field places in the
  definition's order so the blocks between them stay put, and the steps follow the
  definition's order. A gone step's blocks are never dropped: they move to the step now in its
  place (or the last step), before or after that step's own as they stood, so a definition
  with new step ids keeps every block. It's deterministic, and a reconciled layout comes back
  unchanged. The server runs it on read, on render, on a save that sends a layout and on
  Publish. A definition written alone (the `draft_form` agent tool, the API) leaves the stored
  layout as it is; reads, Publish and the site reconcile it, so nothing is lost until someone
  edits the canvas. `draft_form` asks agents to keep step and field ids.
- **No layout yet.** A form without one gets `layoutFromDefinition` on the canvas; nothing is
  migrated. The first edit stores it. On the site, a form with no layout, or one with nothing
  between its fields, draws its fields as before.
- **Publishing.** Publish copies `layout` to `published_layout` with the definition. A layout
  change makes the form read "Publish changes" (no layout reads as the plain one, so opening a
  form changes nothing), and a case study between the fields needs its client's yes, as on a
  page. Duplicate copies the draft's layout. A stored layout this version can't read is never
  overwritten silently: the admin detail says `unreadableLayout`, the canvas opens locked on
  the fields alone with **Start a new layout** (which replaces it), Publish is disabled and
  the server refuses it (409), a definition written alone leaves it be, and Duplicate copies
  it as stored.
- **What a layout can hold.** Page blocks, but no Form block, no site section (each brings
  its own content, and EmailSignup, ConsultForm, GatedDownload, BookCall and SiteSearch their
  own `<form>`), no site parts (nav, footer) and no split tests: the contract refuses them, so
  the API does too. Up to 600 blocks around the fields; steps and fields don't count, so fields
  an agent adds never push a layout over (`formLayoutLimits`: the whole tree holds at most
  600 blocks, the root and a full form's 10 steps and 60 fields). Steps sit only at the top,
  fields only directly in a step, and neither can be hidden; a field holds nothing. The
  canvas's rules enforce the same while dragging.
- **The canvas** (`features/forms/admin/canvas.tsx`, lazy, with the form's blocks in
  `admin/blocks.tsx`). Layers (rooted at "Form", steps named Step 1, Step 2, fields by their
  label) and Insert: the form's field types (Text, Choice, Other and Content), Step, then the
  page's blocks without Section, site sections or Split test. A field from Insert, by click or
  drag, joins the definition and opens its settings. Steps show stacked, each with its
  progress, intro and buttons as visitors see them (inert), so fields can be dragged between
  steps. Selecting a field opens the field inspector, a step the step inspector, any other
  block the Style panel. Keys: ⌘D duplicates, ⌫ deletes (a form keeps one step), ⌥↑ and ⌥↓
  move (across into the next step at an edge), Esc selects the parent, ⌘Z and ⇧⌘Z. Desktop,
  Tablet and Phone widths and a light or dark preview, as on the screens. "Fix N problems"
  in the header selects the first field or step with one, and a field with one says "Needs
  attention" on the canvas. Layers marks a required field, a field or step shown by a rule,
  and one that needs attention, with an icon (`badges` on the blocks' `LayerNamer`). A drop the
  canvas refuses shows the red line and a toast saying where it goes: a field let go in
  columns or a row reads "Fields sit directly in a step; set Width to Half to pair two." (the
  help and the Width setting say the same), a block between steps or a step in a step say
  theirs. Below 810px the panels open over the canvas from the toolbar, one at a time, and
  selecting something brings its settings. Viewers see the canvas and every panel, disabled:
  Layers finds layers without dragging them, and a change that slips through stays on screen
  instead of failing to save. `FieldInspector` and `StepInspector` (`admin/inspector.tsx`)
  stand alone, to edit a form's fields from a sheet.
- **Try it** draws the form from the layout as it stands, in a page of the preview's width,
  with the panels out of the way; rules, checks and the screens run and nothing is sent.
- **On the site.** `GET /api/forms/{form}` returns the published, reconciled `layout`. The
  renderer draws a layout with blocks through a read-only Craft editor (`features/forms/
  layout.tsx`, `FormRunContext`): only the step on show, each field as the renderer's own
  question (nothing while a rule hides it), the blocks between in their places with their
  layer styles in the server render. A page's media manifest and the overlays it carries
  include the published layouts of the forms it shows, and "Used on" counts their images.

### Submitting

`POST /api/forms/{form}/submissions` takes `{ answers, elapsedMs, honeypot?, turnstileToken?,
attempt?, context }`. `{form}` is the id or the slug, so other sites and scripts can post to the slug. The
route:

1. Loads the published definition and refuses if the form isn't live.
2. Rate-limits by IP, or a signed-in quiz try by person (30 per 10 minutes, `quizTryLimit`), so
   a class behind one address isn't held back. The IP is used as a salted hash and never
   stored.
3. Runs `checkFormAnswers` and answers `400` with field errors, keyed by field id.
4. Checks for spam. Suspect answers are kept with `status = 'spam'` and a reason, and the
   visitor still sees success. The reasons:
   - the hidden honeypot field was filled;
   - the form was sent less than 1.5 seconds after it showed (`formLimits.fillMs`);
   - Turnstile failed (only when `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are set);
   - the form is over its daily cap, 500 a day by default and set in Settings.
5. Stores the answers with their context, and for real answers records the `form.submitted`
   event and calls the `forms.onSubmitted` listeners. Each hears the event and, beside it, the
   browser's visitor id (`FormSender`, for audience's properties, PRD 95 part B), which is never
   part of what destinations and webhooks send on.

Spam returns `{ ok: true, id: null }` and fires no event or listener.

A live quiz (see "Quizzes" below) is never answered like spam: it answers `401` to someone
signed out, `403` when it completes course lessons none of which is open to them or Turnstile
fails, `400` when the honeypot is filled, `409` once their tries are used and `429` past the
per-person limit, and a real answer comes back with `quiz`, its mark. Its tries skip the fill
timer and the daily cap, and the public form isn't `full` at the cap.

The context on every answer:

- the page path and title, and the referrer;
- the visit's UTM tags (`source`, `medium`, `campaign`, `term`, `content`) and ad click ids
  (`gclid`, `fbclid`, `msclkid`);
- the visitor's first touch (see [Analytics](analytics));
- locale, device and country when known;
- each running test's variant for the visitor;
- the signed-in user, if any;
- `referral`, the newsletter referral code the visit came with (`?friend=`, PRD 100 part B),
  which the newsletter destination hands to the subscribe so the friend who shared the link is
  credited once the signup confirms. Webhook payloads carry it with the rest of the context.

A form inside an overlay (PRD 79, part C) also posts `overlay`, the overlay page's id. The
server stores `context.overlay` (`{ id, title }`) only when that id is a published overlay, so
anything else is dropped. The inbox's source column adds the overlay's title, the drawer has an
Overlay row, the CSV an Overlay column, and Slack, email and webhook payloads carry it. Sending
it marks the overlay done for that visitor and counts as `overlay_converted`. The inbox shows
only one overlay's answers with `?overlay=<id>` (PRD 88, part C; `overlay` in the submissions
query, matching `context.overlay.id`), which an overlay's results page links to; a "From
<title>" chip clears it.

### Files

A `file` field takes uploads (PRD 75, part B). Its settings: `accept` (any of `image`, `pdf`,
`document`; all three when unset), `maxSize` in MB (1–25, `formLimits.defaultFileMb` = 10 when
unset) and `max`, the number of files (1–10, one when unset). `formFileRules(field)` turns these
into kinds, mime types, bytes, a count and the input's `accept`; `formFileHint` is the line under
the field.

1. **Upload.** The browser posts each file as it's picked: `POST /api/forms/{form}/files?field=&name=`
   with the raw bytes (`application/octet-stream`), rate limited at 30 per 10 minutes per IP. It
   skips the app's 1 MB body limit (`isFormUpload` in `app.ts`) and reads at most the field's
   size (`413` past it). Uploads are read into memory, so all of them together may hold at most
   200 MB at once (each reserves its declared size, or the field's limit); past that the route
   answers `503` "Lots of files are uploading right now". The form must be live and the field must be a file field. `sniffFormFile`
   decides the type from the bytes: images by their magic numbers (HEIC by its `ftyp` brand),
   PDF, and Office files by the zip's `[Content_Types].xml` and main part. Office files with
   macros are refused: a macro part's name in the zip (`vbaProject`, `macrosheet`…), or a macro
   content type in the inflated `[Content_Types].xml` (`macros()` in `files.ts`).
   The name is cleaned and its extension forced to the sniffed
   type. The object goes to the media bucket at `forms/<id>/<rev>/original.<ext>` and a
   `form_files` row records it, unclaimed (`submission_id` null). The answer is the row's id.
2. **Send.** The answer is a list of ids. `checkFormAnswers` checks their shape and count. The
   service then checks each id is this form's and this field's, unclaimed and under a day old
   (`formLimits.unclaimedHours`), rewrites the answer to `"<id>/<name>"` strings, and claims the
   rows in the same transaction as the insert. A claim that loses a race rolls the insert back
   and answers with a field error ("This file was just sent. Upload it again."). The claim also
   requires the row to be under a day old, so it can't take a row the sweep is deleting. Spam
   from a bot (the hidden field, or sent too fast) doesn't claim its files: the sweep takes them.
   Other spam (Turnstile, the daily cap) keeps them, as an admin may mark it not spam.
3. **Read.** Stored answers keep `"<id>/<name>"`, so `formatFormValue`, emails, Slack and the
   inbox list name files without a lookup (`fileAnswers` parses them). Admins download through
   `GET /api/admin/forms/{formId}/files/{fileId}` (`?inline=1` shows JPEG, PNG, WebP and GIF in
   the browser; everything else downloads). Viewers get `403`: they see names, not files. The
   CSV cell is `name (admin link)`. Webhooks get `fields[].files` with a signed link
   (`/api/forms/files/{id}?exp=&sig=`, HMAC over the id and expiry with `BETTER_AUTH_SECRET`,
   7 days, `formLimits.fileLinkDays`). The stored event has `url: null`: viewers can read the
   delivery log, so links are signed as each delivery is sent (`beforeSend` on `createWebhooks`,
   `signFileLinks` in `files.ts`), which also gives retries and redeliveries a fresh week.
   Downloads send `Cache-Control: private, no-store`,
   `nosniff` and a sandboxing CSP.
4. **Delete.** Deleting answers (bulk delete) or the form deletes their rows, then their objects.
   An hourly sweep in `index.ts` deletes rows without a submission once they're a day old (never
   sent, or left when a submission went another way), in batches of 500 until none are left; each
   delete re-checks the row is still unclaimed. Editing an answer by hand keeps its files: the
   answer editor shows them read-only.

Without storage set up (`MEDIA_*` vars, see [Media](media)) the upload route answers `503` and
the field shows "This form can't take files right now" against the file. Deletes then leave the
rows (they lose their submission as it goes) and the sweep waits, so the objects are removed once
storage is back.

### Inbox

Submissions (`?tab=submissions`) lists `form_submissions` newest first.

- **Filters**, each with a count: Inbox (new and read), Starred, New, Archived, Spam, All. A date
  range (any time, or the last 7, 30 or 90 days) and a search across the answers. Filter, range,
  search, page, the overlay it was sent from (`?overlay=`) and the open answer are in the URL.
- **Columns**: the first three answer fields, the source (campaign, referrer or "Direct") and when
  it arrived. New answers are bold with a dot.
- **Keyboard**: `j`/`k` move, `x` selects, `s` stars, `e` archives (or restores) and moves on,
  `u` marks unread, `/` searches and Esc closes.
- **The drawer** has every answer formatted for its type, then "Where they came from", and the
  spam reason for spam. Opening an answer marks it read and refreshes the counts.
- **Bulk actions**: mark read or unread, star, archive, spam or not spam, and delete, which asks
  first.
- **Add by hand** (the Add button) files a lead from a call or an email:
  `POST /admin/forms/{formId}/submissions` with `{ answers }`. **Edit answers** in the drawer
  corrects one: `PATCH /admin/forms/{formId}/submissions/{submissionId}`. Both show every answer
  field, hidden ones included, whatever the rules say. Both check with `checkAdminAnswers`: no
  field is required, but each filled answer must be valid for its type, and at least one must be
  filled. The editor (`admin/answer-editor.tsx`) runs the same check before sending.
  - An added answer is stored as read with `context.addedBy` and no visit context. It fires no
    event and no `forms.onSubmitted` listener, and Results leave it out, so it can't inflate
    conversion or sources.
  - An edit keeps answers for keys no longer in the form, sets `context.editedBy`, and refreshes
    the search columns. The drawer shows "Added by" and "Edited" rows.
- **Export** downloads the filtered set as CSV
  (`GET /admin/forms/{formId}/submissions/export`), up to 10,000 rows. It has one column per field
  key, then the context columns.

The forms list shows each form's new count. Tick forms (or the header box for all) to close the
live ones, reopen the closed ones, duplicate them as drafts or delete them; Esc clears the pick.
Each row's menu has Rename, Duplicate, Close or Reopen, and Delete. The admin sidebar has a Forms
entry.

### Connect (destinations)

The Connect tab (PRD 74) sets where a form's answers go after they land in the inbox. There are
two kinds of thing to connect, kept in different places:

- **Destinations** (`form_destinations`, one row per step, up to 10 per form), with a `config`
  jsonb whose `kind` is one of:
  - `email`: every admin's address at send time (`admins`) and/or up to 10 addresses (`to`),
    with a subject. Reply-to is the answer's email. Sent as the `formNotification` email
    (`packages/emails/src/templates/form-notification.tsx`, see [Email](email)).
  - `slack`: the Admin → Alerts channel (`channel: "alerts"`) or the form's own incoming
    webhook (`"own"`, with `url`). The URL is never returned whole; the DTO has `urlHint`.
  - `reply`: a subject and body to the answer's email. At most one per address per form per
    hour (`replyWindowMinutes`). Sent as the `formReply` email (`form-reply.tsx`). The body is written in
    the compact formatted text editor, and merge tags go in at its cursor. Once formatted it has
    `format: "markdown"` and is sent twice over (PRD 97 part B): `body` as plain words (links as
    "words (address)") and `html` as email-safe HTML (`markdownEmailHtml`: paragraphs, lists,
    bold, italic, code and links with inline styles, site paths made absolute, unsafe links as
    their words). Merge tags are filled in the words, escaped, so an answer never becomes markup,
    and in a link's address with each answer URL-encoded (`fillFormAddress`; tags written
    `%7B%7B…%7D%7D` count), so an answer is only ever part of the address: `{{website}}`
    answered `javascript:…` isn't a scheme, and that link keeps only its words. The text version
    names only the addresses its HTML links. A reply template shows `html` where it has it; a
    plain reply sends no `html`.
  - `newsletter`: the key of a checkbox field. A ticked box calls audience's `subscribe`, which
    sends the double opt-in; an unticked one is skipped.
  - `download` (PRD 95): a download's `slug` from Admin → Audience → Downloads. Audience's
    `sendDownload` emails the answer's address the download's link, through the same
    `download` email and `download_requests` row as the Gated download block
    (source `form:<slug>`); an answer with no email, or a download deleted since, is skipped. Its
    test checks the download exists and the email is set up, without emailing anyone. The
    `slug` is empty when a starter made the step (below): `unchosenDownloads` finds those forms,
    and `publish` and `publishWithin` refuse them with 409 until one is chosen, since their
    thank-you says the link is on its way.
  Subjects and the reply body take merge tags, filled by `fillFormTemplate`: `{{form}}` and
  `{{<field key>}}`, formatted as people read them. An unknown key becomes empty.
- **Webhooks** are ordinary outbound webhook endpoints (see [Outbound webhooks](webhooks))
  subscribed to `form.submitted`, with `form_ids`. An endpoint added from Connect hears that form
  only; one added in Admin → Integrations can hear every form (`formIds: []`) or a list. Connect
  shows every endpoint that hears the form, with its scope.

**When it fires.** `announce` in `forms/service.ts` runs the `onSubmitted` listeners for a
visitor's non-spam answer. `destinations.onSubmitted` writes one `form_deliveries` row per enabled
destination (unique on destination and submission, so it can't double up) and kicks the worker;
webhooks' `formSubmitted` emits `form.submitted` keyed `form.submitted:<submissionId>`. Spam is
never announced. Restoring an answer the spam check caught (`spamReason` set) announces it once:
the restore claims it by setting `context.restoredAt` in the same UPDATE, so two quick restores
send it once. An admin's own spam flag never had a `spamReason`, so restoring it sends nothing
(it went out when it arrived). Answers added or edited by hand (`source = "admin"`) never fire.

**The worker.** `destinations.kick()` runs on submit, after a retry, and every 60 seconds
(`index.ts`). A run claims up to 25 due deliveries with `FOR UPDATE SKIP LOCKED`, a random
`claim_token` and a 2-minute lease, and writes the result back only with that token, like the
webhook outbox. Each kind's `send` returns `sent`, `failed` (retried after 1, 5, 30 and 120
minutes, 5 tries in all) or `skipped` with a reason people can read ("Didn't tick the box",
"No alerts channel yet", "Already replied to this address in the last hour"). A destination that's
deleted or turned off before its delivery runs is skipped. Each destination keeps its
`last_status`, `last_error` and `last_at` for the Connect list.

**Tests and samples.** Send a test runs a destination now with the form's latest real answer, or
made-up values when it has none (`sampleFor`; nothing is stored in `form_deliveries`), and returns
the outcome. A test auto-reply goes to the admin who sent it, not the person who answered. Send a sample
POSTs a `form.submitted` with `data.test: true` to one webhook; real deliveries carry
`test: false`.

**Sent to.** The inbox drawer lists `GET …/submissions/{id}/deliveries`: the form's destination
deliveries and the webhook deliveries for that submission's event key, merged and labelled.
Failed or skipped destination deliveries have Retry (`…/deliveries/{deliveryId}/retry`), which
claims the delivery and makes one attempt in the request; a failure then follows the usual retry
schedule. Webhook deliveries are redelivered from their log in Admin → Integrations. An email
step that reaches some recipients and not others counts as sent and names who missed it, so a
retry never sends anyone a second copy. The list polls
every 3 seconds while something is still sending.

**Starters' steps.** An overlay starter whose form promises an email (PRD 95) declares the
destinations that make it true (`destinations` in its entry in `overlay-starters/`, read by
`overlayStarterDestinations`): the newsletter, double opt-in and the starters with a consent box
(`toNewsletter`), and a download for the lead magnet, the content upgrade and the two-step opt-in
(`toDownload`, slug empty). `overlays.create` adds them to the new form; the demo's sample
overlays add theirs too. A form chosen instead of a new one is left as it is.

**Setup.** `GET …/connect` returns the destinations, the webhooks and `setup` (whether email,
auto-replies, the newsletter, the download email and the alerts channel are configured; the four
emails are on together once email is set up), so the tab can warn
before an admin adds a step that would only be skipped. Viewers get webhook addresses masked and
no controls that change anything.

**Sandbox forms (PRD 106).** A definition whose `settings.sandbox` is true is for trying forms out,
like the marketing site's "Try it here" form. Its answers are stored in its own inbox like any
form's, but `announce` in `modules/forms/service.ts` stops there: no `form.submitted` event (so a
try never counts as a conversion or an experiment's goal), and no listener hears of them, so no
destination (the newsletter's included, which is how answers reach the audience), webhook or hook
does. The browser doesn't note a try for After a form either (`noteFormSent`). The Connect tab
says so on a sandbox form. A sandbox always keeps only its answers (below). Ask nothing personal
in one: the read-only demo account can read its inbox. There's no switch for it in the builder;
the site template's showcase form sets it (`template_form_try_it`, see [Site editor](site-editor)).

**Keep only its answers (PRD 106).** Settings → Keep only its answers (`settings.answersOnly`)
stores each answer with what the form asked and the page it was sent from, and nothing about who
sent it: no account or email, visitor id, campaign or click ids, referrer, locale, device or
country (`formKeepsAnswersOnly`; `context` and the submit in `modules/forms/service.ts`). A
sandbox always does, and a quiz never can, as it counts each person's tries. The site template's
showcase forms all keep only their answers, as anyone in the read-only demo can read their
inboxes; an email the form itself asks for (the launch checklist's) is still kept, as an answer.

### Results

`GET /admin/forms/{formId}/results?days=7|30|90` counts distinct visitors from the analytics
events the block sends: `form_viewed` (once per form per page view, when it scrolls into sight),
`form_started` (the first answer typed or picked) and `form_step_completed`. It also counts
non-spam answers, leaving out those an admin added by hand. A closed (or full) form still sends
`form_viewed`, with `closed: true`: those count in views and as `closedViews`, which the Saw it
tile shows as "N while it was closed".

Conversion is `sentAfterView / views` and Finished is `sentAfterStart / starts`. `sentAfterView`
counts visitors who sent the form *and* were seen viewing it in the window. That way an answer
posted by a script or an admin, which has no view, can't push the rate over 100%. The last step
of "Where people stop" uses `sentAfterStart` for the same reason.

The analytics endpoint drops events from bots, signed-in admins and impersonated sessions (see
[Analytics](analytics)). So views and starts stay at zero while you test signed in as an admin.
Test signed out, or in a private window.

### Scores (PRD 95)

`GET /admin/forms/{formId}/scores?days=7|30|90[&overlay=<id>]` (`forms.scores`,
`computeFormScores` in `packages/contracts/src/form-scores.ts`) reads the newest
`formScoreLimit` (5,000) non-spam answers in the window, leaving out those an admin added by
hand, and returns `submissions` (how many it read), `total` (how many there are, counted only
when it hit the limit) and a score for each question that has one (`formScoresSchema`). When
`total` is bigger, the Results tab says the scores come from the newest 5,000 of them. An answer
outside the question's scale (`ratingRange`), sent before its range or style changed, is left
out of the score and counted as `outside`, which the card names:

- **NPS** for a 0–10 rating: promoters (9–10), passives (7–8) and detractors (0–6), the score
  (% promoters minus % detractors, -100 to 100, rounded half away from zero so -12.5 is -13 and
  12.5 is 13, `npsOf`) and the score week by week (`weekOf`,
  Monday-based, UTC);
- **CSAT** for faces or a 1–5 rating: % satisfied (4–5), the average and the split;
- **PMF** for a choice whose options say "very" and "not disappointed": % very disappointed,
  against `pmfBenchmark` (40%);
- **Thumbs**: % thumbs up, and by page (`context.page`);
- **Choices**: each option's share, Other's texts listed. "How did you hear about us?" (a
  choice keyed `heard_from`, `formAsksWhereFrom`, part B) also has `tracked`: each answer beside
  the sources tracked for those visits (`overlaySourceOf` on the submission's landing referrer
  and UTM tags: search, social, email, another site or direct), how many came direct (where what
  they said is the only record), and how many had no visit to read (a form that keeps only its
  answers).

Each score carries its follow-ups (`formFollowUps`): the text questions whose `showIf` depends on
it ("What would make it a 10?"), their answers grouped by the scored answer (up to
`formScoreQuotes`, 20, per group, newest first). The form's Results tab shows the cards
(`FormScoresSection` in `features/forms/admin/scores.tsx`), and an overlay's results page shows
the same for the answers sent from it (`overlay=<id>`, matching `context.overlay.id`).

### Quizzes (PRD 99, part B1)

Settings → Quiz turns a form into a quiz (`QuizSettingsCard` in `features/forms/admin/quiz.tsx`).
Each radio, select, checkboxes, short text or number question can have its right answers and an
explanation, and the form has a pass mark (percent) and a number of tries (blank for any). The
quiz is `formQuizSchema` in `packages/contracts/src/form-quiz.ts` (`{ enabled, passMark,
attempts, answers }`, answers by field id). It's saved with the draft in `forms.quiz`, kept out
of the definition, and Publish copies it to `forms.published_quiz` with the fields.

The answers never leave the server before a try is scored. The public form
(`GET /api/forms/{form}`) carries `quiz: { passMark, attempts, questions }` and nothing else.
`GET /api/forms/{form}/quiz` (`private, no-store`) tells the signed-in person where they stand:
their tries, tries left, best score and whether they've passed.

A form is a live quiz only when it's live, in quiz mode where it's published, and has at least
one question with its right answer set (`scorableQuiz`, `liveQuizOf`); a form in quiz mode with
nothing to score is an ordinary form. A quiz is taken signed in, so tries count per person.
The submit route scores every question that has a right answer set (`scoreQuiz`): one a show-if
rule hid comes back unanswered and counts as wrong, so steering the rules can't raise a score.
A choice is right if it's one of the right answers, a checkboxes question only with exactly the
right set, text ignores case and spacing, and a number compares as a number. Questions without
an answer set aren't scored. Each try is a row in `form_quiz_attempts` (score, passed and the
mark), written under a lock per person and form, so two tries at once can't both take the last
one. The try count is per form, so a form used by two courses shares one count. The answer carries the
mark (`quizResultSchema`): the score, each question right or wrong with its explanation, and the
right answer only once they've passed or have no tries left (`withheldAnswers`), so a retake
can't be copied. Sending the same `attempt` again returns the same mark. The renderer shows it
in place of the Thank you screen (`QuizResultView` in `features/forms/quiz-result.tsx`), with
Retake while tries remain. A refused try (any 4xx but 404) shows its reason above the button,
answers kept, and an answer without a mark says the try wasn't counted; neither shows Thank
you. Listeners registered with `forms.onQuizScored` hear each scored try: courses complete a
lesson on a pass (see [Courses](courses)). Courses also gate a quiz that completes their
lessons (`forms.gateQuizzes`): the public form and its submit answer `403` to anyone none of
those lessons is open to, with `private, no-store` on the form.

### Tests

`form.submitted` is in the analytics registry with `goalFilter: "form"`. An experiment's goal
builder offers "Submitted a form" with a picker for any form or one form, so "submitted form X"
counts a conversion for the visitor's variant. See [Experiments](experiments).

## Where it lives

- Contract: `packages/contracts/src/forms.ts`, holding the schemas, rules, `checkFormAnswers`,
  `formatFormValue`, templates and the admin DTOs. Screens: `packages/contracts/src/form-screens.ts`
  (kinds, labels, the form actions, `formScreenSchema`, the defaults). Layout:
  `packages/contracts/src/form-layout.ts` (`formLayoutSchema`, `formLayoutIssues`,
  `layoutFromDefinition`, `reconcileFormLayout`, `inflateFormLayout`, `deriveForm`).
- Database: `packages/db/src/schema/forms.ts`.
  - `forms` holds the slug, name, status, `draft`, `published`, `screens`, `published_screens`,
    `layout`, `published_layout` and `publishedAt`. The screens columns are in migration
    `0062_form-screens.sql`, the layout ones in `0064_form-layout.sql`.
  - `form_submissions` holds `data` jsonb, `context` jsonb, status, starred, `email` for search,
    the spam reason and when it was created.
  - Migration `0043_form-builder.sql`.
  - `form_destinations` and `form_deliveries` (PRD 74), plus `webhook_endpoints.form_ids`, in
    migration `0045_form-destinations.sql`.
  - `form_files` (PRD 75, part B): id, form, submission (null until sent), field key, name,
    mime, size, storage key. Migration `0048_form-files.sql`.
  - Quizzes (PRD 99, part B1): `forms.quiz` and `forms.published_quiz`, and
    `form_quiz_attempts` (form, person, submission, score, passed, the mark). Migration
    `0077_courses-run-themselves.sql`.
- Quizzes: `packages/contracts/src/form-quiz.ts` (`formQuizSchema`, `publicQuizSchema`,
  `quizResultSchema`, `quizStandingSchema`, `quizQuestions`, `scoreQuiz`, `withheldAnswers`),
  `forms.quizStanding` and `forms.onQuizScored` in the service, `features/forms/admin/quiz.tsx`
  (Settings → Quiz) and `features/forms/quiz-result.tsx` (the mark and the line above a quiz).
- Scores (PRD 95): `packages/contracts/src/form-scores.ts` (`formScoreOptions`,
  `formFieldScore`, `formFollowUps`, `computeFormScores`, `npsOf`, `formScoresSchema`), the
  rating styles and Other in `forms.ts`, `forms.scores` in the service, and
  `features/forms/admin/scores.tsx` (`FormScoresSection`, also on an overlay's results page).
- Destinations contract: `packages/contracts/src/form-destinations.ts` (kinds, limits, config
  schemas, DTOs, `fillFormTemplate`, `formAnswerLines`).
- Server: `apps/server/src/modules/forms/`. `routes.ts` holds the public definition and submit
  routes, plus the admin routes behind `requireAdmin`. `service.ts` holds CRUD, publish, submit,
  inbox, export, results and `onSubmitted`. `destinations.ts` holds the destinations, their
  worker and the Sent to list; `destination-routes.ts` holds the Connect routes. `files.ts`
  holds uploads: sniffing, storing, claiming, downloads, signed links and the sweep.
- Web, in `apps/web/src/features/forms/`:
  - `renderer.tsx` and `forms.css`; `screen.tsx`, a designed screen on the site; `layout.tsx`,
    a form's layout on the site;
  - `api.ts`, the query options;
  - `search.ts`, the URL state;
  - `admin/`: list, new (template gallery), form (the full-screen editor shell), inspector
    (`FieldInspector`, `StepInspector`), draft and save, `save-state.tsx` (the save state in
    the toolbar), submissions, results and settings, `connect.tsx` (the Connect tab),
    `sent-to.tsx` (the drawer's Sent to list), `file-answers.tsx` (a file answer's links),
    `screens.tsx` (the screen editor), `screen-switcher.tsx`, `canvas.tsx` and `blocks.tsx`
    (the Form screen's canvas and its Step and Field blocks), `fields-sheet.tsx` (a form's
    Form screen in a sheet over the page editor, for a Form block's Edit fields) and
    `form-fields.tsx` (`useFormFields`, the sheet's one use of the canvas and its saving);
  - `file-field.tsx`, the upload control (XHR for progress; the builder's preview fakes the
    upload).
- Site block: `apps/web/src/features/site/blocks/form.tsx`, plus its field, `FormPlace` in
  `features/editor/form-place.tsx` (PRD 88): a picker with each form's status and question count
  (`fields` on the summary, from `formQuestionCount`), New form (the Email only template, named
  after the page or overlay, chosen at once), Edit fields, and the On the canvas switcher, which
  shows the block's Thank you, Error or Closed screen in the editor only (`site/kit/form-screen.ts`).
- Routes: `/admin/forms` and `/admin/forms/new` sit inside the admin shell. `/admin/forms/$formId`
  is full-screen, like the page editor, with its own `TooltipProvider`.
- Audit: the `form.*` actions in `modules/audit/actions.ts`.

## Change it

- **A new field type**: add it to `formFieldTypes` and `formFieldTypeInfo`. Handle it in
  `checkFormAnswers`, `formatFormValue`, the renderer and the inspector. Add a unit test in
  `apps/server/tests/unit/forms.test.ts`.
- **A new template**: add a definition to `formTemplates`. The gallery renders it from the
  contract.
- **A new destination kind**: add it to `formDestinationKinds`, `formDestinationInfo` and the
  config union in `form-destinations.ts`. Add its `send` (and sample) in `destinations.ts`, its
  form in `connect.tsx` and its icon in `destinationIcons`, and cover it in
  `form-destinations.test.ts`. Return `skipped` with a reason for anything that isn't a fault.
- **Something else that reacts to an answer**: register a listener with `forms.onSubmitted` in
  `app.ts`. Don't add work to the submit route itself.
- **A new rule op**: add it to `formRuleOps`, `formRuleOpLabels` and `ruleHolds`, and to
  `formRuleOpTakesValue` if it needs a value.
- **A new form action for screens**: add its `#form-…` href to `formScreenActions` and its words
  to `formScreenActionLabels`, then handle it in the renderer's `act`.
- **A change to a default screen**: edit `defaultFormScreen`. Forms that never designed that
  screen pick it up at once; designed ones keep theirs.

## Rules

- The server validates every answer against the published definition. Never trust the client's
  checks.
- A quiz is scored on the server alone. Its right answers stay out of the definition and every
  public answer, and a mark shows them only after a pass or the last try.
- Hidden fields' values are dropped on the server, not just hidden in the browser.
- Spam is kept and filed, never thrown away, and the visitor always sees success.
- Never store the raw IP.
- Admin routes check the user's role on the server (`requireAdmin`). Every admin write is audited.
- Once a form is published, a field's key only changes when an admin changes it.
- Screens never change the definition: answers validate against the published definition alone.
  A screen never holds a Form block, the nav or footer, or a split test.
- The layout never decides what a form asks: the definition does, and the layout is reconciled
  to it. The canvas derives the definition from the tree; nothing else writes the layout, and
  nothing overwrites one that can't be read without someone choosing to.
- Destinations never send on the request path: queue a `form_deliveries` row and kick the worker.
- Spam and answers added by hand are never sent anywhere. A restored spam answer goes once.
- Visitors' files are never public: admins open them through the admin route, webhooks through
  a signed link that expires. Trust the sniffed type, never the name or the browser's type.
- Never return a Slack or webhook URL whole except to admins on create; never put one in the
  audit log. Webhook secrets are shown once.

## Check it

- `pnpm --filter @repo/server test -- forms` runs the contract unit tests and the integration
  test. The integration test (with `TEST_DATABASE_URL`) covers create, publish, submit,
  validation, honeypot spam, the inbox, adding and editing by hand, CSV and results.
- `apps/server/tests/integration/form-destinations.test.ts` (with `TEST_DATABASE_URL` and a
  local receiver) covers every kind sending, skipping and retrying, the reply window, consent,
  tests and samples, signed form webhooks scoped to forms, spam never sending, restore sending
  once, hand-added answers never sending, Sent to and Retry, viewers and the audit entries.
- `apps/server/tests/integration/form-files.test.ts` (with `TEST_DATABASE_URL`): uploads
  refused for type, size, emptiness, macros and drafts; names cleaned; sending, reuse and
  expiry; downloads for admins only; signed links; webhook payloads; edits keeping files; bulk
  delete, form delete and the sweep removing them.
- `apps/web/tests/e2e/form-files.spec.ts`: the upload control (refusals, progress, sending
  waits, remove and replace), the inbox links, a viewer's view and the builder's settings.
- `apps/web/tests/e2e/form-destinations.spec.ts`: the Connect tab, the drawer's Sent to and a
  viewer's read-only view, with the API stubbed.
- `apps/server/tests/unit/form-screens.test.ts` (defaults, refusals, actions) and
  `apps/server/tests/integration/form-screens.test.ts` (with `TEST_DATABASE_URL`): saving
  screens to the draft only, stale saves, refusals, viewers, the audit row, publish copying
  them, duplicate, and Closed for the daily cap and a closed form; then Publish refusing an
  unapproved case study, a screen-only image in "Used on" and in a page's media, the overlay a
  screen links carried by the page, a repeated attempt stored once, closed views in Results,
  and one unreadable stored screen keeping the others.
- `apps/web/tests/ssr-form-screens.test.tsx`: a closed or full form's Closed screen in the
  server render with its styles and a library image's srcset; an open form's fields.
- `apps/server/tests/unit/form-layout.test.ts` (the schema's refusals, reconciling, deriving)
  and `apps/server/tests/integration/form-layout.test.ts` (with `TEST_DATABASE_URL`): a layout
  saving with its draft only, stale saves, refusals (site sections too), viewers, the audit
  row, Publish and the list's "Publish changes", answers still checked against the definition,
  a definition written alone (and by `draft_form` with new step ids) leaving the stored layout
  be and keeping every block, an unreadable layout kept, refused by Publish and replaced, and
  duplicate.
- `apps/web/tests/ssr-form-layout.test.tsx`: blocks between the fields in the server render in
  their places with their styles, only the first step, and a form with no layout as before.
- `apps/web/tests/e2e/form-canvas.spec.ts` (desktop and phone): a block inserted between two
  fields, a field added from Insert and deleted and undone, each save carrying the draft and
  its layout; a viewer's read-only canvas (Layers' marks, no dragging, every panel disabled); a
  version from elsewhere stopping saves with Reload; a field let go in columns refused with
  its toast; a visitor meeting the blocks in place and sending.
- `apps/web/tests/form-renderer.test.tsx` (stubbed Turnstile and API): Try again waiting for a
  fresh token with the same attempt, a new attempt after an edit, a 404 showing Closed, a link
  a screen can't act on, and closed views.
- `apps/web/tests/e2e/form-screens.spec.ts`: designing Thank you in the Build tab (Enter, the
  per-screen actions, Insert, undo across screens), a refused save holding Publish back, Try
  it's outcomes, and a visitor's designed Thank you, Error with Try again (with a stubbed
  Turnstile) and Back to your answers, Closed, and a deleted form.
- By hand:
  1. Create a form from the Contact template and publish it.
  2. Put a Form block on a page and publish the page.
  3. Signed out, open the page, send it empty (errors under fields), then send it filled in.
  4. Check the answer arrives as new with its source, the Results tab counts the view, the start
     and the send, and the CSV has a column per field.
  5. Build → Thank you: change the heading, publish, send again and see the new heading. Stop
     the API and send to see Error; start it and Try again. Close the form to see Closed.
  6. Build → Form: select a field, Insert → Image, then a Row with two Texts; drag a field into
     the next step; publish and see them in place on the page, at desktop and phone widths.
