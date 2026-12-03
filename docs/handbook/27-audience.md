---
title: Audience
summary: Email signups with double opt-in and one-click unsubscribe, the contact form's enquiries, gated downloads sent by email, and Admin → Audience.
area: Product
order: 27
---

## What it does

The marketing site collects an audience without a third-party form tool:

- **Email signups.** The footer signup and the `EmailSignup` block take an address and a
  consent line. The visitor confirms from an email before anything else is sent (double
  opt-in). Every audience email carries a one-click unsubscribe link that needs no sign-in.
- **The waitlist.** While the site is coming soon (PRD 92, see [Site editor](site-editor)), the
  coming soon page's waitlist signs people up through the same subscribe path, with source
  `waitlist` and the page's consent line (the blocks' standard line when it's left empty; the
  server refuses a signup without one, 400). Each joiner confirms from an email like any signup.
- **Free with your email.** A paywall whose lock is "Free with your email" (PRD 94, part B, see
  [Site editor](site-editor)) signs the address up through the same subscribe path, with source
  `paywall`, the page as its first page and the paywall's consent line, on the public forms'
  rate limit and bot checks. The page opens for that browser session at once and stays open
  once the address confirms from that browser's link: its confirm link carries
  `&next=<page>&open=<token>`, and `POST /api/audience/confirm` with `open` binds that browser
  (`audience.onOpen`, set to `readers.openFor`) and answers `opened`. `subscribe` asks for the
  token with `resend` when the address was already waiting, so a resend names the browser the
  first confirmation named, not whoever asked for it; it answers `joined` (a new signup, not a
  pending address given again) and `emailed`, which the public `POST /api/audience/subscribe`
  leaves out (it answers `{ result }`). An address confirmed before, given in another browser,
  gets a `paywallLink` email whose link does the same for that browser, at most three a day and
  two minutes apart for the address. Signed in, the account's own address is used, and only once
  it's verified. Admin → Paywalls counts the addresses given on paywalls and how many confirmed.
- **Enquiries.** The contact page and the home page's contact section post to the server. Each
  enquiry is stored and emailed to the owner.
- **Gated downloads.** The `GatedDownload` block emails a link to a file. Ticking its optional
  opt-in box also signs the address up, and opening the link confirms it. A form's **Email a
  download** step (PRD 95, see [Forms](forms)) sends the same email to whoever filled it in.
- **The newsletter.** Confirmed subscribers are the [Newsletter](newsletter)'s list (PRD 100).
  Each broadcast carries the subscriber's one-click unsubscribe in its headers and footer, and a
  "Manage what you get" link to `/email/preferences`, where they pick topics (stored as
  `topic_ids`; none chosen means every topic) or unsubscribe, with no sign-in. An unsubscribe
  from any link tells the newsletter (`audience.onUnsubscribed`), so the address is left out of
  sends still going; a spam complaint unsubscribes the subscriber here.

Admin → Audience (`/admin/audience`) has three tabs, Subscribers, Enquiries and Downloads, with
counts and 30-day sparklines, status and source filters, a side panel for each row, and CSV
export. Enquiries can be marked handled; the panel then moves to the next new one.

The forms never reload the page. A signup shows progress, then "Check your inbox" with the
address and a "Wrong address? Fix it" link. The contact form checks each field inline, keeps
what was typed when sending fails, and says what happens next. The email links land on calm
pages under `/email/` that are never indexed.

## How it works

**Tables** (`packages/db/src/schema/audience.ts`, migration `0017_audience`):

| Table | Holds |
| --- | --- |
| `subscribers` | One row per address (unique): `status` (`pending`, `confirmed`, `unsubscribed`), `source`, the first page, referrer host, UTM fields, the consent line and when it was given, `confirmed_at`, `unsubscribed_at`, and hashes of the confirm and unsubscribe tokens |
| `enquiries` | Name, email, company, website, topic, message, the page it came from, `status` (`new`, `handled`) and `handled_at` |
| `downloads` | `slug` (unique), title, description and the file's `url` (a path on the site or an `https` address) |
| `download_requests` | One row per request: the download, the subscriber, a token hash, source, page, `sent_at` and `first_opened_at` |
| `audience_properties` | What a browser told the site in forms (PRD 95, part B, migration `0107_audience-properties`): one row per visitor id (the `exp_vid` cookie), the account and lowercased address when known, and `properties`, a JSON object of `{ label, value, typed, formId, at }` by the question's key |

A subscriber row without `consent_at` only asked for a download. It is not on the list and
Admin → Audience leaves it out.

**Signing up** (`subscribe` in `service.ts`):

1. A filled honeypot (`nickname`), or a form sent faster than `audienceLimits.signupFillMs`,
   is a bot. The bot is told `sent` and nothing is stored.
2. A confirmed address changes nothing and answers `already`; the form says "You're already
   subscribed".
3. Otherwise the row is set to `pending` with the new consent line, and the
   `confirmSubscription` email goes out with the confirm and unsubscribe links. A pending
   address isn't emailed again within `resendMinutes` (2), so repeat clicks can't flood an
   inbox. The send is claimed in a conditional `UPDATE`, so two signups at once send one
   email. Signing up again after unsubscribing clears `unsubscribed_at`.

**Tokens.** A subscriber's confirm and unsubscribe tokens are an HMAC of their id with
`BETTER_AUTH_SECRET`, so every email ever sent keeps working. Only SHA-256 hashes are stored.
Download tokens are 32 random bytes per request, also stored as a hash. Rotating
`BETTER_AUTH_SECRET` breaks old confirm and unsubscribe links.

**The links** (`apps/web/src/features/audience/landing.tsx`):

| Page | Calls | Says |
| --- | --- | --- |
| `/email/confirm?token=` | `POST /api/audience/confirm` | "You're subscribed". Tracks `subscription_confirmed` only when the answer has `confirmedNow`, so reopening the link doesn't count again. With `open` (a paywall's link), it says whether the browser opened; a link for an address already confirmed says "You can read on" or "This link has run out" instead. With `next`, the button is "Open your result" for a tool's result or "Keep reading" for a site page |
| `/email/unsubscribe?token=` | `POST /api/audience/unsubscribe` | "You're unsubscribed", with a Resubscribe button (`POST /api/audience/resubscribe`) |
| `/email/download?token=` | `POST /api/audience/downloads/open` | The download's title and a button to it; records the first open and confirms a pending opt-in |

The pages post the token rather than acting on a `GET`, so mail scanners that prefetch links
don't confirm or unsubscribe anyone. Every action is idempotent. A bad token shows a calm "This
link isn't valid" page. Each route's `head` sets its title and `noindex`, and `email` is in
`appPaths` (`packages/contracts/src/seo.ts`), so the server sends the plain shell with
`noindex` and robots.txt disallows `/email/`.

**One-click unsubscribe.** `POST /api/audience/unsubscribe/one-click?token=` is the RFC 8058
endpoint for mail clients (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`). Loops'
transactional API doesn't let us set those headers, so the unsubscribe link is passed to each
template as `unsubscribeUrl` for its footer. If you move to a provider that sets headers, point
`List-Unsubscribe` at this endpoint.

**Enquiries** (`contact`). The honeypot and `contactFillMs` (2.5 s) catch bots the same way. The
enquiry is stored, then the `enquiry` email goes to `CONTACT_EMAIL`, or to every user with the
admin role when it is unset. The email's `url` opens the enquiry in Admin → Audience, `replyTo`
is the visitor's address, and `subject` and `body` carry the topic and message. The admin page
fetches a linked enquiry by id (`GET /api/admin/audience/enquiries/{id}`) when it isn't on the
list's current page.

**Downloads** (`requestDownload`). An unknown slug is a 404 ("This download isn't available
right now"). Otherwise a request row is stored and the `download` email sends the link and the
download's `title`. With the opt-in box ticked, the address becomes `pending` with that consent
line and opening the link confirms it. `sendDownload` is the same send for a form's download
step, after the form's own bot checks: it answers `sent`, `missing` (no download has the slug)
or `unsent` (the email didn't go), and the step records that as sent, skipped or failed.

**Spam.** Besides the honeypot and fill time, the public forms and a paywall's "Free with your
email" share one rate limit per address, an IPv6 /64 counted as one (`publicForms()`, keyed by
`addressBlock`): `publicPosts` (20) per `publicWindowMs` (10 minutes). Over it, the API answers
429 and the form says so, keeping what was typed. The token routes aren't limited; their tokens are
too long to guess.

**Email delivery.** Audience emails go through the Loops sender (see [Email](email)) with five
kinds: `confirmSubscription`, `download`, `enquiry`, `toolResult` (a free tool's result, on
the download template unless `LOOPS_TOOL_RESULT_TEMPLATE_ID` is set) and `paywallLink` (the
link that opens a browser for an address confirmed before, only on its own template,
`LOOPS_PAYWALL_LINK_TEMPLATE_ID`: unset, it isn't sent and the server logs that once). A failed
or unconfigured send never fails the form. In development, an email whose template isn't set is
logged with its link ("Audience email not sent: its Loops template isn't set"), so the flow can
be tested without Loops. Admin → Audience warns while the confirmation, download, enquiry or
paywall-link template is missing (the overview's `email`).

**Loops audience sync.** With `LOOPS_AUDIENCE_SYNC=true` and `LOOPS_API_KEY` set, confirming
puts the contact in Loops (`PUT /api/v1/contacts/update`, `subscribed: true`, with the
source). Unsubscribing an address that once confirmed sets `subscribed: false`; one that never
confirmed was never sent, so it isn't added. Deleting a subscriber in Admin → Audience removes
them from Loops too (`POST /api/v1/contacts/delete`). A failed sync is logged and never undoes
the change. Transactional sends still use `addToAudience: false`.

**The follow-up sequence (PRD 42).** With the sync on, confirming also sends Loops an event,
`POST /api/v1/events/send` with `eventName: "subscribed"` and `eventProperties.source`, right
after the contact is updated and only on the confirm that changed the status. The starter has
no scheduler: build the sequence as a loop in Loops triggered by that event, branching on
`source` if you want (recipe below).

**"Email me this" on a tool (PRD 42).** `POST /api/audience/tools/email` takes the tool's slug,
its inputs as a query string and an address, on the forms' shared rate limit. The server keeps
only number values under plain keys (`toolResultPath` in contracts) and emails the tool's
address with them; the subscriber row gets source `tool:<slug>` and no consent, so it isn't
listed as a subscriber. With the consent box ticked the address is also signed up, and the
email's link is the confirm link with `next=/tools/…`: the confirm page then offers "Open your
result" instead of "Go to the site" (`next` must pass `isToolResultPath`, or be a path on the
site, which a paywall's links use and which offers "Keep reading").

**Events.** The site tracks `subscribed` (with `source`), `subscription_confirmed`,
`enquiry_sent` (with `topic`), `download_requested` (with `download`) and
`tool_result_emailed` (with `slug` and `subscribed`). All five are goal events, so experiments
and Admin → Analytics can count them.

**What they told us (PRD 95, part B).** A question turned on for it (`audience: true`, which the
starters' "Which best describes you?" (`role`) and "How did you hear about us?" (`heard_from`)
come with, or any text, number, choice, rating or hidden question an admin turns on) is saved on
the browser's `audience_properties` row when its form is sent, under its key, the newest answer
winning (`createAudienceProperties` in `modules/audience/properties.ts`, a forms `onSubmitted`
listener that also hears the visitor id). Nothing is saved without a visitor id (the cookie
banner hasn't cleared the browser, or a bot), nor from a form that keeps only its answers. The
row takes the form's email answer or the signed-in account's address. An address sent later in
the same browser gives a row without one that address too: from any form (the newsletter
overlay), or the newsletter signup (`linkEmail`, once the address is a subscriber). Admin →
Audience shows them under **What they told us** on the subscriber with that address, or signed
in to an account with it (`forEmails`), and the export adds a column per key. `typed` marks what
a read-only account doesn't read, as in the form's inbox (`typedAnswer` in
`modules/forms/privacy.ts`: anything but picked choices and ratings, or Other's box); it sees
those as "Hidden in the demo" (`propertiesShown`). Deleting a subscriber deletes every row
`forEmails` would show beside it.

**Admin.** Every `/api/admin/audience/*` route sits behind `requireAdmin`, which checks the
user's `role` on the server. The writes (mark an enquiry handled or new, delete a subscriber,
create, edit and delete a download) each have an audit rule in `modules/audit/actions.ts`. The
CSV exports take the same filters as the lists.

**The site template.** The footer has a signup (`source: "footer"`), the contact page posts to
the server, and the guides page offers the launch checklist through `GatedDownload` (slug
`launch-checklist`, file `apps/web/public/downloads/launch-checklist.html`). Each guide also
ends with the launch checklist as a content upgrade (PRD 106), an In place overlay whose form's
download step sends it. Installing that form (Install site template, `site:reset` or the site
patch) adds the download too, as `template_download_launch_checklist`, unless the site already
has one at its address or the audit log shows a person deleted it (`download.deleted`). Without
the form, the Downloads tab offers to add it while it's missing, and the block shows a note in
the editor.

### Environment

All are server variables, optional, in `apps/server/src/config/env.ts`:

| Variable | Used for |
| --- | --- |
| `LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID` | the double opt-in email: `url` (confirm) and `unsubscribeUrl` |
| `LOOPS_DOWNLOAD_TEMPLATE_ID` | the download email: `url`, `title` and `unsubscribeUrl` |
| `LOOPS_ENQUIRY_TEMPLATE_ID` | the owner's enquiry notice: `url`, `name`, `subject`, `body` and `replyTo` |
| `LOOPS_TOOL_RESULT_TEMPLATE_ID` | a tool's emailed result: `url`, `title` (the tool) and `unsubscribeUrl`; unset, the download template |
| `LOOPS_PAYWALL_LINK_TEMPLATE_ID` | a paywall's link that opens another browser for a confirmed address: `url`, `title` (the page) and `unsubscribeUrl`; unset, not sent (see [Email](email) for its copy) |
| `CONTACT_EMAIL` | where enquiries go; unset, every admin gets them |
| `LOOPS_AUDIENCE_SYNC` | `true` copies confirmed subscribers to the Loops audience and sends the `subscribed` event |

## Where it lives

- `packages/contracts/src/audience.ts`: limits, statuses, input and DTO schemas,
  `templateDownload`.
- `packages/db/src/schema/audience.ts` and `packages/db/drizzle/0017_audience.sql`: the tables;
  `0107_audience-properties.sql` adds `audience_properties`.
- `apps/server/src/modules/audience/properties.ts`: answers saved as properties, linked to an
  address, read beside subscribers and erased with them.
- `apps/server/src/modules/audience/service.ts`: signups, tokens, enquiries, downloads, sync,
  admin queries.
- `apps/server/src/modules/audience/routes.ts`: public routes, the rate limit and the admin
  routes.
- `apps/server/src/modules/auth/email.ts`: the audience kinds and their variables.
- `apps/web/src/features/audience/`: the email form, contact form, landing pages, Admin →
  Audience, queries and API calls.
- `apps/web/src/features/site/blocks/audience.tsx`: `EmailSignup` and `GatedDownload`.
- `apps/web/src/features/site/blocks/global.tsx`, `blocks/home/contact.tsx`,
  `blocks/pages/contact.tsx`: the footer signup and the contact sections.

## Change it

### Add a download

In Admin → Audience → Downloads, choose New download. Give it a title, a slug and the file's
address: put the file in `apps/web/public/downloads/` and use `/downloads/<file>`, or use an
`https` link to storage. Then add a `GatedDownload` block to a page and set its slug in the
Style panel.

### Track signups from a new place

Give the block's Source tag a name (`pricing`, `blog-end`). It is stored on the subscriber, sent
with `subscribed`, and filterable in Admin → Audience.

### Write the Loops templates

Publish three transactional templates in Loops with the variables in the table above. The
confirmation's button is `url`; say the link confirms the subscription. Put `unsubscribeUrl` in
the footer of the confirmation and download emails. The enquiry notice can use `subject` as its
subject line and `replyTo` as Loops' reply-to. A tool's result goes out on the download template
until you publish a fourth one for `LOOPS_TOOL_RESULT_TEMPLATE_ID` ("Your result from `title`").
A site with "Free with your email" paywalls also needs one for `LOOPS_PAYWALL_LINK_TEMPLATE_ID`,
with an "If this wasn't you, ignore this email" line (the suggested copy is in [Email](email)).

### Build the follow-up sequence in Loops

1. Set `LOOPS_AUDIENCE_SYNC=true` so confirmed subscribers and the `subscribed` event reach Loops.
2. In Loops, create a loop triggered by the event `subscribed`.
3. Add the emails and waits: a welcome now, the most-read guide after two days, a nudge to the
   product after a week. Branch on the event's `source` to fit where they came from:
   `footer`, `download:<slug>` or `tool:<slug>`.
4. Confirm a test address on the site and check the loop's activity in Loops.

## Rules

- Never send to an address before it confirms, except the download or tool result it asked for.
- Never log an audience email's link outside development.
- Rejected bot posts must look successful; never tell a bot why it failed.
- Keep the email-link pages free of `window` and `document` during render, and keep `email`
  in `appPaths`.
- Admin routes check `role` on the server; every admin write needs an audit rule.
- Tests never send email: pass a fake `sendEmail` and `transport`.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/audience.test.ts`: bot checks.
- `tests/integration/audience.test.ts` (needs `TEST_DATABASE_URL`): signup, resend window,
  already-subscribed, confirm, unsubscribe and one-click, resubscribe, enquiries to the owner,
  downloads and opt-in, the rate limit, sync, admin access, filters, CSV and audit.
- `cd apps/web && WEB_PORT=4600 npx playwright test tests/e2e/audience.spec.ts`: the footer
  signup states, the contact form, the gated download, the three landing pages and Admin →
  Audience, at desktop and phone widths.
- Locally without Loops: sign up in the footer, copy the confirm link from the API log and open
  it.
