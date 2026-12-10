---
title: Email
summary: Every email through one provider, Resend by default or Amazon SES, and every email drawn in one design set in the email editor's Styles. Campaigns, templates and automation emails are built in the page editor, with blocks made for email. Account mail (resets, verification, sign-in links, invitations, orders, forms, courses and the rest) goes from EMAIL_FROM on a mail. subdomain, each kind a React Email template in packages/emails that admins can reword, and the newsletter from news.; bounces for both come back on one webhook. Admin → Emails lists every email the product sends in one list, laid out like Admin → Pages: account mail, newsletter, campaigns, automations and templates, each row with who it goes to, whether it's on and when it last went, or a grid drawing each email live. Campaigns and Templates are views of it; templates are what posts, campaigns and automation emails start from, written with buttons, cards and two columns. Also how to change a template or add a kind.
area: Platform
order: 12
---

## What it does

One email provider sends everything the product emails: Resend by default, or Amazon SES. There
are two streams, each from its own subdomain, so one can't hurt the other's reputation:

- **Account mail** goes from `EMAIL_FROM`, an address on a `mail.` subdomain such as
  `Acme <hello@mail.acme.com>`. It covers 20 kinds of email: password resets, email verification
  (also used for email changes), sign-in links (magic links), organisation invitations, affiliate
  notices, notices to admins, the [Audience](audience)'s confirmations, downloads, enquiries,
  tool results and paywall links, [Forms](forms)' notices and auto-replies, [Store](store)
  orders, [Courses](courses)' emails to students, gift memberships ([Billing](billing)),
  review requests ([Verified reviews](reviews)), [Events](events)' registrations, tickets and
  the email after an event, and [Bookings](bookings)' confirmations, moves and cancellations.
- **The [Newsletter](newsletter)** goes from its own sender on a `news.` subdomain, set in
  Admin → Newsletter → Sending. Its broadcasts and welcome emails carry one-click unsubscribe and
  their own suppressions.

Each kind of account email is a React Email template in `packages/emails/src/templates/`, in
the repo. Admins can redesign any of them without a deploy (PRD 146, part C): each opens on the
email editor's canvas at `/admin/email/templates/<kind>`, as blocks made from what it sends now,
with the subject line and preview text in the top bar. Changes are a draft until **Publish**; a
published design is what the next email of its kind sends, and a kind that's never designed
sends its words (an edit saved before part C, or the template in code). **Start over** goes back
to the template in code. There are no templates to publish anywhere and no per-email settings: with a provider and
`EMAIL_FROM` set, every kind sends, so magic links, order confirmations, course emails and the
rest are all on together. Account mail never adds anyone to a marketing list.

**One design for every email (PRD 145, part A).** Every email the product sends is drawn in one
frame: the 20 account kinds, newsletter posts and welcome emails, automations' emails, and the
reports and audits that go to admins. The email editor's **Styles** tab sets it for the site
(open any email; there's no sample email: `/admin/email/design` redirects to the list, and
admin search's "Email styles" opens the password reset at
`/admin/email/templates/resetPassword?tab=styles`): a logo,
an accent colour for buttons and links, background and card colours, text colour, heading and
body fonts (each with an email-safe fallback stack), the buttons' shape (square, rounded or
pill), and a footer with the postal address and up to eight social links. Until an admin saves
one, it's made from the site's own published styles and app icon, so a new site's emails already
look like it; **Use the site's styles** goes back to that. A colour that wouldn't read is
refused with the reason ("Text on the card is 1.58:1; it needs 4.5:1 to read…"). The canvas
redraws as it changes, on the email open (any campaign, template or automation email, or the
sample), in the editor's Desktop, Phone, Dark and Images off views. A typed colour takes as soon
as it's a whole `#rrggbb`, and a typed logo width as soon as it's a whole number from 24 to 240
(leaving the field or Enter brings it into range). A font name that isn't letters, digits and
spaces says so under the field, and the footer names what to fix ("Fix social link 1 above to
save."). **Save styles** changes every email, not only the one open; until it's pressed the top
bar says "Styles not saved". By keyboard nothing drops the focus: Save and Discard leave it on
the footer's line, removing a social link on the next link (else **Add a link**), adding one on
the new link's network, and shutting the logo picker on **Choose a logo**.

**Emails built like pages (PRD 146).** A campaign, a saved template, an automation's email, an
account email, a newsletter post designed on the canvas (part C) and a message to an event's
attendees ([Events](events), PRD 147 part C2, from the event's People tab) open in the site's
page editor in email mode: the same canvas, Insert, Layers, Style panel,
undo, drag and keyboard, with blocks made for email. The canvas is the 600px email on the
inbox's grey, drawn by the same renderers the server sends with, in four views: **Desktop**,
**Phone** (columns stack, as on a phone), **Dark** (as a mail app's dark mode draws it) and
**Images off** (each picture's alt text in its place).

- **Insert** has **Layout** (a section, two or three columns, a divider, space), **Content** (a
  heading, text, an image, a button, the social links), **From your site** (a card for a
  published post or a product on sale) and, in an automation's email or a message to an
event's attendees, **Personalise**: a
  `{{first_name}}` chip, drawn as "Sam" on the canvas, put where you're typing or added as
  "Hi {{first_name}},". An event's emails (its account emails and its messages to attendees)
  list the event's fields after it, under their groups (Event, When, Where…), each with its
  value for the event the canvas previews (see **An event's fields in its emails** below). Text
  and headings are typed in place (double-click); a block's other settings are in the Style
  panel.
- **Typing `{{`** in an email's words lists the values Personalise offers, each with its
  sample ("First name · Sam"), narrowed by what follows (`{{fir`, `{{event.wh`, or a word of
  its label or another word for it, "venue" for Where's fields):
  arrow keys choose, Enter or Tab puts the whole `{{name}}` in, Escape closes the list and
  keeps what's typed. It works on the canvas while typing in place, in the Style panel's words
  (the context `PanelTokenContext` marks them) and in the subject line and preview text. It's
  the page editor's `{` list for an item's fields (`TokenSuggest` in
  `apps/web/src/components/token-suggest.tsx`), mounted by `EmailVariableSuggest` in
  `email-editor.tsx` with `wordVariables`: the same list as the Personalise chips, so an
  account email's `{{url}}` and `{{body}}`, which have their own blocks, aren't offered. An
  email with no values (a campaign, a template) lists nothing.
- Every email ends with **the footer**: why they're getting it, Unsubscribe and the postal
  address. It's never deleted, cut, moved or duplicated; double-click it to add a note of your
  own. Duplicate asks the parent first, as paste does, so a row's column isn't duplicated into a
  fourth (a row with more than three columns is a check that stops the send, since an email
  draws three).
- The top bar has the **subject line** and **preview text**, typed in place with how many
  characters are left, **From** (read-only, set in Newsletter → Sending, in the Style panel
  with nothing chosen), **Inbox preview** (the email as Gmail and Apple Mail list it) and
  **Send me a test** (with "Test" in the subject). A campaign has **Schedule** and **Send**
  (and **Unschedule** once scheduled); a template and an automation's email **Save**.
  Everything else saves as you go: the subject line a moment after typing stops, and at once on
  Back or when the editor closes (leaving the page while it waits asks first). A subject line
  whose save fails stays waiting: the top bar says "Subject line not saved", leaving asks first,
  and the next change or Publish tries again. Email styles changed and not saved ask before
  leaving too. The size check renders only once the canvas has its tree.
- **Checks** lists what stops it sending (no subject line, a button without words or a link, a
  link or picture that isn't a page on the site or an `https://` address, an empty email) and
  what's worth a look (no preview text, an image without a picture or alt text, a card with
  nothing chosen, colours that don't read, and an email over 90KB, near where Gmail cuts it
  off at 102KB). Each row goes to the block or
  field. Schedule and Send refuse while a check stands, say which and go to it.
- An email that was words only (Markdown) opens as blocks made from its words
  (`emailTreeFromMarkdown`: every word kept, `{{first_name}}` still filled, long writing over
  sections of up to 60 blocks), and is saved as blocks once the canvas changes; a new name or
  subject alone leaves it words. Using a template that was built with blocks starts the
  campaign or automation email with a copy of them, and a newsletter post (written, not built)
  with their words: a designed template's Markdown is written from its blocks
  (`emailTreeMarkdown`) when it's saved and read.
- A scheduled campaign opens shut ("Unschedule it to change it"), a sent one shut with its
  **Results** tab, a starting template shut with **Save a copy**, and an automation's email
  shut while the automation is on. The demo login reads everything and changes nothing: its
  subject line, Results and canvas are shut too. A shut canvas takes only the keys that move
  the selection or copy a style.
- On a phone the panels come up as sheets over the canvas (Insert from the top bar, Style from
  the canvas toolbar), and the subject line is behind the envelope button. Look's **Open
  Styles** hides while Styles is open beside the canvas, and a control in Styles scrolls clear of
  the sticky Save footer as it takes focus. The email editors are `React.lazy` chunks, as the page
  editor is (`lazyRouteComponent` inside `AdminGate` threw React's `use()` error on the first
  key press).
- In the list, an email's second line and its recipients show two lines before cutting off, and
  "Last sent" wraps below 1024px so it can't squeeze "Goes to".
- **An account email** (part C) opens as itself: its draft, or what it sends now made into
  blocks (`emailTreeFromTemplateHtml`: headings, paragraphs, lists, quotes and dividers; the first
  link to `{{url}}` becomes the **action button**, a paragraph of only `{{body}}` the
  **message**). Its **Personalise** chips are the values that kind is given (`{{name}}`,
  `{{siteName}}`…, drawn with sample values), and From your site isn't offered. The action button
  and the message are locked layers (`custom.slot`): neither can be deleted or cut, nor a section
  or row holding one, and the button's link isn't in its settings, only its words and look. The
  message block draws a sample message as it sends ("Message, as it sends"): the blocks the
  server writes for it when it has some (the after-event email's "How was it?" row of scores,
  a ticket's QR codes), drawn by the email's own `Words` in the canvas's look, read-only, its
  links drawn, not followed; else its HTML, else its text. The sample ticket isn't there, so
  the design route sends its QR code inline, a GIF made by `ticketQrGif` from the sample
  ticket's page (`canvasSampleBlocks`); the preview and test send keep its address, so the size
  check measures the email as it's sent. With Images off, a picture in the message is its alt
  text in its place, as an image block's is (`SampleMessage`). Checks says when
  one is missing, when a `{{value}}` isn't one this kind has ("it would arrive as braces"), and
  when the subject is empty. The top bar has **Publish** (shut until the draft differs from what
  sends), **Discard changes** (back to what sends; the draft stays in History) or **Start over**
  (back to the original, the template in code, at once), each asked first and each an icon
  with its name, so the saved state beside them is never cut short. Enter and Escape in the
  subject line or preview text keep the focus there (on the page, Backspace would delete the
  chosen block). The Style panel with
  nothing chosen says what's in use now (its design, its written words or the original), whether
  there's a draft, and who published it when. While email isn't set up it also says "Off" with
  the list's reason, and **Send me a test** is shut with that reason. Its **Sending** section
  says account mail goes from `EMAIL_FROM` (with the account domain once one is set), set where
  the server runs, not the newsletter's sender in Newsletter → Sending.
- **A newsletter post** (part C) is designed from the post editor's **Design it on the canvas**,
  full window at `/admin/newsletter/<id>/design`, starting from blocks made from its words. It
  saves as it goes (Save says so); publishing and sending stay in the post editor. A post with a
  paywall break isn't offered the canvas (the server refuses one too), and a scheduled or sent
  one opens shut. See [Newsletter](newsletter).
- **An abandoned checkout's email** (PRD 151, an automation email whose trigger is
  `checkout_abandoned`) has two values of its own, as an account email does
  (`checkoutEmailSlots` in `packages/contracts/src/store-recovery.ts`, which Checks and
  `flowProblem` read): `{{url}}`, the resume link, under Personalise as **Resume link** (drawn
  linking to `/cart`), on the starter's **Return to your cart** button; and the message block,
  which the server fills for each person with their cart (`checkoutRecoveryMessage`: the lines
  at today's prices, what's left out, the total and, when the step makes one, the code). The
  canvas, a preview and a test draw an example cart there (`checkoutExampleMessage`, with an
  example code while the step has one), so the email is itself, never a sample. The message is
  inline Markdown, drawn as a body text block in the email's styles (`DesignedMessage`, a
  `DesignKit`'s `messageMarkdown`; `KitMessage` on the canvas), and in the text part as its
  words (`designedMessageText`). An email kept as words only puts the message in place of a
  paragraph of only `{{body}}`, its single line breaks kept. See
  [Store](store#abandoned-checkouts).
- **History** (part C, every email but a starting template; the History button is the dialog's
  trigger, so closing it puts the focus back on it): a version is kept for each stretch
  of one person's saves (10 minutes apart at most), and each publish, send and restore, up to
  100 per email. Each shows who, when and what changed ("Changed 2 blocks, subject"), drawn as
  it arrived, alone or **Beside now**. **Restore** puts it on the canvas (an account email's
  draft) and is kept as a version itself.
- **Comments** (part C): pinned on the canvas and mentioned as on a page (the Comment tool, the
  panel, unread dots); see [Site editor](site-editor).
- **Share** (part C) makes a link to the email as it would arrive, at `/preview/email/<token>`,
  for 1, 7 or 30 days, for anyone without signing in, drawn by the server when it's opened in a
  frame with no scripts; never indexed. Revoke it in the same dialog. History and Share are in the
  top bar on a wider screen.

**Admin → Emails** (PRD 146, part B) lists every email the product sends in one list, with the
same table, toolbar and grid as Admin → Pages, grouped by stream: **Account emails** (resets,
sign-in links, receipts and the other kinds), the **Newsletter** (posts and welcome emails),
**Campaigns**, **Automations** (each journey's emails and the reports recipes send admins) and
**Templates**. Each group folds away (the folds last the visit, so coming back from an email
finds the list and its scroll as they were; while searching, every group with a match is open
and its heading is only a heading), and its heading says in one plain line what it is and when
it sends (`emailListStreamLabels` in `packages/contracts/src/email-list.ts`). Each row says who it
goes to, whether it's on (or why it's off: email isn't set up, a recipe is off), and when it last
went, with a sent post's or campaign's people, opens and clicks. Account emails say "Not
tracked" there: they go the moment someone needs them and their sends aren't kept one by one.
When every email in a group is off for the same reason, a line under the group's heading says
so ("Each one is off: …", `OffLine` in `emails.tsx`), in rows and the grid and in the group's own
view, not each row; the newsletter's emails held to the test list (`emailListBlockedNote`) are
left to the sending alert, which names the streams it holds back ("Newsletter, campaign and
automation emails…", or the view's own stream). In a view, only that view's tab is current, and
on a phone it is scrolled into sight. Templates are badged **Built in** or **Your team's**, and
an unedited one was last sent "Never". The grid's live renders draw each email in its light
scheme, as the editor's Desktop view does. Each email is one row or card, and the
whole of it opens the email (there is no "Edit the words" and no Design button: the styles are in
every email's editor): an account email at `/admin/email/templates/<kind>`, a post in the
newsletter's editor, a recipe or the welcome emails, and a campaign, an automation's email or a
template in the email builder (`emailHref` in `list-queries.ts`). The builder's Back returns to
the list's Campaigns or Templates view; an account email's **Back to emails** returns to the
list as it was last shown, its search, view and layout (`shownListSearch` in `list-search.ts`),
with the focus on the email just left.
Each row's **⋯** (shown at rest, as Pages' rows show theirs) has **Send me a test** (account emails
and reports), which sends it to you with sample values or says email isn't set up, and a saved
template's **Rename** and **Delete**. The grid
draws each email live in the design as it scrolls near, four at a time. The tabs above the list
show one stream alone; **Campaigns** and **Templates** are two of them, and the view, the search
and the grid are kept in the address (`/admin/email?view=campaigns&layout=grid`).
`/admin/email/campaigns` and `/admin/email/library`, their old pages, lead to those views.
**New** starts a campaign or a template, and links to Newsletter and Automations for a post or
an automation (in Campaigns or Templates it makes one of those straight away). A post narrowed
to a segment says the segment in Goes to, and a send cancelled part way keeps the people it
reached, its opens and its clicks. A campaign (PRD 145, part C) sends one email
to a segment of people from the newsletter's sender; [Newsletter](newsletter) has how. The demo
login reads the list and the grid, with no New or ⋯ menus.

**Templates and email blocks (PRD 145, part B).** A newsletter post or an automation's email can
start from a template: six starting ones (an announcement, a product update with screenshots, a
digest of the latest posts, an offer with a code, an event invite and a plain letter), drawn
from what the site has, and any email an admin saved with **Save as a template** (a post's More
actions menu, or the button on an automation's email), or made from **New → Template** in
Admin → Emails. Both are in Admin → Emails' **Templates** view, each drawn live in the design,
where a saved one is renamed or deleted.
Changing a template later never changes what started from it. Their words, and any post's or
automation email's, can hold email blocks beside Markdown's own image, quote and divider: a
**button**, a **card** for a published post or a product on sale (its picture, name, summary or
price, and a link), and **two columns** that stack on a phone. Type `/` in the editor to add
one. On the site a post's blocks read as plain links.

Email is optional. Without a provider or `EMAIL_FROM` the app runs, nothing throws, and each
feature says email isn't set up: the sign-in page leaves out magic links, Admin → Audience says
"Email isn't set up", and Admin → Setup names the settings to add.

**One caveat with Resend.** Resend's suppression list covers the whole Resend account, not one
domain. Someone who marks the newsletter as spam also stops getting account emails from Resend,
password resets included, until the suppression is removed in Resend's dashboard. SES keeps an
account-wide suppression list too, so the way round it is a separate provider account for account
mail.

## How it works

`createEmailSender(env, transport)` in `apps/server/src/modules/auth/email.ts` returns one async
function that takes a `TransactionalEmail`: an `EmailData` (from
`packages/contracts/src/emails.ts`) plus the `kind` and the address it goes to.

```ts
type TransactionalEmail = EmailData & {
  kind: EmailKind; // one of emailKinds, below
  email: string; // who it goes to
};

type EmailData = {
  url: string;
  name: string;
  organizationName?: string;
  subject?: string;
  body?: string; // plain text; blank lines start paragraphs
  html?: string; // HTML made by the server (an order's table, a weekly report), shown in place of body
  unsubscribeUrl?: string;
  title?: string;
  replyTo?: string;
};
```

It renders the kind's template with `renderEmail(kind, data, brand, edit)` from
`@repo/emails`, which gives a one-line subject, the HTML and a plain-text part made from the same
tree, so the two never disagree. The brand is the site's name (`APP_NAME`) and address
(`APP_ORIGIN`), shown at the top and in the footer with why the email came, plus `design`: the
email design (below), from `currentEmailDesign()`, which travels inside the brand. It then hands one message to the shared
transport (`apps/server/src/modules/email/transport.ts`):

- from `EMAIL_FROM`, to the address, with `replyTo` when set (enquiries and form notices use the
  visitor's address);
- a `List-Unsubscribe` header when the email has an `unsubscribeUrl`, which the footer also
  shows ("Unsubscribe", or "Stop these reminders" on course reminders);
- tagged `stream=account`, so the provider's events for it can be told from the newsletter's.

The kinds, their templates and who sends them:

| Kind (`emailKinds`) | Template | Sent by |
| --- | --- | --- |
| `resetPassword` | `reset-password.tsx` | Better Auth, from `/forgot-password` |
| `verifyEmail` | `verify-email.tsx` | Better Auth: sign-up, a resend from `/account`, an email change |
| `invitation` | `invitation.tsx` | organisation invitations (`organizations/plugin.ts`) |
| `magicLink` | `magic-link.tsx` | the `magicLink` plugin: "Email me a link instead" |
| `affiliate` | `affiliate.tsx` | the affiliate program's notices ([Affiliates](affiliates)) |
| `notice` | `notice.tsx` | notices to admins: the experiments digest, automations, comment mentions; "your data export is ready" ([Auth and organisations](auth-and-organisations)); also the hooks' welcome example |
| `confirmSubscription` | `confirm-subscription.tsx` | the audience's double opt-in |
| `download` | `download.tsx` | a gated download's link |
| `enquiry` | `enquiry.tsx` | the contact form, to `CONTACT_EMAIL` or every admin |
| `toolResult` | `tool-result.tsx` | a free tool's emailed result |
| `paywallLink` | `paywall-link.tsx` | a paywall's link that opens another browser for a confirmed address |
| `formNotification` | `form-notification.tsx` | a form's "Email the team" |
| `formReply` | `form-reply.tsx` | a form's "Reply to the sender" |
| `order` | `order.tsx` | the store's confirmations, shipping, refunds and download links |
| `course` | `course.tsx` | course emails and import invitations ([Courses](courses)) |
| `review` | `review.tsx` | the ask for a review after an order or a finished course, once per person per thing, with a link that stops them, and the note to a reviewer whose review a moderator hid (`reviews/mail.ts`, [Verified reviews](reviews)) |
| `gift` | `gift.tsx` | a gift membership's link to its recipient, on the giver's chosen day (`billing/gifts.ts`, [Billing](billing)); its "ending soon" invitation goes as a `notice` |
| `event` | `event.tsx` | an event's registration: the confirmation, reminders, a cancellation or new time, a waitlist place ([Events](events)) |
| `ticket` | `ticket.tsx` | an event's tickets, one email per attendee with a QR code per ticket, the apology when a lapsed checkout's places were sold, and requests and waitlist mails, whose footer `ticketReason` picks; and ticket holders' reminders a day and an hour before and a new time (`events/tickets.ts`, [Events](events)) |
| `eventFollowUp` | `event-follow-up.tsx` | two hours after an event: thanks for coming (or joining) with "How was it?" as five score links (the `choices` block), or a sorry we missed you to a ticket holder who wasn't let in; the replay or the event's page, and what's next (`events/follow-up.ts`, [Events](events)) |
| `booking` | `booking.tsx` | a booked session confirmed, moved or cancelled, in the booker's time zone with the meeting link, a button to the booking's page and its .ics attached, and the host's note of each (`bookings/service.ts`, [Bookings](bookings)) |

Each template uses the fields it needs. `subject` and `body` carry the words for notices,
enquiries, form emails, orders and course emails; `html` replaces `body` where the server made
a table or report; `title` is a download's, tool's or page's title; `organizationName` names
the organisation on an invitation.

Failure handling:

- Without a provider or `EMAIL_FROM`, a send throws a Better Auth `APIError`
  `SERVICE_UNAVAILABLE`: "Email delivery is not configured. Contact your administrator."
- If the provider refuses the email or never answers, it throws `SERVICE_UNAVAILABLE`: "Email
  delivery failed. Please try again later." The provider's response is never put in the error.
  The error's `retryable` (read with `emailFailureRetryable`) is true when trying again later
  could work: the provider was busy (429), had a fault (5xx) or didn't answer. The course
  emails retry on it, three tries in all; any other refusal fails the same way every time, so
  they don't.
- A caller can pass `{ idempotencyKey }` as the second argument; without one, each send gets a
  random key. Resend sends one email per key and keeps keys for 24 hours, so a retried email
  with the same key is sent once. The course emails use `course-email-<id>`. SES has no such key.

Who calls it:

- `createAuth` (`modules/auth/auth.ts`) builds one sender and passes it to
  `emailAndPassword.sendResetPassword` (`resetPassword`),
  `emailVerification.sendVerificationEmail` (`verifyEmail`) and the `magicLink` plugin's
  `sendMagicLink` (`magicLink`). The magic link's `url` is
  `${BETTER_AUTH_URL}/api/auth/magic-link/verify?token=...`, valid once for 5 minutes.
- Sign-up sends `verifyEmail` itself (`sendOnSignUp`) only while `emailConfigured(env)` is
  true. Better Auth sends it after the account is committed and logs a
  failure, so sign-up never fails on email.
- `emailConfigured(env)` says whether email can be sent: a provider (Resend or SES) and
  `EMAIL_FROM` are set. Every kind has its template, so they're ready together.
  `GET /api/auth-methods` uses it to tell the sign-in page whether magic links,
  verification and password reset work.
- `createOrganizationPlugin` (`modules/organizations/plugin.ts`) gets the same sender and sets
  `sendInvitationEmail` only while email is set up. Otherwise invitations are created without
  email, and owners and admins share the link (`/invitations/<id>`) from Members in
  organisation settings (Copy link).
- The audience, forms, store, courses, affiliates, automations, comments and the experiments
  digest each get a sender passed in. The buyer's hooks get `createTemplateEmail`, which sends a
  kind by its name (see [Hooks and guards](hooks)).

**Without email set up.** Password reset answers with the usual "if this account exists"
message but sends nothing. Verification and email change requests return 503 with "Email
delivery is not configured. Contact your administrator." Other features say so where they're
used, for example a course import's "Email isn't set up on the server, so no invitations can
go.", and automations and comment mentions record "Email isn't set up on this server: add
RESEND_API_KEY and EMAIL_FROM to send it" (naming whatever is missing for the provider
chosen, from `emailSetupHint`, so SES's keys and region when `EMAIL_PROVIDER=ses`). The store's
order emails and course invitations say the same, and Admin → Audience lists the settings
(`email.settings` in its overview). At start-up `apps/server/src/index.ts` calls
`missingEmailSettings(env)` and, if anything is missing, logs a warning naming it: "Email isn't
set up: account emails (password resets, verification, invitations, orders and the rest) won't
send". Admin → Status's email check names the missing settings too (see [Status page](status)).

**Development.** Account mail is never written to the console, and it never uses the
newsletter's development log provider: a reset link nobody can read would only look sent. The
audience is the exception: in development, its emails that can't be sent are logged with their
link ("Audience email not sent: email isn't set up"), so confirmations and downloads can be
tried without a provider. To read reset or verification emails locally, open the preview
server (below), or set `RESEND_API_KEY` and an `EMAIL_FROM` on a domain verified in Resend.

**Admin → Setup.** The Email group has three rows, all read from `missingEmailSettings` and
`emailConfigured`:

- **Account emails.** Missing: "Not set: RESEND_API_KEY, EMAIL_FROM" (whatever is missing), with
  the step "Set RESEND_API_KEY and EMAIL_FROM." Done: "From <EMAIL_FROM> through Resend" (or
  "Amazon SES"), plus " · bounces aren't reported back" and a step to set
  `RESEND_WEBHOOK_SECRET` (or `AWS_SES_SNS_TOPIC_ARN`) while the webhook isn't set.
- **Sign-ups, downloads and enquiries.** Off until account email is set up; then on, with where
  enquiries go (`CONTACT_EMAIL`, or every admin).
- **Sign-in by emailed link.** On once account email is set up.

**Account emails on the canvas (PRD 146, part C).** `createAccountDesigns`
(`apps/server/src/modules/email/account-designs.ts`) keeps one draft per kind in
`email_account_drafts` (design, subject, preview text, who and when; migration
`0159_email-history`). Opening a kind with no draft makes one from what sends now, without saving
it. A save is compare-and-set on the draft's `updatedAt` (`baseUpdatedAt`; an older one is 409).
Publish refuses a design without the parts the kind needs (`emailTreeProblems` with
`accountEmailSlots(kind)`) and adds an `email_templates` row with `design` set, which
`renderEmail` draws in the kind's frame (`designedAccountWords` in
`packages/emails/src/account-design.ts`: each `{{value}}` filled and escaped by the field it's
in, the message drawn whole in the message block's place). Discard deletes the draft; Reset adds
a row with neither words nor design, so the template in code sends at once.

| Route | Does |
| --- | --- |
| `GET`, `PUT /api/admin/email/templates/{kind}/design` | the kind's draft, what sends now, its values and footer, and samples for the canvas (its values, and its message with any blocks); saves the draft |
| `POST …/design/publish`, `…/discard`, `…/reset` | each answers the kind as it is after |
| `POST …/design/preview` | the draft drawn with sample values (`{ subject, html, bytes }`), an event's kinds with the `fields` sent (the previewed event's); saves nothing, so viewers may |
| `POST …/design/test` | sends the draft with sample values to the signed-in admin; an optional `{ fields }` as the preview's |
| `GET /api/admin/emails/{key}/versions[/{id}]`, `POST …/versions/{id}/restore` | any email's history by its key, one version with its HTML, and Restore |
| `GET`, `POST /api/admin/emails/{key}/comments` and the rest | its comment threads, as a page's |
| `GET`, `POST /api/admin/emails/{key}/preview-links`, `DELETE …/{linkId}` | its share links |
| `GET /api/preview/email/{token}` | public: the shared email, drawn as it is now, with `previewHeaders` |

**An event's fields in its emails (PRD 155, part E).** The kinds whose `emailTemplateVariables`
entry names the event as a source (`sources: ["event"]`: `event`, `ticket`, `eventFollowUp`) and
messages to an event's attendees can hold `{{event.title}}`, `{{event.when}}` and the rest of
the fields an event's page designs use, from the one registry in
`packages/contracts/src/data-fields.ts` (part A): dotted names, read by `emailVariablePattern`.
A name after `event.` is any letters, digits, `_` or `-` (`{{event.start_time}}`), so one that
isn't a field is still read: flagged by the checks and blank when sent.
`packages/contracts/src/event-email-fields.ts` turns them into an email's: every field but the
pictures (an email's picture is chosen for it), with `eventEmailValues(event, origin)` giving
each its value as the page formats it (dates in the event's time zone), a description's
Markdown as its plain words, and links absolute on the site (**Register or tickets** is the
page's `#register`); a field the event leaves empty is "". `fillEventFields` and
`fillEventFieldsInTree` fill them (escaped in a text's Markdown), and a name that isn't a field
arrives blank, never as braces. One design per kind is filled per event.

- **Sending.** `createEmailSender` takes a lazy `fields` with each send; it's read only when the
  edit that sends holds `{{event.` (`usesEventFields`), and a lookup that fails is a retryable
  failure. The events module passes `emailFields(event)` (`events/service.ts`: the event's
  public view, cached for ten seconds by id and `updatedAt` so a batch reads it once) to every
  confirmation, reminder, change, ticket, waitlist and after-event send, and to messages to
  attendees, which fill it after `{{first_name}}` (a field's value is never filled again) and
  retry a delivery whose fields couldn't be read. A message's subject and preview text, once
  filled, are one line and capped at 300 characters, as an account email's are (`oneLine` in
  `packages/emails/src/index.ts`): a description or directions can't spill over lines. In
  the design a value is drawn whole: `emailBlockProps` keeps words that are only too long (a
  saved design is held to the limits by `emailTreeSchema`), so a 20,000-character description
  in a text, or a Cyrillic event's calendar link in a button, isn't dropped.
- **Checks.** `withEventFields(slots)` adds the fields to a kind's `accountEmailSlots` and to
  `eventMessageSlots`: a link field can be a button's whole link (`{{event.register}}`), and a
  name that isn't a field is an error that names the nearest ("Did you mean {{event.title}}?",
  `nearEventEmailField`: the name whole, as camelCase, then word by word, so `start_time` finds
  `starts`). Both slots set `envelope`, so `emailEnvelopeProblems` checks the subject and preview
  text the same way: the editor's Checks focus the field, and publishing an account email,
  testing it or sending a message refuses ("Reminder: {{event.titel}}" would go as
  "Reminder: "). A value the email isn't given says how it would arrive: account mail blanks
  any name it reads (`blank: emailReadsVariable`), so a reset email's `{{event.title}}` arrives
  blank while its `{{first_name}}` arrives as braces; a message to attendees leaves anything but
  its first name and the event's fields as braces.
- **The canvas** previews an event's email with the next upcoming event, else part A's sample
  event, named in the **Previewing** bar over it (`PreviewingBar` in
  `apps/web/src/features/editor/event-preview.tsx`, the page editor's, kept in the address as
  `?event=<slug>`). Its chips draw that event's values (an empty one shows its name, faded),
  and the preview and test send carry the ones the draft names as `fields`
  (`eventEmailValuesUsed`, checked by `eventEmailValuesSchema`). A value is capped at 100,000
  characters (`eventEmailValueMax`): a description holds 20,000, and a Cyrillic or Japanese
  event's Google Calendar link percent-encodes past 10,000. Without
  them (a share link, History, an agent's look) the server draws the emails package's sample
  event, the breakfast the kinds' sample messages are about (`packages/emails/src/sample-event.ts`).
  A message to attendees is drawn with its own event's values (`useMessageEventFields`).
- **The demo login** (role `viewer`) never sees a real event's fields: a message's preview fills
  them with "Hidden in the demo" and links with nothing, its footer naming no event either, as
  the events admin hides a title; the canvas does the same. An account email's canvas previews
  with what the event pages' preview answers, which already hides real events from it.

An email's key is `account:<kind>`, `post:<id>` (a campaign or post), `template:<id>` or
`automation:<flowId>:<stepId>` (`emailKey` and `parseEmailKey` in
`packages/contracts/src/email-history.ts`). `createEmailDesigns` (`email/designs.ts`) reads and
writes any of them the same way, for history, share links and the agent tools ([Agent
tools](agent-tools)), keeping each kind's rules. Versions are in `email_versions`
(`email/versions.ts`): the campaign and post routes, the library's and the automations' saves and
every account email write record one; unchanged saves add none. A comment thread or share link
has `email` set instead of `page_id`. Viewers read all of it, with people's names as initials;
every write is audited (`email.account_draft_saved`, `email.account_published`,
`email.account_draft_discarded`, `email.account_reset`, `email.account_test_sent`,
`email.version_restored`, `email.preview_link_created`, `email.preview_link_revoked` and
`email.comment_*`).

**Edits made in the admin (PRD 116, part B).** Admin → Emails saves an edit as a row in
`email_templates` (`packages/db/src/schema/email-templates.ts`): the kind, a version number per
kind, the subject, the preview line, the words as the editor's JSON (`content`), who saved it and
when. A Reset is a row whose `content` is null. The sender looks up the kind's latest row before
each send, through `templateEdit(kind)` in `apps/server/src/modules/email/edits.ts`, which
`app.ts` (and the `jobs:run` and `hooks:fire` scripts) point at the table with
`setTemplateEdits`; with no row, or a Reset, it sends the template in code. If the lookup fails,
or the saved edit won't render, it logs a warning and sends the template in code, so neither a
database fault nor a broken edit ever stops a password reset. A caller can pass `{ edit }` as the sender's second
argument to choose the words itself (the test send does).

`renderEmail(kind, data, brand, edit)` renders an edit inside the kind's own template: the
template's `Layout` draws the frame and `editedWords` (`packages/emails/src/edited.tsx`) draws
the words in its place, through TipTap's static renderer into the same React Email parts the
templates use (a level-1 heading is a `Title`, a button an `Action`, paragraphs, lists, quotes,
dividers, code and columns' contents). So an edited email has the same HTML-and-text pair, the
same footer and the same `List-Unsubscribe` as the template. Variables are written `{{name}}`
and filled with the email's values, escaped like any text:

- Each kind is given only some variables (`emailTemplateVariables` in
  `packages/contracts/src/emails.ts`), and some it can't do without: `{{url}}` for the link
  emails, `{{body}}` for the message emails. Saving refuses a draft that uses a variable the kind
  isn't given or leaves out one it needs, naming it (`emailTemplateProblem`).
- `{{body}}` on a paragraph of its own is the message itself, as the server wrote it: its
  paragraphs, or its HTML where the server made a table or report (an order, a weekly report).
- A link or button whose address isn't `http:`, `https:` or `mailto:` once filled in is dropped
  (a button with a blank `{{url}}` too); the words of a link stay.
- The subject is filled in and kept to one line. A blank preview line falls back to the
  template's.

The editor starts from each template's own words: `templateDefault(kind, origin)` renders the
template in words-only mode (`useWordsOnly` in `layout.tsx`), where `Title`, `Paragraph`,
`Note` and `Action` draw plain `<h1>`, `<p>` and the editor's button link, with `{{name}}`
tokens in place of values. The preview and test send use the template's `PreviewProps` as
sample values (`sampleData`), with the site's own address. The preview is the server's render,
so it's what arrives; the page compares its size with Gmail's clip (102 KB, the same
`newsletterLimits.clipBytes` the newsletter checks), warning from 90 KB.

The API (`apps/server/src/modules/email/routes.ts`), all behind `requireAdmin`, so viewers read
and only admins write:

| Route | Does |
| --- | --- |
| `GET /api/admin/email/templates` | every kind, whether an edit sends, its version and who saved it |
| `GET /api/admin/email/templates/{kind}` | its variables, its template in code, what sends now with sample values, the latest edit and the last 50 versions, without their words |
| `GET /api/admin/email/templates/{kind}/versions/{version}` | one version's words, to load into the editor; `edit` is null for a Reset |
| `POST /api/admin/email/templates/{kind}/preview` | a draft rendered with sample values, and its size; saves nothing |
| `PUT /api/admin/email/templates/{kind}` | saves a draft as the next version; 400 names a missing or unknown variable; 409 once the kind is built in the editor, whose design those words would drop |
| `POST /api/admin/email/templates/{kind}/reset` | back to the template in code, kept as a version |
| `POST /api/admin/email/templates/{kind}/test` | sends the draft given, or what sends now, to the signed-in admin; 400 for a draft Save would refuse, 409 when email isn't set up, 502 when the provider refuses |

Saves, resets and test sends are in the audit log (`email.template_saved`,
`email.template_reset`, `email.template_test_sent`, target `email_template`); previews aren't.

**The email design (PRD 145, part A).** `EmailDesign` (`packages/contracts/src/email-design.ts`)
is the logo (`src`, a site path or `https://` address, and `width`), four colours (`accent`,
`background`, `card`, `text`), two fonts (a family, its web font `src` when it has one, and a
`fallback` stack from `emailFontFallbacks`), the `button` shape and the `footer` (postal address
and socials). It's kept as one row in `email_brand` (`packages/db/src/schema/email-templates.ts`,
migration `0150_email-brand`); no row means "follow the site". `createEmailBrand(db)`
(`apps/server/src/modules/email/brand.ts`) reads it:

- `current()` is the saved design over the defaults (`resolveEmailDesign`, field by field: a
  field that no longer parses takes the default's and the rest stay, so an email always renders;
  a logo and a font are each one field, and colours that no longer read together are all the
  default's), or `emailDesignFromSite(styles,
  { logo, postalAddress })` from the published site styles, the app icon and the newsletter's
  postal address: the site's accent for buttons, its primary for links, its heading and body
  fonts, pill buttons, and the icon shown as a 28 px mark beside the name. A saved design keeps
  its own colours and fonts, and is drawn in the same frame; one saved before the link colour
  existed links in its accent where that reads. It's kept for 10 seconds per process; a save or reset clears it.
- `save(actorId, design)` refuses a design `emailDesignProblems` finds a problem with (400, with
  its message). The postal address lives in the newsletter's settings, so Newsletter → Sending
  and the Design page edit one address: the save (`emailDesignSaveSchema`) carries it only when
  the admin changed it on the Design page, and then writes it in the same transaction as the
  design. Left out, the address stays as it is, so a save can't blank it or put back one changed
  on Newsletter → Sending meanwhile. The row itself keeps no address. `reset()` deletes the row;
  the address stays.

Senders are made all over the server, so `app.ts` (and `jobs:run` and `hooks:fire`) set the
lookup once with `setEmailDesign(brand.current, warn)`, beside `setTemplateEdits`.
`currentEmailDesign()` returns it; with no lookup set, or when reading it fails, it logs a
warning and returns `defaultEmailDesign` (the template's own look), so a broken design never
stops a password reset.

The frame is `Layout` in `packages/emails/src/layout.tsx`, which every account template, the
newsletter renderer (`renderNewsletterEmail` in `packages/emails/src/newsletter.tsx`) and the
reports use. `lookOf(design)` turns the design into `emailPalette(design)`'s colours (link,
body, muted, footer, border, tint, a button label that reads on the accent, and dark mode's),
the font stacks and the button radius.

**The look (PRD 146).** An email is drawn the way the site is (the Operator Stack's design at
https://starter.withseismic.com), with nothing that looks like a stock email template:

- a white card 600 px wide with 16 px corners and a hairline, on the site's grey (`#f5f6f8`),
  its words 40 px in from the edges (24 px on a phone);
- a header band across the top of the card: the logo, or the site's round mark drawn in cells,
  beside the name in Geist 600, over a hairline. A logo wider than 48 px is shown alone. A
  newsletter post's **Read it on the web** sits at the band's right, under the name on a phone;
- titles in the heading font. Tanker has capitals only, so a heading set in it (or with the
  `condensed` fallback, Impact first) is set in capitals at weight 400, 40/44 px (32/36 on a
  phone), as on the site; another heading font is bold, 32/40;
- body words in Geist at 16/26 in the body grey (`#565b6c` on white), muted words for notes;
- buttons as the site's: a pill in the accent (yellow, `#ffe270`) with the label in ink, Geist
  500 15 px, 48 px tall. Outlook on Windows draws a VML `roundrect` of the same colour and shape
  instead, sized from the label's length; every other client gets the link;
- links in the design's link colour (the site's primary blue, `#2f6bff`), else the accent where
  it reads on the card, else the text colour;
- quotes and panels as tinted cards (12 and 16 px corners), code on ink, tables with hairline
  rows, pictures with 12 px corners, a card for a post or product as a white card with its
  picture across the top (in a column) or inset beside its words (across the section, stacked
  on a phone), social links and poll answers as outlined pills;
- the footer under the card, left-aligned in the footer grey, with the reason, address and
  links.

The site's own faces are linked, never inlined: `fontFaces` writes `@font-face` rules inside
`@media screen{}` (so Outlook on Windows doesn't fall back to Times) pointing at
`GET /api/email/fonts/<file>` on the site's origin (`apps/server/src/modules/email/fonts.ts`:
Tanker from `apps/server/assets/fonts`, Geist from Fontsource, cached for a year, readable from
any origin). Apple Mail, iOS Mail and Thunderbird show them; Gmail and Outlook show the
fallback stack, which is why Tanker's is condensed and the headings are capitals either way. A
design with fonts of its own links their files instead.

`renderEmail` and `renderNewsletterEmail` finish with `withOutlook(html)` (`layout.tsx`): it adds
the VML namespaces, Outlook's 96 dpi setting, and a 600 px ghost table around the card, which
Outlook needs because it ignores `max-width`. React can't write HTML comments, so Outlook-only
markup is written as text inside `OutlookOnly`, and the link the others see inside
`NotOutlook`. A slot in a button's VML repeats its link; `fillEmail` fills every copy.

The frame:

- shows the logo with the site's name as its alt text, or the site's name as text when there's
  no logo, so images off still says who it's from; every image carries alt text;
- writes `<meta name="color-scheme" content="light dark">` and a
  `@media (prefers-color-scheme:dark)` block (with Outlook's `[data-ogsc]` and `[data-ogsb]`
  selectors) that swaps the background and card for the site's night (`#0b1226`) and deep ink
  (`#1c2440`), the words for white and light greys, keeping the accent and its label, so the
  yellow button stays yellow. It finds elements by the `eb-*` classes in `dark` (`layout.tsx`),
  so every element with a text colour or ground of its own carries one: `eb-text`, `eb-body`,
  `eb-muted`, `eb-link` and `eb-footer` for words, `eb-code` and `eb-pre` for code and its
  ground, `eb-tint` for quotes and panels, `eb-mark` for the drawn mark, `eb-button` for the
  button, `eb-bg`, `eb-card` and `eb-border` for the frame. An element without one keeps its light colours in
  dark mode. The frame draws its own `<body>` and outer table rather than React Email's `Body`,
  which copies its style onto a cell without the class;
- draws buttons in the accent, with the shape's radius, and links in the link colour;
- on a phone (`max-width:600px`), stacks columns, the header band and a wide card's picture
  (`eb-col`, `eb-stack`, `eb-inset`), narrows the inset (`eb-pad`) and the title (`eb-h1`);
- ends with the footer: why the email came, the postal address, the social links.

Contrast is checked in one place, `emailDesignProblems`, used by the form, the server and the
tests: text on the card, the footer's text on the background, a button's label on the accent
and a link colour on the card must each be 4.5:1 (`textContrast`). Dark mode's colours are the renderer's and always pass.

**Admin → Emails (PRD 145, part A).** `createEmailCatalog` (`apps/server/src/modules/email/
catalog.ts`) lists 26 emails (`emailCatalogIds`): `account.<kind>` for the 20 kinds, plus
`newsletter.post`, `newsletter.welcome`, `automations.email`, `reports.weekly-report`,
`reports.site-audit` and `reports.publish-notification`. Each entry says its stream, who it goes
to, what sends it, whether it's on and why not, whether an admin reworded it, and the page that
opens it (`emailCatalogOthers` and `emailKindLabels` in `packages/contracts/src/emails.ts` hold
the words). A preview is the real renderer with sample values and the signed-in admin as the
recipient, and an account email's preview has the admin's saved words when it has some, as its
test does; a test sends that to the admin, through the account sender for account mail and
reports, the newsletter's sending for newsletter emails, and the automations' transport for an
automation email.

| Route | Does |
| --- | --- |
| `GET /api/admin/email/catalog` | every email, by stream, with its status |
| `GET /api/admin/email/catalog/{id}/preview` | its subject and HTML with sample values, in the saved design |
| `POST /api/admin/email/catalog/{id}/test` | sends it to the signed-in admin; 409 "Email isn't set up: …" naming what's missing, 502 when the provider refuses |
| `GET /api/admin/email/design` | the design that sends, the site's, whether one is saved, and who saved it when |
| `PUT /api/admin/email/design` | saves a design; 400 with the reason for a colour that doesn't read |
| `POST /api/admin/email/design/reset` | back to the site's styles |
| `POST /api/admin/email/design/preview` | a draft design drawn on one email (`sample`, the sign-in link by default); saves nothing |
| `POST /api/admin/email/cards` | what each card in `cards` (`kind` and `ref`) shows, as a send would draw it, for the email editor's canvas (PRD 146); one that isn't there is left out |

All are behind `requireAdmin`. The two previews and the cards only read, so the demo login can
use them (`adminReadPosts` in `middleware/admin.ts`, which `middleware/read-only.ts` allows too)
and none is audited (`notChanges`); the cards skip the passkey step-up too (`notAdminChanges`),
as the canvas asks for them when it opens. A draft
drawn on the server costs a render, so `POST /api/admin/email/design/preview` and the post
editor's `POST /api/admin/newsletter/email-preview` share a budget of 60 a minute per person
(`spendEmailPreview` in `email/preview-limit.ts`; past it, 429 with `Retry-After`). The editors
ask once typing settles, well inside it. Saves,
resets and tests are in the audit log (`email.design_saved`, `email.design_reset`,
`email.test_sent` with the email's id).

**One list (PRD 146, part B).** `createEmailList` (`apps/server/src/modules/email/list.ts`)
puts every email in one list (`emailListSchema` in `packages/contracts/src/email-list.ts`):
the 20 account kinds and the three reports from the catalog, the newest 200 newsletter posts
sent by email (`morePosts` counts the rest) and the welcome emails, campaigns, each email step of
each automation, and the starting and saved templates. Each item's `ref` says where it lives,
and its id (`emailListId`: `account.<kind>`, `reports.*`, `post:<id>`, `welcome:<id>`,
`campaign:<id>`, `flow:<flowId>:<stepId>`, `starter:<key>`, `saved:<id>`) is also its preview's.
A post's or campaign's last send gives `lastSentAt` and `results` (its recipients, opens and
clicks, from `engagementOf`); account mail and templates aren't `logged`. Marketing mail held
back by sending's block says "Only your test list gets it until sending is set up" rather than
repeating Admin → Sending's reason. The preview draws each with the renderer that sends it, in
the saved design.

| Route | Does |
| --- | --- |
| `GET /api/admin/email/list` | every email, by stream, with who it goes to, its state and its last send |
| `GET /api/admin/email/list/{id}/preview` | that email's subject and HTML, drawn as it sends; 404 for an id that isn't one |

Both are behind `requireAdmin` and only read, so the demo login can use them. The web app asks
for a preview only once a card is near the screen, in the four turns every drawn frame shares
(`frameLoads` in `features/design/frames.ts`), and keys each by the email's `updatedAt` under the
catalog's query key, so saving the design redraws them. An account email's `updatedAt` is its
template's last edit, so editing its words redraws it too.

**Email blocks (PRD 145, part B).** The blocks are Markdown lines of their own, read in one
place (`emailPartsOf` in `packages/contracts/src/email-blocks.ts`) by the renderer, the editor,
the pre-send check and the site:

```text
::button[Read the notes](https://example.com/notes)
::card[Spring pricing notes]{post="spring-pricing"}
::card[Field notebook]{product="field-notebook"}
:::columns
![The editor](/media/editor.png)
+++
Words beside it.
:::
```

A button goes to a page on the site, an `https://` address, `mailto:` or `tel:`
(`emailButtonHref`). Columns can't hold columns. Lines inside fenced code are left alone. A line
that starts like a block but isn't right (`::button[Go](ftp://x)`, columns never closed) stays
in the email as text, and the pre-send check says which line, as a warning. The visual editor
reads blocks only where a field turns them on (`emailBlocks` on `RichText`: the newsletter's
body and paid part, and automations' email words); there `::` and a lone `+++` that are meant
as text are written with a backslash (`\::`, `\+++`), and a block that isn't right opens the
field as Markdown. `emailMarkdownDifference` lets a blank line move around a block without
counting as a change.

`renderNewsletterEmail` draws each part in the frame: the button as `BrandButton`, a card as a
bordered panel with its image, title (`eb-text`), detail (`eb-muted`) and action link, and two
columns as a table whose cells (`eb-col`) stack under 600px. Their links are tracked in reading
order, the same order in the plain-text part, which writes a button as `Label: link` and a card
as its title, detail and action.

A card names a post or product by slug; what it shows is looked up on the server, never written
into the Markdown. `emailCardsFor` (`apps/server/src/modules/email/cards.ts`) looks every card in
some Markdown up in one pass: posts among those published on the web (`cardsBySlug`), products
among those on sale (`store.publicProduct`), set once at startup with `setEmailCards`, as the
design is. A lookup is kept for 30 seconds by the cards asked for, so an automation step sending
to many people asks once. A broadcast keeps the cards it was queued with, so every copy shows the
same; a preview, a test and an automation's email look them up when drawn. One whose post or
product is gone is left out, and the pre-send check warns. A lookup that fails returns
`undefined`, never "missing": a broadcast is drawn without cards and asks again on its next
draw, the pre-send check reports nothing missing, and an automation's email step waits and tries
again (`Its cards couldn't be looked up`) rather than sending without them. On the site, `plainEmailMarkdown` turns a post's blocks
into links, columns one under the other, for the post's page, the RSS summary and the admin's
web preview.

**Templates (PRD 145, part B).** The six starting templates are code (`emailStarters` in
`packages/contracts/src/email-starters.ts`), built for each request from the site's name, its
four latest posts on the web (the digest's cards) and its latest product on sale (the offer's
card); without them those parts are left out. Their screenshots are
`/email/screenshot-placeholder.png` until replaced. Saved templates are rows in
`email_saved_templates` (`packages/db/src/schema/email-templates.ts`, migration
`0152_email-saved-templates`): a name, subject, preview line and words, and who saved it.
`createEmailLibrary` (`apps/server/src/modules/email/library.ts`) serves both:

| Route | Does |
| --- | --- |
| `GET /api/admin/email/library` | the starting templates and the saved ones, newest first |
| `POST /api/admin/email/library` | saves a template; 409 at 200 saved |
| `PUT /api/admin/email/library/{templateId}` | renames or rewrites one; 404 when it's gone |
| `DELETE /api/admin/email/library/{templateId}` | deletes one |
| `GET /api/admin/email/library/{templateId}/preview` | a starter's key or a saved id, drawn as a post in the design |

All are behind `requireAdmin`; the demo login lists and previews only. Saves, changes and
deletes are in the audit log (`email.saved_template_created`, `email.saved_template_updated`,
`email.saved_template_deleted`, target `email_saved_template`). A new post takes a template's
words as `start` on `POST /api/admin/newsletter/posts`; an automation's email takes them in the
editor (`templateForFlowEmail` trims the subject and preview line to its limits, and refuses
words longer than an automation email can be). A saved template's words are a media library
source, so an image in one is never deleted as unused.

**Bounces and complaints.** The newsletter's webhook serves both streams: Resend's at
`/api/newsletter/webhooks/resend`, or SES's SNS topic at `/api/newsletter/webhooks/ses`. Each
event carries the stream its message was tagged with. Newsletter events work as the
[Newsletter](newsletter) page describes. Account mail that bounces, is marked as spam, or is
skipped because Resend has the address on its suppression list (`email.suppressed`) is logged as
a warning, "An account email wasn't delivered", with the provider's id and a reason (`hard
bounce`, `soft bounce`, `complaint` or `suppressed`). The address is never logged, and the
newsletter's list and suppressions don't change. A newsletter send to a suppressed address
counts as a hard bounce.

**The account domain's records.** Admin → Newsletter → Sending shows an "Account mail's domain"
card when `EMAIL_FROM`'s domain differs from the newsletter's: the same records table (return
path, SPF, DKIM, DMARC) for that domain, checked by the same **Check again**. Nothing waits on
it, since the provider itself refuses to send from a domain it hasn't verified. With SES, its
DKIM row says to add the three DKIM records SES shows for that domain.

### Environment

All are server variables, optional, defined in `apps/server/src/config/env.ts`. An empty
string counts as unset.

| Variable | Used for |
| --- | --- |
| `EMAIL_FROM` | Who every account email is from: an address, or a name and address like `Acme <hello@mail.acme.com>`, on a domain verified with the provider (a `mail.` subdomain). Anything else is refused at start-up: Use an address, or a name and address: "Acme <hello@mail.acme.com>". |
| `EMAIL_PROVIDER` | `resend` or `ses`. Unset, Resend's key chooses Resend and SES's keys choose SES. The old `NEWSLETTER_PROVIDER` is still read for one release; `EMAIL_PROVIDER` wins if both are set. |
| `RESEND_API_KEY` | Resend's API key (`re_...`). |
| `RESEND_WEBHOOK_SECRET` | The signing secret (`whsec_...`) of the Resend webhook at `/api/newsletter/webhooks/resend`, for bounces, complaints and suppressions on both streams. |
| `AWS_SES_REGION`, `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY` | Amazon SES (SESv2), with keys allowed `ses:SendEmail`. |
| `AWS_SES_CONFIGURATION_SET` | The configuration set sends go through; its event destination is the SNS topic. |
| `AWS_SES_SNS_TOPIC_ARN` | The SNS topic subscribed to `/api/newsletter/webhooks/ses`. |
| `CONTACT_EMAIL` | Where enquiries go. Unset, every admin gets them. |

They are listed in `apps/server/.env.example`, `deploy/.env.example`, `deploy/compose.yaml`,
`deploy/RAILWAY.md` and the dev pass-through in `turbo.json`.

## Where it lives

- `packages/contracts/src/emails.ts`: `emailKinds`, `EmailKind`, `EmailData`, `EmailBrand` and
  the two streams.
- `packages/emails/src/templates/`: one React Email template per kind, each exporting its
  `subject` and preview props.
- `packages/emails/src/layout.tsx`: the one frame every email is drawn in, and its parts
  (`Layout`, `lookOf`, `Title`, `Paragraph`, `Action`, `BrandButton`, `Note`, `Panel`, `Words`).
- `packages/emails/src/newsletter.tsx`: `renderNewsletterEmail`, a post as an email in the frame,
  its blocks and cards included.
- `packages/contracts/src/email-blocks.ts`: the blocks' syntax and parser (`emailPartsOf`,
  `emailBlockOf`, `emailCardsIn`, `emailButtonHref`, `emailButtonLine`, `emailCardLine`, and
  `emailBlockAt` and `emailColumnsAt`, which the visual editor reads blocks with);
  `email-cards.ts`: `EmailCardData`, `emailCardKey` and `plainEmailMarkdown`;
  `email-starters.ts`: the starting templates, the saved templates' schemas and limits, and
  `templateForFlowEmail`.
- `packages/contracts/src/email-design.ts`: `EmailDesign`, its schema and limits,
  `emailDesignFromSite`, `emailPalette`, `contrastRatio` and `emailDesignProblems`.
- `packages/emails/src/index.ts`: the `templates` map, `renderEmail`, `templateDefault` and
  `sampleData`.
- `packages/emails/src/edited.tsx`: `editedWords`, an admin's edit as React Email parts.
- `packages/contracts/src/emails.ts`: also `emailTemplateVariables`, `emailTemplateProblem`,
  the clip sizes and the editor API's schemas.
- `packages/db/src/schema/email-templates.ts`: `email_templates`, every saved version, and
  `email_brand`, the saved design, and `email_saved_templates`, the saved templates.
- `apps/server/src/modules/email/templates.ts`: `createEmailTemplates` (list, detail, preview,
  save, reset, test send); `edits.ts`: `setTemplateEdits` and `templateEdit`; `routes.ts`: the
  editor's API; `brand.ts`: `createEmailBrand`, `setEmailDesign` and `currentEmailDesign`;
  `catalog.ts` and `catalog-routes.ts`: the catalog, previews, tests and the design's API;
  `list.ts` and `list-routes.ts`: Admin → Emails' one list and its previews; `cards.ts`: `setEmailCards` and `emailCardsFor`; `library.ts` and `library-routes.ts`:
  the templates' API.
- `apps/web/src/features/email-editor/` (PRD 146), loaded only when an email opens:
  `kinds.tsx` (each kind's page and how it saves: `CampaignEmailPage` at
  `/admin/email/campaigns/$campaignId`, `TemplateEmailPage` at `/admin/email/library/$id`,
  `AutomationEmailPage` at `/admin/automations/people/$flowId/emails/$stepId`; account emails
  are `account-kind.tsx`, posts `post-kind.tsx`), `email-editor.tsx` (`EmailEditor`: the email's
  `VariantMode` for the page editor, its state, the subject line's autosave and the top bar's
  actions), `blocks.tsx` (a Craft component per `Email*` block, drawn with
  `@repo/emails/canvas`, and their Style panels: `emailResolver`), `canvas.tsx` (the views,
  the frame's context, `canvasKit` and the cards lookup), `insert.tsx`, `checks.tsx`
  (`emailChecks`), `top-bar.tsx` (the subject line, preview text and Inbox preview) and
  `styles.tsx` (the Styles tab). `packages/emails/src/canvas.ts` exports the block renderers
  and frame the canvas shares with the server.
- `apps/web/src/features/email/admin/`: the list (`emails.tsx`, at `/admin/email`, its views in
  `list-search.ts`), its queries and where each row opens (`list-queries.ts`), the grid's live
  preview (`list-preview.tsx`), New and each row's ⋯ menu (`list-actions.tsx`), the editor for
  an account email's words (`template.tsx`) and React Email's editor with variable chips
  (`body-editor.tsx`). `/admin/email/templates` leads to `/admin/email`, and
  `/admin/email/campaigns` and `/admin/email/library` to its Campaigns and Templates views.
  `features/email/campaigns/new-campaign.tsx` has New campaign's dialog;
  `features/email/templates.tsx` the template chooser, Use a template and Save as a template;
  `card-picker.tsx` the card picker.
- `apps/web/src/components/rich-text/email-blocks.tsx`: the blocks in the visual editor (a
  button and a card edited in place, two columns), on with `emailBlocks`.
- `apps/server/src/modules/auth/email.ts`: `TransactionalEmail`, `createEmailSender`,
  `emailConfigured`, `missingEmailSettings`, `emailSetupHint`, `createTemplateEmail`.
- `apps/server/src/modules/email/transport.ts`: the Resend, SES and fake transports, shared by
  account mail and the newsletter, and `providerFromEnv`.
- `apps/server/src/modules/auth/auth.ts`: wires reset, verification and magic links to the
  sender.
- `apps/server/src/modules/auth/methods.ts`: `GET /api/auth-methods`, which reports which
  emails can be sent.
- `apps/server/src/modules/organizations/plugin.ts`: wires invitations to the sender.
- `apps/server/src/modules/newsletter/webhooks.ts`, `routes.ts`: each event's stream, and the
  warning for account mail that wasn't delivered.
- `apps/server/src/modules/newsletter/sending.ts`: the account domain's records.
- `apps/server/src/modules/setup/service.ts`: Admin → Setup's Email rows.
- `apps/server/src/config/env.ts`: the settings above.
- `apps/server/src/index.ts`: the start-up warning for missing settings.
- `apps/server/tests/unit/email.test.ts`: every kind, the transports, failures and the settings.
- `apps/server/tests/unit/email-templates.test.ts` and
  `tests/integration/email-templates.test.ts`: edits, defaults, the variable checks and the
  admin API.
- `apps/server/tests/fixtures/email.ts`: `testEmailEnv` and `recordingEmail`, the real sender
  over the fake transport.
- `apps/server/tests/unit/email-design.test.ts`, `tests/integration/email-design.test.ts` and
  `tests/fixtures/newsletter-email-v1.ts` (the newsletter renderer before PRD 145, kept to
  compare against).
- `apps/server/tests/unit/email-blocks.test.ts`, `tests/integration/email-library.test.ts` and
  `apps/web/tests/email-blocks-editor.test.ts`: blocks, cards and templates.

## Change it

### Change the design every email is drawn in

1. Open any campaign, template or automation email in Admin → Emails, then the editor's
   **Styles** tab. It starts from the site's styles.
2. Set the colours, fonts, logo, button shape and footer. A colour that doesn't read says why,
   and **Save styles** waits until it does.
3. Read the canvas in Desktop, Phone, Dark and Images off.
4. **Save styles**. Every email from then on, in every stream, is drawn in it. **Use site's
   styles** goes back to following the site.

### Build an email with blocks

1. Open a campaign (Admin → Emails → Campaigns), a saved template (Templates), or an
   automation's email (its **Edit email** or **Build it with blocks**, once the automation is
   saved).
2. Add blocks from **Insert**, drag them into place, double-click to type, and set the rest in
   the Style panel. Type the subject line and preview text in the top bar.
3. Fix what **Checks** lists under "To fix", then **Send me a test**.
4. A campaign: **Schedule** or **Send**. A template or automation email: it saves as you go;
   **Save** saves now.

### Add a starting template

1. Add its key to `emailStarterKeys` and its entry to `starters` in
   `packages/contracts/src/email-starters.ts`: a name, a line on what it's for, and `build`,
   which gets the site's name, latest posts and product.
2. Write its words in the dialect: `tests/unit/email-blocks.test.ts` checks every starter has no
   block problems and opens in the visual editor.
3. Add it to the e2e specs' expectations where they list the six.

### Add an email block

1. Give it a line syntax and a part in `emailPartsOf` (`email-blocks.ts`); a line that tries to
   be it and isn't returns a problem.
2. Draw it in `renderNewsletterEmail`'s `blocks` and `blocksText` (`packages/emails/src/
   newsletter.tsx`), tracking any link with `linkSlot`, and give every element with a colour of
   its own an `eb-*` class.
3. Write it as a link or plain Markdown in `plainEmailMarkdown`, for the site.
4. Add a node to `email-blocks.tsx` with its tokenizer, `parseMarkdown` and `renderMarkdown`,
   and an action in `commands.ts`'s `emailActions` for the slash menu.
5. For the email editor (PRD 146): give it a node in `EmailTree`
   (`packages/contracts/src/email-builder.ts`) and a renderer in `packages/emails/src/
   designed.tsx`, exported from `@repo/emails/canvas`; add a Craft component drawn with that
   renderer in `apps/web/src/features/email-editor/blocks.tsx`, with `fields` for its Style
   panel, to `emailResolver` and to Insert's groups (`insert.tsx`); then add it to the tree in
   `apps/web/tests/email-editor-parity.test.tsx` so the canvas and the server are checked to
   draw it alike.

### Change how an email looks or reads in code

1. Open its template in `packages/emails/src/templates/` (the table above names each one). The
   words are in the component; the subject line is the exported `subject`.
2. Run `pnpm --filter @repo/emails preview`. React Email's preview server opens on
   http://localhost:3070 with every template, drawn from its `PreviewProps`.
3. For a change to every email's frame (where the logo sits, the footer's parts, dark mode),
   edit `packages/emails/src/layout.tsx`. Colours, fonts and the button shape come from the
   design, so change those in an email editor's **Styles** tab instead.
4. Run `pnpm --filter @repo/server exec tsx --test tests/unit/email.test.ts`.

### Reword an email without a deploy

1. Open Admin → Emails and click the email (Account emails).
2. Change the subject, preview line or words. Press `/` in the words for blocks (headings,
   buttons, lists, columns) and select text for formatting and links. A variable chip adds
   `{{name}}` where the cursor was; a struck-through variable is one this email isn't given.
3. Read the preview on the right: it's the server's render with sample values. Send me a test
   sends the draft to your own address.
4. Save. The next email of the kind uses it. History loads any earlier version back into the
   editor; Reset to default goes back to the template in code.

### Give an email another variable

1. If `EmailData` doesn't carry the value, add it there and to the senders that know it.
2. Add its name and label to `emailVariables`, and to the kind's list in
   `emailTemplateVariables` (in `required` too if the email is no use without it).
3. Map it to the email's value in `variableValues` (`packages/emails/src/edited.tsx`).
4. Run `tests/unit/email-templates.test.ts`: it checks every kind's starting words use only
   its variables.

### Send a new kind of email from a module

Say a `"welcome"` email:

1. Add `"welcome"` to `emailKinds` in `packages/contracts/src/emails.ts`. If it needs a field
   `EmailData` doesn't have, add it there as optional.
2. Add `packages/emails/src/templates/welcome.tsx`: a default component that renders `Layout`
   with your words, an exported `subject`, and `PreviewProps`. Copy `reset-password.tsx` for the
   shape, including its two `@jsx` comments at the top.
3. Add it to `templates` in `packages/emails/src/index.ts`. TypeScript refuses the map until
   every kind has a template.
4. Pass the sender into your module instead of creating a second one. `createAuth` shows the
   pattern: `const sendEmail = options.sendEmail ?? createEmailSender(env)`, then hand
   `sendEmail` to the code that needs it.
5. Call it after your database work commits, and decide what a failure means. The sender
   throws; catch and log if the email must not undo the action. Check `emailConfigured(env,
   "welcome")` first if the feature should say email isn't set up instead.
6. Give it variables in `emailTemplateVariables`, a label and description in
   `emailKindLabels`, and words that `templateDefault` can draw (use `Title`, `Paragraph`,
   `Note` and `Action` from `layout.tsx`). Admin → Emails lists it.
7. The unit tests send every kind in `emailKinds` and check every kind's starting words, so they
   cover the new one. Add a case for anything special about it.

### Set up Resend

1. Create a Resend account.
2. Verify `mail.<your domain>` and `news.<your domain>` as domains in Resend, adding the DNS
   records it shows. They're the same records Admin → Newsletter → Sending checks.
3. Keep open and click tracking off for `news.`: the newsletter tracks its own.
4. Create an API key and set it as `RESEND_API_KEY`.
5. Add one webhook at `https://<web domain>/api/newsletter/webhooks/resend` for email events
   (`email.delivered`, `email.bounced`, `email.complained` and `email.suppressed`), and set its
   signing secret as `RESEND_WEBHOOK_SECRET`.
6. Set `EMAIL_FROM` to an address on `mail.`, such as `Acme <hello@mail.example.com>`.
7. Restart the server. Admin → Setup's Account emails row turns to "From … through Resend".

### Use Amazon SES instead

Set `EMAIL_PROVIDER=ses`, the region and keys, a configuration set and its SNS topic, as the
[Newsletter](newsletter) page's SES recipe describes. Verify the `mail.` domain in SES too, with
Easy DKIM, and add the three DKIM records SES shows for it.

### Move a deployment off Loops

1. Remove the 17 Loops variables (every name starting `LOOPS`) from the server (on Railway, the `server` service).
2. Set `EMAIL_FROM`, `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET` (or the SES settings).
3. If `NEWSLETTER_PROVIDER` is set, rename it to `EMAIL_PROVIDER`.
4. If you'd changed the wording in your Loops templates, put it in the templates in
   `packages/emails/src/templates/`.
5. Hooks that called `ctx.email.send` with a Loops template id now pass a kind's name, such as
   `"notice"` (see [Hooks and guards](hooks)).

## Rules

- Never log an email's `url`; it carries a reset or verification token. The one exception is
  the audience's development-only log of unsent emails. The logger redacts `token`, `password`
  and `secret` fields, but the URL is just a string.
- Never log the address of account mail that wasn't delivered. Log the provider's id.
- Never put provider responses in errors shown to users.
- Account mail never adds anyone to a marketing list. Keep broadcasts off this sender: marketing
  mail goes through the newsletter's queue, which carries one-click unsubscribe and suppresses
  bounces and complaints.
- Keep the `stream` tag on every message, or bounces can't be told apart.
- Don't send mail from the browser. Only the server holds the provider's keys.
- Tests never call Resend or SES. They use `fakeTransport` and the fixtures in
  `tests/fixtures/email.ts`.
- An admin's edit changes the words, never the frame: the brand, the footer and
  `List-Unsubscribe` stay the template's. Fill variables as text (escaped), and only let
  `http:`, `https:` and `mailto:` addresses through.
- The sender never waits on or fails for an edit: a failed lookup sends the template in code.
  The same for the design: a failed lookup draws the template's own look.
- Every email goes through `Layout`, so the design reaches all of them. Don't build an email's
  HTML by hand.
- A design is saved only when its colours read (4.5:1, `emailDesignProblems`); check new colours
  there, not in the form alone.
- Every image has alt text, and the logo's is the site's name.
- Email blocks are read only by `emailPartsOf`. Don't parse `::button` or `:::columns`
  anywhere else.
- A card's title, picture and price come from the post or product when the email is drawn,
  never from the Markdown, so a card can't show what the shop doesn't sell. A broadcast keeps
  the ones it was queued with.
- The site never shows block syntax: what a visitor reads goes through `plainEmailMarkdown`.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/email.test.ts`: every kind with HTML and
  text from `EMAIL_FROM`, escaping, reply-to and `List-Unsubscribe`, the missing-settings list,
  `EMAIL_FROM`'s format, safe failures and retries, Resend and SES tagged with the stream,
  `EMAIL_PROVIDER` over `NEWSLETTER_PROVIDER`, and hooks' template names.
- `tests/integration/auth-features.test.ts` (needs `TEST_DATABASE_URL`) sends through the fake
  transport: sign-up survives a failing verification email, and a magic link sent through it
  signs in.
- `pnpm --filter @repo/server exec tsx --test tests/unit/email-templates.test.ts`: an edit
  inside the frame with variables filled and escaped, unsafe links dropped, `{{body}}` keeping
  the server's HTML, every kind's starting words, and saving's variable checks.
- `tests/integration/email-templates.test.ts` (needs `TEST_DATABASE_URL`): the list and
  detail, refused drafts, the preview, a viewer's read-only access, a save that the next email
  uses, the test send, Reset, a failing lookup still sending, and the audit log.
- `pnpm --filter @repo/web exec playwright test tests/e2e/email-templates.spec.ts`: the editor
  against a stubbed API.
- `tests/unit/event-email-fields.test.ts`: an event's fields in its emails (PRD 155, part E):
  the values, filling and blanks, values as long as an event's (a 20,000-character description,
  a Cyrillic event's calendar link) and only the used ones sent, names with `_`, digits or `-`,
  the checks and their links, the subject's and preview text's checks, blank-or-braces wording,
  and a send that reads the fields only for a design holding one.
  `tests/integration/event-messages.test.ts` and `email-account-design.test.ts` fill them in a
  message's preview and send (its subject one line of 300, a misspelt field holding the send),
  an after-event email's saved edit and an account design's preview and test (long values
  taken, a misspelt subject holding publish), hidden from the demo login;
  `tests/e2e/event-email-fields.spec.ts` covers Personalise, `{{event.` suggestions and the
  Previewing bar.
- `tests/unit/email-fonts.test.ts`: the email fonts route serves each face as woff2 to any
  origin, cached for a year, and nothing else.
- `tests/unit/email-design.test.ts`: the site-made design's yellow pill and blue links, Outlook's
  VML pill and 600 px table, linked faces with capitals for Tanker headings, contrast for the
  default, site-made and branded designs,
  a stored design resolved field by field, every kind drawn with the brand (logo, fonts,
  colours, footer, dark mode, alt text), every element with a colour of its own having a
  dark-mode rule (every kind, plain and reworded, a report, and a post's full and free copies
  with code, lists, tables and email blocks), buttons' shapes, and newsletter posts rendered against the pre-PRD 145 renderer with the same links,
  images, words and slots, the free copy sealed and the pixel only where asked.
- `tests/integration/email-design.test.ts` (needs `TEST_DATABASE_URL`): the design's API, a
  refused colour, a save the next email uses, the shared postal address (and a save without it
  leaving it be), the catalog and its statuses, previews (a reworded email's with its words),
  the previews' limit, test sends (and "Email isn't set up"), the newsletter preview, Reset, the
  demo login's access and the audit log.
- `tests/integration/email-list.test.ts` (needs `TEST_DATABASE_URL`): the one list, each
  stream's rows, states and notes, a sent campaign's last send and results, every preview, an
  unknown id's 404 and the demo login's access.
- `pnpm --filter @repo/web exec playwright test tests/e2e/email-design.spec.ts`: the list by
  stream, tests, rows opening where they're edited, the Campaigns and Templates views and the
  grid in the address, the old addresses, renaming and deleting a saved template, the demo
  login, and the email styles in the editor, against a stubbed API.
- `pnpm --filter @repo/web exec playwright test tests/e2e/email-editor.spec.ts
  tests/e2e/campaigns.spec.ts`: a campaign built on the canvas on desktop and phone (a button
  from Insert, Checks holding the send and going to the button, its link set, then sent), the
  views and Inbox preview, a template, an automation's email and the styles opened in the
  editor, and the demo login reading only.
- `pnpm --filter @repo/web exec vitest run tests/email-editor-parity.test.tsx`: a tree with
  every block drawn by the canvas and by the server's renderers has the same markup.
- `tests/unit/email-blocks.test.ts`: the blocks parsed (problems by line, code left alone),
  buttons' addresses, the site's plain links, the dialect, blocks drawn with links in reading
  order, a missing card left out and warned about, card lookups, an
  automation's blocks, and the six starters.
- `tests/integration/email-library.test.ts` (needs `TEST_DATABASE_URL`): the templates' API,
  the demo login's access, previews, a post started from a template, the pre-send check's
  missing card, a post's blocks as links on its page, the audit log and the 200 limit.
- `pnpm --filter @repo/web exec vitest run tests/email-blocks-editor.test.ts`: blocks open in
  the visual editor and are written back as written.
- `pnpm --filter @repo/web exec playwright test tests/e2e/newsletter.spec.ts
  tests/e2e/automation-flows.spec.ts`: a post and an automation's email started from a template
  and saved as one, and a button and a card added from the slash menu.
- `pnpm --filter @repo/emails preview`, then open http://localhost:3070 to read every template.
- Start the server without `RESEND_API_KEY` or `EMAIL_FROM` and look for the warning in the log
  and the Account emails row in Admin → Setup.
- With Resend set up: request a reset at `/forgot-password`, send a verification email from
  `/account`, ask for a sign-in link at `/sign-in`, and invite someone at
  `/organisation/members`. Check each arrives, from `EMAIL_FROM`, and its link works.
