---
title: Forms
summary: Admin → Forms builds forms with steps and show/hide rules, the Form block puts them on any page, the server validates and files every answer with where it came from, and each form has an inbox and results.
area: Product
order: 36
---

## What it does

An admin builds a form at Admin → Forms (`/admin/forms`). They pick a template or start blank,
add fields, split them into steps, and set rules that show or hide a field or a whole step.
Publish puts the form live. Then, in the page editor, they insert a **Form** block and choose the
form. Visitors fill it in on the live page. Each answer lands in the form's inbox with the page,
campaign, first touch and tests the visitor came through. The form's Results tab shows how many
visitors saw it, started it and sent it.

| Tab | What it's for |
| --- | --- |
| Build | the outline of steps and fields, a live preview to click on, and the inspector for the selected field or step |
| Submissions | the inbox: filter, search, star, archive, mark spam, bulk actions, the detail drawer and CSV export |
| Results | views, starts, sends, conversion, where people stop between steps, each day, and sources |
| Settings | slug, button words, what happens after sending, the daily cap, the closed message and where the form is used |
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

The menu has Close and Reopen. A closed form shows its closed message in place of the fields.
Undo and redo (⌘Z, ⇧⌘Z) cover the session's edits; typing in one field counts as one step.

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

### Submitting

`POST /api/forms/{form}/submissions` takes `{ answers, elapsedMs, honeypot?, turnstileToken?,
context }`. `{form}` is the id or the slug, so other sites and scripts can post to the slug. The
route:

1. Rate-limits by IP. The IP is used as a salted hash and never stored.
2. Loads the published definition and refuses if the form isn't live.
3. Runs `checkFormAnswers` and answers `400` with field errors, keyed by field id.
4. Checks for spam. Suspect answers are kept with `status = 'spam'` and a reason, and the
   visitor still sees success. The reasons:
   - the hidden honeypot field was filled;
   - the form was sent less than 1.5 seconds after it showed (`formLimits.fillMs`);
   - Turnstile failed (only when `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are set);
   - the form is over its daily cap, 500 a day by default and set in Settings.
5. Stores the answers with their context, and for real answers records the `form.submitted`
   event and calls the `forms.onSubmitted` listeners.

Spam returns `{ ok: true, id: null }` and fires no event or listener.

The context on every answer:

- the page path and title, and the referrer;
- the visit's UTM tags (`source`, `medium`, `campaign`, `term`, `content`) and ad click ids
  (`gclid`, `fbclid`, `msclkid`);
- the visitor's first touch (see [Analytics](analytics));
- locale, device and country when known;
- each running test's variant for the visitor;
- the signed-in user, if any.

A form inside an overlay (PRD 79, part C) also posts `overlay`, the overlay page's id. The
server stores `context.overlay` (`{ id, title }`) only when that id is a published overlay, so
anything else is dropped. The inbox's source column adds the overlay's title, the drawer has an
Overlay row, the CSV an Overlay column, and Slack, email and webhook payloads carry it. Sending
it marks the overlay done for that visitor and counts as `overlay_converted`.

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
  search, page and the open answer are in the URL.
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
    with a subject. Reply-to is the answer's email. Uses `LOOPS_FORM_NOTIFICATION_TEMPLATE_ID`,
    or the notice template when that's unset.
  - `slack`: the Admin → Alerts channel (`channel: "alerts"`) or the form's own incoming
    webhook (`"own"`, with `url`). The URL is never returned whole; the DTO has `urlHint`.
  - `reply`: a subject and body to the answer's email. At most one per address per form per
    hour (`replyWindowMinutes`). Needs `LOOPS_FORM_REPLY_TEMPLATE_ID`.
  - `newsletter`: the key of a checkbox field. A ticked box calls audience's `subscribe`, which
    sends the double opt-in; an unticked one is skipped.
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

**Setup.** `GET …/connect` returns the destinations, the webhooks and `setup` (whether email,
the reply template, the newsletter and the alerts channel are configured), so the tab can warn
before an admin adds a step that would only be skipped. Viewers get webhook addresses masked and
no controls that change anything.

### Results

`GET /admin/forms/{formId}/results?days=7|30|90` counts distinct visitors from the analytics
events the block sends: `form_viewed` (once per form per page view, when it scrolls into sight),
`form_started` (the first answer typed or picked) and `form_step_completed`. It also counts
non-spam answers, leaving out those an admin added by hand.

Conversion is `sentAfterView / views` and Finished is `sentAfterStart / starts`. `sentAfterView`
counts visitors who sent the form *and* were seen viewing it in the window. That way an answer
posted by a script or an admin, which has no view, can't push the rate over 100%. The last step
of "Where people stop" uses `sentAfterStart` for the same reason.

The analytics endpoint drops events from bots, signed-in admins and impersonated sessions (see
[Analytics](analytics)). So views and starts stay at zero while you test signed in as an admin.
Test signed out, or in a private window.

### Tests

`form.submitted` is in the analytics registry with `goalFilter: "form"`. An experiment's goal
builder offers "Submitted a form" with a picker for any form or one form, so "submitted form X"
counts a conversion for the visitor's variant. See [Experiments](experiments).

## Where it lives

- Contract: `packages/contracts/src/forms.ts`, holding the schemas, rules, `checkFormAnswers`,
  `formatFormValue`, templates and the admin DTOs.
- Database: `packages/db/src/schema/forms.ts`.
  - `forms` holds the slug, name, status, `draft`, `published` and `publishedAt`.
  - `form_submissions` holds `data` jsonb, `context` jsonb, status, starred, `email` for search,
    the spam reason and when it was created.
  - Migration `0043_form-builder.sql`.
  - `form_destinations` and `form_deliveries` (PRD 74), plus `webhook_endpoints.form_ids`, in
    migration `0045_form-destinations.sql`.
  - `form_files` (PRD 75, part B): id, form, submission (null until sent), field key, name,
    mime, size, storage key. Migration `0048_form-files.sql`.
- Destinations contract: `packages/contracts/src/form-destinations.ts` (kinds, limits, config
  schemas, DTOs, `fillFormTemplate`, `formAnswerLines`).
- Server: `apps/server/src/modules/forms/`. `routes.ts` holds the public definition and submit
  routes, plus the admin routes behind `requireAdmin`. `service.ts` holds CRUD, publish, submit,
  inbox, export, results and `onSubmitted`. `destinations.ts` holds the destinations, their
  worker and the Sent to list; `destination-routes.ts` holds the Connect routes. `files.ts`
  holds uploads: sniffing, storing, claiming, downloads, signed links and the sweep.
- Web, in `apps/web/src/features/forms/`:
  - `renderer.tsx` and `forms.css`;
  - `api.ts`, the query options;
  - `search.ts`, the URL state;
  - `admin/`: list, new (template gallery), form (the full-screen editor shell), builder,
    inspector, draft and save, submissions, results and settings, `connect.tsx` (the Connect
    tab), `sent-to.tsx` (the drawer's Sent to list) and `file-answers.tsx` (a file answer's
    links);
  - `file-field.tsx`, the upload control (XHR for progress; the builder's preview fakes the
    upload).
- Site block: `apps/web/src/features/site/blocks/form.tsx`, plus its field in `site/kit/fields.tsx`.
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

## Rules

- The server validates every answer against the published definition. Never trust the client's
  checks.
- Hidden fields' values are dropped on the server, not just hidden in the browser.
- Spam is kept and filed, never thrown away, and the visitor always sees success.
- Never store the raw IP.
- Admin routes check the user's role on the server (`requireAdmin`). Every admin write is audited.
- Once a form is published, a field's key only changes when an admin changes it.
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
- By hand:
  1. Create a form from the Contact template and publish it.
  2. Put a Form block on a page and publish the page.
  3. Signed out, open the page, send it empty (errors under fields), then send it filled in.
  4. Check the answer arrives as new with its source, the Results tab counts the view, the start
     and the send, and the CSV has a column per field.
