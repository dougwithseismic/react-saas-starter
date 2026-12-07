---
title: Email
summary: Which emails the starter sends, how to set up Resend (or Amazon SES) and verify your sending domains, how to reword any email in Admin → Emails or change its template in the repo, and what happens when email isn't set up.
section: Accounts and teams
covers-features: email
covers-screens: /admin/email/templates, /admin/email/templates/$kind
covers-api: Email
covers-env: EMAIL_FROM, EMAIL_PROVIDER, NEWSLETTER_PROVIDER, RESEND_API_KEY, RESEND_WEBHOOK_SECRET, AWS_SES_REGION, AWS_SES_ACCESS_KEY_ID, AWS_SES_SECRET_ACCESS_KEY, AWS_SES_CONFIGURATION_SET, AWS_SES_SNS_TOPIC_ARN
sources: apps/server/src/modules/email/**, packages/emails/**, packages/contracts/src/emails.ts, apps/web/src/features/email/**
---

The starter sends every email through one provider: Resend by default, or Amazon SES. Account emails (password resets, sign-in links, invitations, orders and the rest) go from `EMAIL_FROM`, an address on a `mail.` subdomain of yours. The newsletter goes from its own sender on `news.`, so a newsletter's complaints never hurt the mail people need to sign in.

Every email is a React Email template in the repo, in `packages/emails/src/templates/`, and you can reword any of them in **Admin → Emails** without a deploy. There's nothing to publish at the provider: set a key and a from address, and every email sends. Email is optional. Without it the app runs, nothing breaks, and each feature says email isn't set up. Account emails never add anyone to a marketing list.

::video{demo="email" title="Email"}

## The emails

| Email | When it goes | Template |
| --- | --- | --- |
| Password reset | A user asks at `/forgot-password` | `reset-password.tsx` |
| Email verification | Sign-up, a resend from the account page, or an email change | `verify-email.tsx` |
| Sign-in link | A user chooses "Email me a link instead" | `magic-link.tsx` |
| Organisation invitation | An owner or admin invites someone | `invitation.tsx` |
| Affiliate notices | Application decided, commission earned, payout recorded, new application for admins | `affiliate.tsx` |
| Notices to admins | The experiments digest, automations, comment mentions | `notice.tsx` |
| Subscription confirmation | Someone signs up to your list (double opt-in) | `confirm-subscription.tsx` |
| Download link | Someone requests a gated download | `download.tsx` |
| Enquiry notice | Someone sends the contact form | `enquiry.tsx` |
| Tool result | Someone emails themselves a free tool's result | `tool-result.tsx` |
| Paywall link | A confirmed address opens a "Free with your email" page in another browser | `paywall-link.tsx` |
| Form notice | A form with "Email the team" gets an answer | `form-notification.tsx` |
| Form auto-reply | A form with "Reply to the sender" gets an answer | `form-reply.tsx` |
| Order emails | An order is paid, shipped or refunded, or its download links are sent again | `order.tsx` |
| Course emails | A student enrols, a timed lesson opens, they've been away a week, they finish, or an import invites them | `course.tsx` |
| Review request | A buyer's order was paid some days ago, a student finished a course, or a moderator hid someone's review (see [Verified reviews](/docs/verified-reviews)) | `review.tsx` |
| Gift membership | A gift's day comes: its link to the recipient, from the giver (see [Gift memberships](/docs/gift-memberships)) | `gift.tsx` |

Each email has an HTML part and a plain-text part, with your site's name (`APP_NAME`) and address (`APP_ORIGIN`) in the footer. One with an unsubscribe link also carries a `List-Unsubscribe` header, so mail apps can show their own unsubscribe button.

### Course emails

Courses send their students four emails: a welcome when they enrol, a note when a timed lesson opens, a nudge when they haven't been back for a week, and a well done when they finish. The server checks every few minutes and sends each email once, even with two servers running.

- Nobody whose address bounced or complained, or who unsubscribed from your list, gets any of them.
- The lesson openings and the nudge are reminders. Each one ends with "Stop these reminders", a one-click link that turns off that course's reminders. The welcome and the well done always go.
- If the provider is busy or can't be reached, the email is tried again with the same words, three tries in all, and Resend sends it only once. One the provider refuses isn't tried again.

## Set up Resend

1. Create a Resend account.
2. Verify two domains in Resend: `mail.<your domain>` for account emails and `news.<your domain>` for the newsletter. Add the DNS records Resend shows at your DNS host. They're the same records Admin → Newsletter → Sending checks.
3. Keep open and click tracking off for `news.`. The newsletter counts its own.
4. Create an API key and set it as `RESEND_API_KEY`.
5. Add one webhook at `https://<your domain>/api/newsletter/webhooks/resend` for email events, and set its signing secret as `RESEND_WEBHOOK_SECRET`. Bounces and complaints for both kinds of mail come back through it.
6. Set `EMAIL_FROM` to an address on `mail.`, such as `Acme <hello@mail.acme.com>`.
7. Restart or redeploy the server. Set these in `apps/server/.env` locally, or on `server` in Railway.

Admin → Setup shows where you are. Its **Account emails** row says "Not set: RESEND_API_KEY, EMAIL_FROM" (whatever is missing) until both are set, then "From hello@mail.acme.com through Resend", with your own address. It adds "bounces aren't reported back" until the webhook's secret is set. The rows for sign-ups, downloads and enquiries and for sign-in by emailed link turn on with it.

`EMAIL_FROM` must be an address, or a name and an address. Anything else stops the server at start-up with: Use an address, or a name and address: "Acme <hello@mail.acme.com>".

### Use Amazon SES instead

Set `EMAIL_PROVIDER=ses`, `AWS_SES_REGION`, `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY`, a configuration set (`AWS_SES_CONFIGURATION_SET`) and the SNS topic it reports to (`AWS_SES_SNS_TOPIC_ARN`, subscribed to `https://<your domain>/api/newsletter/webhooks/ses`). Verify both domains in SES and add the three DKIM records SES shows for each. The [newsletter guide](/docs/the-newsletter) walks through it. `NEWSLETTER_PROVIDER`, the old name for `EMAIL_PROVIDER`, still works for one release.

## Change what an email says

### In the admin

**Admin → Emails** lists every email, says whether it sends your edit or the template in the code, and who changed it last. Open one to edit it:

- **Subject, preview line and words.** The words are in React Email's editor: press `/` for headings, buttons, lists, columns and dividers, and select text to format it or add a link. Your site's name on top and the footer saying why the email came stay the same in every email.
- **Variables.** Each email lists the values it's given, such as `{{name}}`, `{{url}}` and `{{siteName}}`. Click one to add it where your cursor was, in the subject, preview line or words; it's filled in when the email sends. A variable the email isn't given shows struck through. An email that can't work without one (a reset email without its `{{url}}`, a notice without its `{{body}}`) isn't saved until you put it back, and the editor says which. `{{body}}` on a line of its own is the message the site wrote, tables and all.
- **Preview.** The right-hand side shows the email as it arrives, rendered by the server with sample values, and its size. Gmail clips emails over 102 KB and hides the rest behind "View entire message", so the editor warns you from 90 KB.
- **Send me a test** sends your draft, or what sends now, to your own address.
- **Save**, and the next email of that kind uses your words. **History** keeps every version: load one back into the editor and save it again. **Reset to default** goes back to the template in the code, and your edit stays in the history.

Viewers, such as the read-only demo login, can open every email but can't change one. Saves, resets and test sends are in the [audit log](/docs/single-sign-on-and-the-audit-log).

### In the code

For a change to how every email looks, or to an email's default words, open its template in `packages/emails/src/templates/` (the table above names each one) and edit the words. The subject line is at the top of the file. The shared frame, colours and footer are in `packages/emails/src/layout.tsx`.

To see every email in the browser while you work, run:

```bash
pnpm --filter @repo/emails preview
```

It opens React Email's preview at `http://localhost:3070`.

## When email isn't set up

- At start-up the server logs a warning naming the missing settings.
- The sign-in page leaves out emailed links.
- Password reset answers as usual ("if this account exists") but sends nothing.
- Verification and email changes get "Email delivery is not configured. Contact your administrator."
- Invitations are created without email; owners and admins copy the link from the organisation page.
- Gift memberships are still sold and redeemed: the giver copies each gift's link from `/gifts` and sends it themselves.
- Other features say so where you use them. Admin → Audience shows "Email isn't set up", a course import says no invitations can go, and automations and comment mentions record that email isn't set up and what to add.
- Sign-up never fails because of email. A failed verification email is logged and the account is still created.
- If the provider refuses an email or can't be reached, the user sees "Email delivery failed. Please try again later." The provider's own response is never shown.

Account emails are never printed to the console. Audience emails are the exception: in development, one that can't be sent is logged with its link, so you can try sign-ups and downloads without a provider.

## Bounces and complaints

Each email is tagged as account mail or newsletter when it's sent, and the one webhook tells them apart. The newsletter's bounces and complaints suppress the address, as the [newsletter guide](/docs/the-newsletter) explains. An account email that bounces, is marked as spam, or isn't sent because Resend has the address on its suppression list is logged as "An account email wasn't delivered", with the provider's id and the reason, never the address.

**One thing to know about Resend.** Resend's suppression list covers your whole Resend account. Someone who marks your newsletter as spam also stops getting account emails from Resend, password resets included, until you remove them from the suppression list in Resend's dashboard. Amazon SES keeps an account-wide suppression list too, so the way round it is a separate provider account for account emails.

## Moving from Loops

Earlier versions sent account emails through Loops. To move:

1. Remove every variable whose name starts `LOOPS` from the server (17 in all).
2. Set `EMAIL_FROM`, `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET`, as above.
3. If `NEWSLETTER_PROVIDER` is set, rename it to `EMAIL_PROVIDER`.
4. If you'd changed the wording of your Loops templates, copy it into Admin → Emails, or into the templates in `packages/emails/src/templates/`.
5. Hooks that sent a Loops template id now send a template by name, such as `"notice"`. See [Hooks](/docs/hooks).

Confirmed subscribers are no longer copied to a Loops audience. Your list lives in your own database, and the newsletter sends to it.
