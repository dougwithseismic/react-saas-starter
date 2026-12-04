---
title: Connect forms
summary: Send each form's answers to the team's inbox, a Slack channel, the newsletter, an auto-reply, a download's link or a signed webhook for Zapier, Make, Google Sheets, HubSpot or your own server, and see where every answer went.
section: Your site
covers-features: forms
covers-screens: /admin/forms/$formId
sources: apps/server/src/modules/forms/destination*.ts, packages/contracts/src/form-destinations.ts, apps/web/src/features/forms/admin/connect.tsx, apps/web/src/features/forms/admin/sent-to.tsx, apps/server/src/modules/webhooks/service.ts
---

Every form has a **Connect** tab that sets where its answers go. Answers always land in the form's inbox first. Connect sends them on from there, and the inbox shows what happened to each one.

## What you can connect

Open a form in Admin → Forms and choose **Connect**. Pick a starter or choose **Add**:

- **Email the team.** Each answer in an email to every admin, to addresses you add, or both. Reply-to is set to the person who filled it in, so you can answer from your inbox.
- **Post to Slack.** A short summary with a link to the answer, in the channel set in Admin → Alerts or in a channel of the form's own.
- **Reply to the sender.** An email back to whoever filled it in, such as "Thanks, we'll be in touch within a day". It goes to each address once an hour at most, so a double click or a resend doesn't send it twice.
- **Add to the newsletter.** People who tick the form's consent checkbox get the newsletter's double opt-in email. People who leave it unticked are never added. The form needs a checkbox question for this.
- **Email a download.** Whoever fills it in gets an email with the link to a file from Admin → Audience → Downloads, the same email the Gated download block sends, and the request shows on that download. Choose the download from the list: add it in Downloads first. The form needs an email question for this. Its test checks the download exists and the email is set up, without emailing anyone.
- **Tell them when it's back.** On a sold-out product's page, the address in the form's email question waits for the product, and gets one email with a link to it once it can be bought again. The address isn't kept after that, and nothing is saved from any other page. The back in stock starter comes with this step.
- **Send to a webhook.** Each answer as signed JSON to Zapier, Make, n8n or your own server. See the recipes below.

Subjects and the reply's text can use **merge tags**: `{{form}}` for the form's name and `{{key}}` for any answer, like `Hi {{name}},`. Click a tag under the box to insert it. A tag for a question you've since removed comes out empty, never as braces.

Each step has **Send a test**, which sends the form's latest answer (or made-up answers if it has none yet) so you can see the email or the Slack message without filling the form in. A test auto-reply comes to you, not to whoever filled the form in. A switch turns a step off without losing its settings.

Email the team, Reply to the sender, Email a download and Tell them when it's back need the server's email set up (`RESEND_API_KEY` and `EMAIL_FROM`; see [Email](/docs/email)). Until it is, Connect says so, and those steps are skipped with the reason shown. Tell them when it's back still saves addresses, and their emails go once email is set up.

A form made from an overlay starter that promises an email comes with the step that sends it: **Add to the newsletter** for the newsletter starters, which have a consent box, and **Email a download** for the free guide, the content upgrade and the two-step opt-in. A download step from a starter starts with no download chosen, and the form can't go live until you choose one, since its thank-you says the link is on its way.

## Where each answer went

Open an answer in the **Submissions** inbox. Under **Sent to** you see each step and webhook with what happened: Sent, Sending, Retrying, Failed or Skipped, with the reason and how many tries it took. A failed step has a retry button that sends it again straight away.

- Steps that fail are tried again after 1 minute, 5 minutes, 30 minutes and 2 hours before they're marked failed. Webhooks keep trying for about a day.
- **Spam is never sent anywhere.** If you restore an answer the spam check caught, it goes out once, as if it had just arrived.
- Answers you add or edit yourself are never sent. They're your own notes, not a new lead.

## Google Sheets

A row per answer, with no code:

1. In Zapier, make a Zap with **Webhooks by Zapier → Catch Hook** as the trigger, and copy its address.
2. In the form's Connect tab, choose **Add → Send to a webhook**, paste the address and choose **Add webhook**. Copy the signing secret if you'll verify it later. It's only shown once.
3. Choose **Send a sample** on the webhook so Zapier has an answer to learn the fields from. The sample is marked `"test": true`.
4. Add **Google Sheets → Create Spreadsheet Row** as the action and map each column to `submission.fields`, or to `submission.answers.<key>` for the raw value.

Make works the same way with a **Custom webhook** module and **Google Sheets → Add a Row**.

## HubSpot

A contact per answer:

1. Catch the webhook in Zapier or Make as above, and send a sample.
2. Add **HubSpot → Create or Update Contact**. Map `submission.answers.email` to Email, and the name, company and message to the properties you use.
3. To file only real leads, add a filter on `data.test` being false. The answer's campaign tags (`submission.context.utm`) and first page (`submission.context.firstTouch`) can go into HubSpot's source fields.

## Your own server

Each answer is POSTed as JSON:

```json
{
  "id": "evt_…",
  "type": "form.submitted",
  "created": 1795946400,
  "data": {
    "form": { "id": "…", "name": "Contact", "slug": "contact" },
    "submission": {
      "id": "…",
      "answers": { "name": "Ada", "email": "ada@example.com", "message": "Hello" },
      "fields": [
        { "key": "name", "label": "Your name", "type": "text", "value": "Ada" }
      ],
      "context": { "page": "/contact", "utm": {}, "country": "GB" },
      "createdAt": "2026-11-29T10:00:00.000Z"
    }
  }
}
```

`answers` holds each value as sent. `fields` lists every question in order with its label and the value as people read it, so a receiver doesn't need to know the form. `context` is the source data the inbox shows.

The headers:

- `X-Webhook-Signature: t=<unix seconds>,v1=<hex>`, an HMAC-SHA256 of `<t>.<raw body>` with the webhook's secret. Check it against the raw body before parsing, and refuse old timestamps.
- `X-Form-Submission-Id`: the answer's id. Retries, redeliveries and a restore from Spam carry the same id, so drop any you've already stored.
- `X-Webhook-Event: form.submitted` and `X-Webhook-Id`.

Answer with any 2xx within 10 seconds. Anything else is retried. The address must be public `https://`. A webhook added from a form's Connect tab hears that form only. In Admin → Integrations, a webhook can hear **every form** or the ones you pick, alongside the other events.
