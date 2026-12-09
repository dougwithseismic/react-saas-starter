---
title: Email
summary: Which emails the starter sends, how to set up Resend (or Amazon SES) and verify your sending domains, how to give every email your design and reword any email in Admin → Emails, start newsletter posts and automation emails from templates with buttons, cards and columns, send a campaign to a segment of people, or change a template in the repo, and what happens when email isn't set up.
section: Accounts and teams
covers-features: email
covers-screens: /admin/email, /admin/email/design, /admin/email/templates/$kind, /admin/email/campaigns/$campaignId
covers-api: Email
covers-env: EMAIL_FROM, EMAIL_PROVIDER, NEWSLETTER_PROVIDER, RESEND_API_KEY, RESEND_WEBHOOK_SECRET, AWS_SES_REGION, AWS_SES_ACCESS_KEY_ID, AWS_SES_SECRET_ACCESS_KEY, AWS_SES_CONFIGURATION_SET, AWS_SES_SNS_TOPIC_ARN
sources: apps/server/src/modules/email/**, packages/emails/**, packages/contracts/src/emails.ts, packages/contracts/src/campaigns.ts, apps/server/src/modules/newsletter/campaigns.ts, apps/web/src/features/email/**
---

The starter sends every email through one provider: Resend by default, or Amazon SES. Account emails (password resets, sign-in links, invitations, orders and the rest) go from `EMAIL_FROM`, an address on a `mail.` subdomain of yours. The newsletter goes from its own sender on `news.`, so a newsletter's complaints never hurt the mail people need to sign in.

Every email is a React Email template in the repo, in `packages/emails/src/templates/`, drawn in one design you set in the **Styles** tab of the email editor, and you can redesign any of them in **Admin → Emails** without a deploy. There's nothing to publish at the provider: set a key and a from address, and every email sends. Email is optional. Without it the app runs, nothing breaks, and each feature says email isn't set up. Account emails never add anyone to a marketing list.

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

## Give every email your design

The **Styles** tab of the email editor (open any email in **Admin → Emails**, or search the admin for **Email styles**, which opens the password reset email on it) sets how every email the site sends looks: sign-in links, receipts and the rest, newsletter posts and welcome emails, automation emails, and the weekly report and site audit.

- **Logo.** Pick an image from your media library or give an address, and its width. Without one, or when a reader's client blocks images, your site's name shows instead.
- **Colours.** An accent for buttons and links, the background around the email, the card behind the words, and the text. A colour that would be hard to read (under 4.5:1 against what it sits on) is refused, and the form says which and why.
- **Fonts.** A font for headings and one for the words, each with a fallback every email client has (system sans, Helvetica, Arial Black, Verdana, Georgia or monospace), since many clients don't load web fonts.
- **Buttons.** Square, rounded or pill.
- **Footer.** Your postal address (the same one the newsletter uses) and up to eight social links.

It starts from your site's own styles and icon, so your emails match the site before you change anything, and **Use the site's styles** goes back to that. The email you're editing redraws as you type, so you see your styles on a real email, never a sample: switch to dark mode or images off above the canvas to check those too. Readers whose email app uses dark mode get darker colours; buttons keep your accent.

**Admin → Emails** lists every email the product sends in one list, grouped into account emails, the newsletter (posts and welcome emails), campaigns, automations (your journeys' emails and the reports recipes send) and templates. Each group says in a line what it is and when it sends, and folds away. Each row says who gets it, whether it's on (or why not: email isn't set up, a report's recipe is off) and when it last went, with how many people a sent post or campaign reached, opened and clicked. When a whole group is off for one reason, such as email not being set up, one quiet line above the list says so. Account emails say "Not tracked" there, since those emails go one at a time as people need them. Click anywhere on an email to open it. Its **⋯** menu has **Send me a test**, which sends it to you with sample values, in your design, or tells you email isn't set up. The tabs above the list show one group alone, and the grid button beside the search draws each email live. The tab, the search and the grid stay in the page's address, so a link opens the same view. **New** starts a campaign or a template, or takes you to Newsletter or Automations to start a post or an automation.

## Templates, buttons and cards

Newsletter posts and automation emails can start from a template. **New post** in Admin → Newsletter, and **Start from a template** on an automation's email, offer six to start from, each drawn in your design:

- **Announcement**: one piece of news and a button.
- **Product update**: what's new, with screenshots side by side.
- **Digest**: your latest posts, each as a card.
- **Offer**: a code, what it's off and a button, with your latest product as a card.
- **Event invite**: when, where, and a button to sign up.
- **Plain letter**: words and nothing else, like a note from a person.

**Save as a template…** in a post's menu, or **Save as a template** on an automation's email, keeps its subject, preview line and words for your team to start from. The **Templates** tab of Admin → Emails lists every template (switch to the grid to see each drawn live), and a saved one's **⋯** menu renames or deletes it. **New → Template** starts one from scratch. Changing or deleting a template never changes the emails that started from it.

In a post or an automation's email, type `/` to add:

- a **button**, with its words and where it goes (a page on your site or an `https://` address);
- a **card** for one of your published posts or a product on sale: its picture, name, summary or price, and a link. It's filled in from the post or product when the email goes, so it's never out of date;
- **two columns**, side by side, one under the other on a phone.

Images, quotes and dividers work as they always have. On your site, a post's buttons and cards read as plain links. The pre-send check warns about a block that isn't written right and a card whose post or product isn't there any more, which is left out of the email.

## Campaigns

A campaign is one email to a [segment](/docs/automations#segments) of people, sent now or at a time you pick: a launch to everyone on a trial, an offer to people who haven't bought. The **Campaigns** tab of Admin → Emails lists yours with their segment and, once sent, how many people it went to, opened and clicked.

1. Choose **New campaign**, name it, pick the segment and a template to start from (or Blank).
2. Write the subject, preview line and email in the editor. **Preview** shows it in your design.
3. Beside it, the campaign says who it goes to: how many people, the first few by name, and how many in the segment it leaves out and why.
4. Choose **Send**, or **Schedule** to pick a time. The check before it goes and **Send a test** are the newsletter's.

A campaign goes only to people in the segment who agreed to marketing email by subscribing to your newsletter and confirming their address. Everyone else in the segment is left out and counted by why: they have an account but don't subscribe, signed up but never confirmed, unsubscribed, or their address bounced or they marked an email as spam. Every campaign goes from your newsletter's sender on `news.`, with one-click unsubscribe, so the newsletter's sending domain has to pass its checks first ([The newsletter](/docs/the-newsletter) has how).

The segment is read when the campaign sends, so someone who joins it before then gets it. Once a campaign is scheduled it keeps its segment: unschedule it to change who it goes to. After it's sent, **Results** in the editor shows what a newsletter post's shows: delivered, opens (including Apple Mail privacy opens), clicks per link, unsubscribes and the revenue it brought. A campaign is never on your site.

## Change what an email says

### In the admin

Click an account email in **Admin → Emails** and it opens on the canvas of the email editor, the same editor as campaigns and your pages, made from what it sends now: its headings, words and button as blocks you can change, move and add to.

- **The parts it can't go without stay.** The button carrying the email's link (to reset the password, confirm the address, accept the invitation) can't be deleted, and its link isn't offered, since it's filled in for each reader as the email sends: change its words and look. An email that carries a message the site writes (a notice, an order, a form's reply) has a **message** block, drawn with a sample message, that stays too. **Checks** says when one is missing.
- **Values.** **Insert → Personalise** lists the values the email is given, such as `{{name}}` and `{{siteName}}`, drawn on the canvas with samples ("Sam", your site's name) and filled in when it sends. Checks warns about a value the email isn't given, which would arrive as braces.
- **Subject and preview text** are typed in the top bar. **Inbox preview** shows how it lists in Gmail and Apple Mail, and **Send me a test** sends your draft to you with sample values.
- **Changes are a draft until you choose Publish**, so nothing half-made goes out; the next email of that kind sends your design. **Discard changes** goes back to what sends now, and **Start over** goes back to the template that came with the site, straight away. An email you never design keeps sending its words.

### In the code

For an email's default words, open its template in `packages/emails/src/templates/` (the table above names each one) and edit them. The subject line is at the top of the file. The frame every email is drawn in (where the logo sits, the footer, dark mode) is in `packages/emails/src/layout.tsx`; its colours, fonts and button shape come from the email editor's **Styles** tab.

To see every email in the browser while you work, run:

```bash
pnpm --filter @repo/emails preview
```

It opens React Email's preview at `http://localhost:3070`.

## History, comments and sharing

Every email in the editor, whether an account email, a campaign, a newsletter post on the canvas, a saved template or an automation's email, has:

- **History.** A version is kept for each stretch of edits and each time the email is published or sent, with who made it, when and what changed. See a version as it arrived, alone or beside how it is now, and **Restore** puts it back on the canvas. Restoring is kept as a version too.
- **Comments.** Pin a comment on any block with the Comment tool and mention another admin, as on a page ([Comments and presence](/docs/comments-and-presence)).
- **Share.** Make a link that shows the email as it would arrive to anyone who opens it, without signing in, for a day, a week or 30 days. It shows the email as it is when they open it, search engines never list it, and you can revoke it any time.

History and Share are in the top bar on a laptop or desktop. Viewers, such as the read-only demo login, can open every email, its history and its comments but can't change anything, publish or send tests. Saves, publishes, restores, share links and comments are in the [audit log](/docs/single-sign-on-and-the-audit-log).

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
