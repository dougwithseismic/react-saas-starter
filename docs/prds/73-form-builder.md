# PRD 73: Form builder, submissions inbox and form results

## Goal

The user, 2026-11-29: "there should be things like form builders and webhooks for the forms and
all. It should be really a smooth, fucking amazing UX for everything."

Framer's native forms are a handful of inputs sent to email, a Google Sheet or a webhook. They have
no multi-step flow, no conditional logic, no file uploads and no submissions inbox (Framer's own
Settings → Forms has two rows: paid campaign tracking and a Google account; recon in
`docs/parity/framer/recon/extract/settings-forms.json`). Every lead-gen site built on this starter
needs forms, and today it has three fixed ones (signup, contact, download).

Ship a real form builder: any fields, steps and show/hide rules, built in Admin → Forms with a live
preview, dropped onto any page with a Form block, validated on the server, with the page, campaign
and first touch captured on every submission (free, where Framer charges), an inbox to work the
leads, CSV export, and a funnel from view to submit that experiments can use as a goal.

## Locked decisions

- **Contract** in `packages/contracts/src/forms.ts`: a form definition is `{ steps: Step[],
  settings }`. A step has `id`, optional `title`/`description`, `fields`, optional `showIf`. A field
  has a stable short `id`, a `key` (the submission's column, a slug unique in the form), `type`,
  `label`, `placeholder`, `help`, `required`, `width` (`full`/`half`), type-specific options
  (`options[]` for choices, `min`/`max`, `minLength`/`maxLength`, `pattern` with a message,
  `default`), and optional `showIf`.
- **Field types**: short text, email, phone, number, URL, long text, select, radio, checkboxes,
  checkbox (consent), date, rating (1–5 or 1–10, for NPS), hidden (value from a URL parameter or a
  fixed value), plus two content items: heading and paragraph. File upload arrives with the media
  library (PRD 75).
- **Rules**: `showIf = { match: "all" | "any", conditions: [{ field, op, value? }] }` with ops
  equals, not equals, contains, is filled, is empty, greater than, less than. A hidden field is
  never required and its value is dropped on the server. Steps can be skipped by rule too.
- **Server owns validation**: the submit route builds a zod schema from the published definition,
  applies the rules to the posted values, and rejects with field errors. The client uses the same
  builder from the contract so messages match.
- **Draft and live**: the builder edits a draft; Publish copies it live (as pages do). A live form
  keeps taking submissions while its draft changes. Status `draft | live | closed`; a closed form
  shows its closed message.
- **Spam**: the existing honeypot and minimum fill time, the existing per-IP rate limit, a
  per-form daily cap, and Cloudflare Turnstile when `TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET_KEY` are
  set (verified on the server; off and invisible otherwise). Suspected spam is kept, marked
  `spam`, and hidden from the default inbox view.
- **Context on every submission**: page path and title, referrer, UTM tags, `gclid`/`fbclid`/
  `msclkid`, the visitor's first touch (PRD 38), locale, device, country when known, the experiment
  variants the visitor was in, and the signed-in user if any. Never the raw IP (a salted hash for
  rate limiting only).
- **Inbox** at Admin → Forms → a form → Submissions: a grid in the CMS-table style measured from
  Framer (`docs/parity/framer/recon/extract/cms-table.json`): fixed header, one column per field,
  status pill, slug-grey secondary text. Search, status filter (new, read, starred, spam,
  archived), date range, a detail drawer with every answer and the context, keyboard j/k to move,
  bulk mark read/spam/archive/delete (delete audited), CSV export of the filtered set.
- **Results**: views, starts, step-by-step drop-off and submissions over time, per form. Events
  `form_viewed`, `form_started`, `form_step_completed`, `form_submitted` go in the analytics
  registry with `formId`, so a test can use "submitted form X" as its goal.
- **Form block** in the site editor's Insert tab (and `siteBlockNames`): pick a form or create one
  in place; layout card or plain, tone light or dark, button style from the site's buttons. The
  form renders server-side in the crawlable HTML and hydrates. With no form picked, the block
  shows a picker as its empty state.
- **Templates** on New form: Contact, Lead capture, Demo request (two steps), Newsletter, Job
  application, Feedback with NPS, Event RSVP. Each is a definition in the contract.
- **Admin writes** are audited (rules in `modules/audit/actions.ts`); the inbox and builder are
  admin-only, checked on the server.
- **Out of scope here**: notifications, webhooks, Slack, auto-replies and audience sync (PRD 74);
  file uploads (PRD 75); agent tools (PRD 74).

## Acceptance criteria

- WHEN an admin creates a form from a template, adds a field, reorders it and publishes THEN the
  Form block on a page SHALL render the published version server-side and the draft change SHALL
  not show until publish.
- WHEN a visitor submits with a required visible field empty THEN the server SHALL reject it with
  a message under that field, and the client SHALL show the same message before sending.
- WHEN a rule hides a field or a step THEN the visitor SHALL not see it, it SHALL not be required,
  and any value posted for it SHALL be dropped.
- WHEN a multi-step form is used THEN the visitor SHALL see a progress indicator, move back and
  forth without losing answers, and only the last step SHALL submit.
- WHEN a submission arrives THEN it SHALL appear in the inbox as new with its page, UTM tags and
  first touch, and the form's new count SHALL show in Admin → Forms.
- WHEN the honeypot is filled or the form is sent too fast THEN the visitor SHALL see success, the
  submission SHALL be stored as spam, and no event SHALL fire.
- WHEN an admin filters the inbox and exports CSV THEN the file SHALL hold the filtered rows with
  one column per field plus the context columns.
- WHEN a form gets views and submissions THEN its Results tab SHALL show views, starts, each
  step's drop-off and submissions over time.
- WHEN an experiment's goal is "submitted form X" THEN a submission SHALL count as a conversion
  for the visitor's variant.

## Tasks

1. Contract: types, zod schemas, rule evaluation, the validator builder, templates (no deps).
2. DB: `forms` (draft + published definition, status, slug, counts) and `form_submissions`
   (data jsonb, context jsonb, status, starred, email for search, created) in `packages/db`,
   migration 0043 (after 1).
3. Server `modules/forms`: admin CRUD, publish, duplicate, close; public `GET` of a live
   definition and `POST` submit with spam checks and events; inbox list/filter/search/bulk/CSV;
   results query (after 2).
4. Web `features/forms`: the renderer (steps, rules, validation, states) shared by block and
   preview; Admin → Forms list, New (templates), builder (palette, canvas preview, field
   settings, steps, rules), Submissions, Results (after 1, 3).
5. Site: the Form block, SSR prefetch, analytics events (after 4).
6. Handbook `docs/handbook/36-forms.md`, public docs page, changelog (after 5).

## Implementation Notes

Shipped 2026-11-29 as 9298fdd (PR #56), migration 0043 (`forms`, `form_submissions`). Verified
live the same day: production at 44 migrations with `form_submissions.source`, `/api/forms/{form}`
answering 404 for an unknown form, and `/admin/forms` and the template gallery rendering for
the demo viewer with no page errors. No forms exist in production yet.

- Built as planned: the contract (`formDefinitionSchema`, `checkFormAnswers`, `formVisibility`,
  seven templates), `modules/forms` (admin CRUD, publish, close, duplicate; public definition
  and submit; inbox, bulk, CSV, results), the shared renderer, the builder, the Form block with
  SSR prefetch, the inbox and Results.
- Added on the user's ask mid-build ("will need bulk select and crud operations"): bulk close,
  reopen, duplicate and delete on the forms list, plus rename; add a submission by hand and
  edit answers in the inbox (`POST`/`PATCH /admin/forms/{formId}/submissions[/{id}]`, checked by
  `checkAdminAnswers`: nothing required, every filled answer valid).
- `form_submissions.source` is `visitor` or `admin`. Hand-added answers fire no event or
  listener and are left out of Results and the daily cap.
- The server event is `form.submitted` (dotted, server-side), registered with
  `goalFilter: "form"`; goal steps now read any non-path filter as the property of that name.
- Signed-in admins' analytics events are dropped, so Results stay at zero while testing signed
  in as admin. Test signed out.
- `pages.css`'s site reset skipped the renderer's controls with `:not(.fm *)`: without it the
  reset's higher specificity wiped form inputs on live pages but not in the builder.
- Review fixes before merge: the "used on these pages" lookup never matched (jsonb prints
  `"formId": "…"` with a space), concurrent duplicates raced on the slug, hand-added answers
  counted toward the daily cap.
- Open: restoring an answer from Spam fires no event or listener (PRD 74). Search uses
  `like` on `search_text` with no trigram index; fine for now, index it if inboxes grow large.

