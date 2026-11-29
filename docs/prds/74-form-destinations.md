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

(after shipping)
