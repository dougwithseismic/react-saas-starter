# PRD 74: Form destinations: webhooks, email, Slack, auto-replies and agents

## Goal

Every submission goes where the team works, the moment it arrives: a signed webhook per form
(Zapier, Make, Clay, n8n or the buyer's server), an email to the right people, a Slack message with
a lead summary (Framer sells this as an Automation), a reply to the person who filled it in, and a
newsletter signup when they ticked the box. Agents can read submissions and draft forms.

## Locked decisions

- A form's **Connect** tab lists its destinations, each with an on/off switch, a test send and the
  last delivery's result.
- **Webhooks** reuse PRD 67's outbox, signing, retries, SSRF checks and delivery log: a new
  `form.submitted` event, and endpoints can be scoped to chosen forms. A per-form webhook created
  from the Connect tab is an endpoint scoped to that form. Payload `data.form { id, name, slug }`,
  `data.submission { id, answers (by key), fields (key, label, type, value), context, createdAt }`.
  Headers as PRD 67, plus `X-Form-Submission-Id`.
- **Email notification**: recipients (admins or any address), subject with `{{field}}` merges,
  reply-to set to the submitter's email field, sent through the existing email adapter (Loops
  transactional when set; logged as skipped when not).
- **Auto-reply** to the submitter's email field: subject and body with merges, only after the spam
  check passes, at most one per address per form per hour.
- **Slack**: an incoming-webhook URL per form (or the alerts channel from PRD 48), a short summary
  (name, email, the two most telling answers, page, source) with a link to the submission.
- **Audience sync**: map a consent checkbox to the newsletter; ticking it starts PRD 35's double
  opt-in with source `form:<slug>`.
- **Google Sheets** and **HubSpot** through recipes in the handbook (Apps Script web app; Zapier or
  Make), not native connectors.
- **Agent tools**: `list_forms`, `get_form`, `list_form_submissions` (summaries, newest first,
  paged), `draft_form` (a proposal an admin approves, PRD 51 modes). Read tools honour roles.
- All destination writes are audited; secrets shown once.
- Destinations hang off `forms.onSubmitted` (PRD 73). Answers an admin adds by hand
  (`source = 'admin'`) never fire it. Restoring an answer from Spam should fire it once
  (today `bulk` "restore" only flips the status), along with the `form.submitted` event.

## Acceptance criteria

- WHEN a form with a webhook destination gets a submission THEN the endpoint SHALL receive a
  signed `form.submitted` POST within a minute and the delivery SHALL be logged with Redeliver.
- WHEN email notification is on THEN the recipients SHALL get the answers with reply-to set to the
  submitter.
- WHEN Slack is on THEN the channel SHALL get the summary with a link to the submission.
- WHEN the consent box is ticked THEN a pending subscriber SHALL be created with the form's source.
- WHEN an agent calls `draft_form` THEN an admin SHALL see a proposal to approve before the form
  exists.

## Implementation Notes

Built (2026-11-30):

- **Connect tab** (`apps/web/src/features/forms/admin/connect.tsx`): starters when empty, an Add
  menu, a dialog per kind with merge-tag chips that insert at the cursor, setup warnings before
  adding a step that would only be skipped (no Loops key, no reply template, no alerts channel),
  Send a test on every row, a switch, edit and remove. Webhooks show their scope ("This form only"
  or "Every form"), the last delivery, Send a sample and a link to their log in Integrations. The
  signing secret stays on screen until "I've copied it".
- **Destinations** (`form_destinations`, `form_deliveries`, migration `0045_form-destinations`):
  email (admins at send time and/or addresses, reply-to the submitter), Slack (alerts channel or
  the form's own; the URL is returned only as a hint), auto-reply (one per address per form per
  hour; a test goes to the admin) and newsletter (a consent checkbox; source `form:<slug>`). A
  leased outbox worker sends them: 5 tries over about 2.5 hours, then failed; `skipped` carries a
  readable reason.
- **Webhooks**: `form.submitted` on PRD 67's outbox, endpoints scoped by `form_ids` (empty means
  every form), key `form.submitted:<submissionId>`, header `X-Form-Submission-Id`, `data.test`
  false (true on a sample). Integrations' endpoint form gained "Which forms".
- **Sent to** in the inbox drawer: each destination and webhook with its status, reason, tries and
  time; Retry for failures; polls while sending.
- **Spam restore** fires once (claimed through `context.restoredAt`); hand-added answers never
  fire; spam never fires.
- **Agent tools** `list_forms`, `get_form`, `list_form_submissions`, `draft_form` (a writing
  tool: off by default, approval mode shows the form before it exists; never publishes).
- Viewers see Connect read-only with webhook addresses masked. Every write is audited
  (`form.destination_*`, `form.delivery_retried`, `webhook.*`).
- Docs: public `connect-forms` (recipes for Google Sheets, HubSpot and your own server), forms,
  email and agents pages; handbook forms, webhooks and agent tools.
- Shared fix: dialogs now scroll inside the viewport (`packages/ui` `DialogContent`), which the
  taller webhook form exposed on phones.

Decisions made while building:

- Google Sheets goes through Zapier or Make, not an Apps Script web app: Apps Script answers a POST
  with a redirect, and webhooks never follow redirects (an SSRF rule).
- Restoring a spam answer that an admin flagged by hand sends nothing, since it went out when it
  arrived; only answers the spam check caught go out on restore.

Production (2026-11-30): merged as f20b28d (PR #59); `web` and `server` deployed at 00:13–00:14Z.
Production has 46 migrations (through 0045), `/api/health` answers 200 and `/docs/connect-forms`
renders server-side with its title. The demo viewer opens Forms with no errors; production has no
forms yet, so the Connect tab itself was checked in the e2e suite rather than on a live form.
