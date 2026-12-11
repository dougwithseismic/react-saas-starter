---
title: Newsletter
summary: Admin → Newsletter writes posts in the formatted text editor, publishes them to /newsletter on the site and emails them to confirmed subscribers through Resend or Amazon SES (the same provider that sends account mail), from the site's own domain; sending waits for SPF, DKIM and DMARC, every email has one-click unsubscribe, bounces and complaints suppress, a paywall break seals paid posts, and clicks go through /l/ on the site. Admin → Newsletter → Grow holds welcome emails and referral milestones; posts can test two subject lines, and Analytics traces revenue to each post. Admin → Newsletter → Import brings posts and subscribers over from Substack, beehiiv, Ghost and Kit, as a dry run first, and paying subscribers keep their Stripe subscriptions at their price. A post with audio is a podcast episode: a player on its page, a public feed for Apple Podcasts and Spotify, and a private feed for each paying member. A post can carry a poll that readers answer on its page or with one click in the email, and its results show the votes per answer (PRD 120).
area: Product
order: 41
---

## What it does

The newsletter is the site's own Substack, on the business's domain and Stripe account. Part
A of PRD 100 is writing, publishing and sending. Part B grows it: welcome emails, referrals with
milestone rewards, subject line tests, revenue per post in Analytics and a "Sent by a friend"
overlay starter. Part C1 imports posts and subscribers from Substack, beehiiv, Ghost and Kit.
Part C2 adds posts translated into the site's other languages and recommendations of other
newsletters. Part C3 moves imported paid subscribers' Stripe subscriptions to them here. PRD 122 part A makes
a post with audio a podcast episode, with a public feed and a private feed for each paying
member.
PRD 120 adds a poll to a post. PRD 145 part C adds **campaigns**: one email to a segment of
people, now or at a set time, in Admin → Emails → Campaigns.

Admins can, in Admin → Newsletter (`/admin/newsletter`):

- write a **post**: a title, address, subtitle, cover, authors (the `/authors` profiles),
  topics (the answers library's), and a body in the formatted text editor (PRD 97), stored as
  Markdown — or design it visually on the Framer-style email/post canvas (`Design it on the
  canvas`), including a **Paywall break** block (`EmailPaywallBreak`, PRD 159 part B) whose
  content below the break is sealed server-side on the web and in free subscriber emails;
- open the Newsletter Post page template in the Framer page designer directly via **Design page**
  in the Admin → Newsletter toolbar;
- start a new post from a **template** (PRD 145, part B): **New post** offers Blank, the six
  starting templates (announcement, product update with screenshots, digest of recent posts,
  offer with a code, event invite, plain letter) and any saved ones, each drawn in the email
  design; **Save as a template…** in a post's More actions menu keeps its subject, preview line
  and words (above the paywall break) for later posts and automation emails. A template built
  with blocks starts a post with its blocks' words, written as Markdown (`emailTreeMarkdown`).
  Admin → Emails → Templates lists them all ([Email](email) has how);
- add **email blocks** to the body: type `/` for a **button**, a **card** for a published post
  or a product on sale, or **two columns**, beside the editor's images, quotes and dividers. In
  the email they're drawn in the design; on the post's page they read as plain links;
- turn a web post's **Comments** off or on (on by default; PRD 101 part B). A post's comments
  show under it and come with its server render as someone signed out reads them; who
  comments (anyone signed in or paid plans), holds and the queue are in
  [Members' home](members-home) and Admin → Comments;
- add a **paywall break**: everything below "Paid subscribers only below this line" is the
  paid part, and the post's lock (any [members-only rule](site-editor): signed in, any paid
  plan, some plans, or a feature) says who reads it;
- give a post **audio** from the media library to make it a podcast episode (PRD 122), with
  its number, season, type, explicit flag and **Members only**, and describe the show in
  Admin → Newsletter → Podcast;
- add a **poll** (PRD 120): **Add a poll** at the end of the editor gives a question, two to
  ten answers, **Readers can choose more than one** (in the email, each answer they click is
  added to the others), an optional closing time, and **Results show** after they vote or only
  to the team. The poll comes at the end of what each reader gets, on the page and in the
  email: after the free part, before a sealed paywall, for a reader the lock keeps out, and
  after the paid part for one it lets in. Once saved, an edit that takes an answer away says
  "Saving deletes the votes for “Pro”.", one that makes a poll of several answers one answer
  each says every vote so far is cleared, and removing the poll says saving deletes it and
  every vote in it;
- choose where it goes: web and email, web only, or email only; and who it emails: everyone,
  free subscribers, paid ones (whose plan passes the lock) and topics they chose, and
  optionally only the people in a saved segment of people (Admin → Automations → Segments, PRD
  123 part B). The exact count shows before it goes;
- set the email's subject and preview line, and how the post looks in search and when shared;
- **test two subject lines**: add a second subject, the share of the list to test on (10 to
  50%, half each) and when to pick the winner (1 to 72 hours). The subject whose readers click
  more goes to everyone else; the send dialog says how the list is split;
- run the **pre-send check** and send a **test** to themselves and the test list, in both
  copies (the whole post, and the free copy that stops at the break);
- publish now, or schedule it, and cancel or resume a send part way through;
- **translate** a post (part C2) in the editor's **Translations** panel
  (`?panel=translations&language=fr`), once the site has another language (Site settings →
  Languages, PRD 54): each language's status, a field per piece of the post (title, subtitle,
  body, the part below the paywall break and the search title and description) beside its
  original, **Save draft** and **Publish**, Unpublish and Delete. A field whose original
  changed since it was translated is marked "Original changed". Copy the panel's prompt to have
  an agent translate it; a person publishes what an agent wrote. Emails still go out in the
  default language;
- read each post's **results**: delivered, bounces, complaints and their rate, unsubscribes,
  clicks per link, and opens labelled "Opens (includes Apple Mail privacy opens)" with the
  ones that look automatic counted apart. Judge posts by clicks. A post with a subject test
  shows each subject's sends and clickers and the winner, and **What it brought** shows the
  visits, sign-ups, first paid plans, orders and revenue its readers brought, first and last
  touch. A post with a poll shows **Poll**: how many people voted, on the site and from the
  email, and each answer's votes and share. A web-only post with a poll gets the Results tab
  for it.

Admin → Newsletter → **Grow** (`/admin/newsletter/grow`) holds:

- **Welcome emails**: up to three after a subscriber confirms ("Straight after they confirm",
  or a number of days after), and up to three after a member upgrades to a paid plan. Each is
  written in the formatted text editor with a subject and preview line, sent as a test to the
  admin and the test list, and shows how many it has sent, how many are waiting, and its
  clickers, opens and unsubscribes. The
  email open in the editor is in the address (`?email=welcome-2`). While sending is blocked
  the section says "Welcome emails aren't sending" and why, and nothing is queued.
- **Referrals**: a switch, and counts only: referrers with a confirmed referral, confirmed,
  waiting (not confirmed yet), refused (self or throwaway) and rewards granted. There is no list
  of who referred whom.
- **Milestones**: up to ten, each a number of confirmed referrals and a reward: a download, a
  course, a promotion code made in Stripe (such as a month of Pro), or a thank-you message.
  Each shows how many subscribers have unlocked it.
- **Recommendations** (part C2): up to twelve other newsletters the creator vouches for, each
  with a name, its https address, why they recommend it and a logo, in an order changed with
  the arrows, and the clicks each has had from readers.

Admin → Analytics → **Newsletter** (`view=newsletter`, `touch=first` for first touch) lists
every post and welcome email by what its readers brought: visits from email links, sign-ups,
first paid plans, orders and revenue by currency, over the window.

Admin → Newsletter → Sending holds the sender: the from name (blank uses `APP_NAME`, which the emails and the editor's preview both show) and address, reply-to, the
sending domain (a `news.` subdomain, so the newsletter's reputation is kept apart from sign-in
and receipt mail), the postal address every email carries, the test list, the warm-up, the
domain's records with a pass or fail each and the exact value to add, sending health over 30
days, and the suppression list.

The newsletter shares its provider with account mail (see [Email](email)): one Resend or SES
account sends both, each stream from its own subdomain. Account mail goes from `EMAIL_FROM`, on
`mail.`. When that domain differs from the newsletter's, Sending also shows an **Account mail's
domain** card: the same records table (return path, SPF, DKIM, DMARC) for that domain, and
**Check again** checks both domains. Nothing waits on it, since the provider itself refuses to
send from a domain it hasn't verified. With SES, its DKIM row says to add the three DKIM records
SES shows for that domain.

Visitors get:

- `/newsletter`, the archive: newest first, with topic filters, search and the signup form,
  server-rendered, with Load more;
- `/newsletter/<slug>` for each published post, with `Article` structured data, its share
  image, and the free part only (with the post's paywall) unless
  they pass the lock;
- `/newsletter/rss.xml`, and every post in the sitemap, the llms files and site search,
  never with its paid part;
- the **Newsletter signup** block (`NewsletterSignup`), which any page can hold: the signup card
  from under a post, on its own, with an optional "Read past issues" link. Its signups go to the
  audience tagged `newsletter` (or the block's source tag) with the newsletter's consent line, and
  are confirmed from an email like every other. A read-only account (the demo login) is refused by
  the server with the read-only message, so nothing is stored. The editor lists it under Insert →
  Newsletter;
- in every email, a one-click unsubscribe (in the mail client's own button and in the footer)
  and "Manage what you get", which opens `/email/preferences` to choose topics or unsubscribe,
  with no sign-in;
- while referrals are on, "Refer a friend" in every email's footer, which opens
  `/email/referrals?token=…` with no sign-in: the subscriber's own link
  (`/newsletter?friend=<code>`) with a copy button, their count of confirmed and waiting
  referrals, and each milestone, locked or with its reward (the download's link, the promotion
  code, the message, or a button to claim the course, which enrols them once they have a
  verified account with the same address);
- each published translation at `/<language>/newsletter/<slug>` (part C2), with `hreflang`
  alternates between the languages, and the archive at `/<language>/newsletter`, whose cards
  link to a post's translation where it has one and to the original where it doesn't. A
  translation goes live with its post: a draft, scheduled or archived post has none. Each is in
  the sitemap and site search like the original;
- the **Newsletter recommendations** block (`NewsletterRecommendations`, on the archive by
  default and in Insert → Newsletter for any page): the recommendations as cards, each a link
  through `/api/newsletter/recommendations/<id>/go`, which counts the click and goes on in a new
  tab. With none, visitors see nothing and the editor shows three made-up samples on example
  domains, marked Sample. After someone subscribes from any newsletter signup, the first three
  show under "Check your inbox" as "While you wait, newsletters we read";
- the **Sent by a friend** overlay starter (Admin → Overlays → New, goal list, a corner), which
  shows only to visitors whose address has `?friend=`, says a friend sent them, and signs them up
  to the newsletter. It's in the library, never published by itself.

In Admin → Newsletter → Import (`/admin/newsletter/import`, part C1) they bring a newsletter
over:

- **posts** from Substack's export zip (`posts.csv` and a page per post), beehiiv's posts CSV
  (or any RSS feed), Ghost's JSON export or Kit's RSS feed. Published posts arrive published
  with their own dates, web only, so nothing is emailed; drafts (and Ghost's email-only posts)
  arrive as drafts. Paid posts are split at the platform's paywall break and locked to paid
  plans; members-only posts are locked to signed-in readers. Ghost's own images come over when
  the old site's address is given;
- **subscribers** from each platform's CSV. Anyone still subscribed there joins the list
  confirmed, with the date they subscribed there as their consent; anyone who unsubscribed
  there is kept off it; anyone who bounced or complained is added unsubscribed and
  suppressed; anyone who never confirmed there doesn't come over. Addresses already here are
  left as they are. Nobody imported gets an email, and the admin must first tick that these
  people subscribed to this newsletter on the platform;
- **Check** first: the dry run says what would come over, row by row, with every row it can't
  use, and writes nothing. Running the same export again adds only what's missing.

People paying on the old platform keep paying as they do (part C3). Substack, Ghost and
beehiiv bill paid subscribers through the creator's own Stripe account, so their subscriptions
are already in it, at their price. When the list names each one's Stripe customer (Substack's
subscriber CSV, `stripe_connected_customer_id`; Ghost's members CSV and beehiiv's
subscribers, `stripe_customer_id`), the check reads Stripe and says in each paying row
"pays £5.00 a month on Pro: moves when they sign in with this address", or why it can't:

- the customer has another address in Stripe;
- Stripe has nothing live for it, or it isn't paying (canceled, unpaid);
- it has two live subscriptions;
- its price is on no plan. Add the old price's id to the plan's `STRIPE_PRICE_<PLAN>` after
  a comma (see [Billing](billing)), then check again;
- the row has no customer: comped and gifted subscribers never had one, and come over with
  the free copy, said once above the rows.

Importing keeps each subscription that moves for its person. Once someone with that address
is verified here and manages a workspace with nothing to pay for, the subscription joins that
workspace: whoever is here already when the import runs, the moment it runs; anyone else
when they verify their address or make their workspace. Nobody is charged, nobody checks out
again, and the plan's paid welcome email isn't sent (they paid for it already). The earlier
imports say how many are linked, moving, waiting for their person, or refused by Stripe (asked
again later). With billing off, paying subscribers come over with the free copy, as the check
says; import again once the Stripe keys are set.

The post and archive pages are system pages designed in the page editor, like the store's.
Admin → Newsletter adds them from the template when they're missing, and they can't be deleted.
Since PRD 156 (part B) the Post page is designed with the post's fields (`{post.title}`,
`{post.cover}`, `{author.name}` and the rest) and the Post blocks (Authors, Topics, Post body,
Comments);
the editor previews it with any post that has a page, drafts too for an admin (a content editor
gets the published ones, the demo viewer the sample), or a sample (**Previewing**
over the canvas, `?post=`), always without the paid part. No field carries the paid part: the
excerpt is from the free part. The fields, the bar and the blocks are in
[The site editor](site-editor).
The archive's page has "Built with Newsletter" under it, and the template's header (its
Resources menu) and footer link `/newsletter` (PRD 106, part B).

**The sample issues** (PRD 106, part B). A new site's `/newsletter` isn't empty: the site patch
and `site:reset` add the template's three issues (`templateNewsletterIssues` in
`site-template/newsletter-issue.ts`). The first issue, "Everything on this site is the WithSeismic Starter"
(`templateNewsletterIssue`), is a short tour of the features running on the site with a link to
each, and heads the archive. Two sample issues, "Price from what it's worth, then test it" and
"The first month decides who stays", sit a week and two weeks before it; each says in its
subtitle and at its foot that it's a sample, and its worked example says it's one.
`installNewsletterSamples` (`modules/newsletter/samples.ts`) adds each in one transaction under
an advisory lock, published with `delivery: "web"`, so they're never emailed and nobody's inbox
gets them unasked. They have fixed `template_newsletter_` ids and the answers library's Sam
Rivera as their byline when the site has that author, else no byline. A
`newsletter.samples_added` audit entry records each add (`details.posts`; entries from before
had `details.post`, the first issue). Each comes only once, and none comes to a newsletter with
an issue of its own published, scheduled or archived, or where an admin has deleted a post (`newsletter.post_deleted`).
An owner's draft doesn't keep them out: visitors see nothing until something is published. Once
the owner takes one of them off the archive (a draft again, scheduled or archived), none is added
beside it. A sample whose address an owner's post already has is left out. A site that had the
first issue before gets the two samples. The patch says "Newsletter: added 3
issues, …" or why not; `--skip newsletter-samples` leaves them out. Admin → Newsletter edits or
deletes them like any post.

**The first issue's poll** (PRD 120, part B). The site patch and `site:reset` then put a poll at
the end of the first issue, "Which part of the starter should the next issue take apart?"
(`templatePolls.newsletter` in `site-template/polls.ts`), and the patch adds it to a site that
has had the issue for a while. `installNewsletterPollSample` (`modules/polls/samples.ts`) adds
it once, with a `newsletter.poll_sample_added` audit entry, and only while the issue is there,
published, without a poll and never edited (its `updated_at` still its `created_at`), so an
owner's edits stay. Adding it sets `updated_at` to the patch's time, so an editor left open on
the issue is told someone else saved it instead of saving over the poll. Nobody is made up to
vote. The patch says
"Polls: added a poll to the end of the newsletter's first issue, …" or why not;
`--skip poll-samples` leaves it out, and the community's sample poll too.

**Campaigns (PRD 145, part C).** Admin → Emails → Campaigns (`/admin/email/campaigns`) lists
them with their segment, status, recipients, opens, clicks and unsubscribes. **New campaign**
takes a name, the segment (Admin → Automations → Segments, PRD 123 part B) and a template to
start from; the editor (`/admin/email/campaigns/<id>`) has the name, subject, preview line, the
email and the segment, with its **reach**: how many it goes to, the first ten by name and
address, and how many in the segment are left out and why (an account that doesn't subscribe to
the newsletter, signed up but never confirmed, unsubscribed, or an address that bounced or
complained). **Send** sends it now and **Schedule** at a time, through the same dialogs, check
and test send as a post; once sent, **Results** has what a post's has, revenue included. Since
PRD 146 the campaign opens in the email editor (the site's page editor in email mode,
`CampaignEmailPage` in `features/email-editor/kinds.tsx`): the email is built with blocks, the
name, segment and reach are in the Style panel with nothing chosen, and Send waits on its
Checks. [Email](email) has how.

**Posts designed on the canvas (PRD 146, part C).** Under a post's words, **Design it on the
canvas** saves any unsaved changes and opens the post in the email editor, full window at
`/admin/newsletter/<id>/design` (`PostEmailPage` in `features/email-editor/post-kind.tsx`),
starting from blocks made from its Markdown. It saves as it goes, with **Save** to say so, and
has the post's History, comments and Share as any email's; its title, address, cover, who gets
it, publishing and sending stay in the post editor. A published web post's page changes as each
save lands, and the panel says so. Once a post has a design, its words field becomes a
"Designed on the canvas" card with **Open the canvas** and **Write it in Markdown again** (asked
first; the design is dropped when the post is saved). The email sends the design in place of
the body; `/newsletter/<slug>` draws the same design in the site's styles (`DesignedPost` in
`features/newsletter/designed-post.tsx`: a section on the background is the site's grey panel,
on the accent its yellow; headings sit a level under the title, so the title stays the page's
only h1; a button is the site's pill; columns stack on a phone; a card shows what the server
looked up and a social block the email brand's links; the footer isn't drawn). The post keeps
its title, cover, episode and poll around it. A post with a paywall break (`access` or a paid
part) isn't offered the canvas, and the server refuses a design on one, or a break on a designed
one (`designedWithBreak`, `breakInDesigned`). Saving a design also writes its words into `body`
as Markdown (`emailTreeMarkdown`), so search, the feed, reading time and translations keep
reading it; a translated page shows its translated words, not the design. A scheduled or sent
post opens shut. Posts written in Markdown are unchanged.

**Agents** draft and edit posts, ask for a time to send, and read results and sending health
(see [Agent tools](agent-tools)). They never send: `schedule_post` only puts a time forward,
and an admin confirms it in the editor.

## How it works

**Posts.** `apps/server/src/modules/newsletter/service.ts` owns posts. A save carries the
`updatedAt` it started from, and a save from an older copy is refused with `CONFLICT`. Only the
fields sent change: `postUpdateSchema` takes the input's defaults off, because `.partial()`
alone would fill a missing field with its default and reset the delivery, lock or segment. Statuses
are draft, scheduled, published and archived; a published post keeps its address, and one that
has been emailed can't be deleted (archive it). The body and the paid part are two Markdown
fields, `body` and `paidBody`; the break is where one ends and the other begins.

**What a reader gets.** The page API (`GET /api/pages?path=/newsletter/<slug>`) asks the
newsletter hook in `pages/routes.ts`. For a post with a paid part it checks the lock with the
same `lockCheck` as a members-only page (PRD 94): a reader who passes gets `paidBody`; anyone
else gets `paidBody: null` and `sealed`, the paywall's call to action. A sealed post is
`paywalled`, so the response varies on the cookie, an open copy is `private, no-store`, and the
server renderer never keeps a member's HTML for a visitor. Admins see drafts and scheduled
posts as a preview, kept by no one and never indexed; since PRD 156 (part B) the demo viewer
gets 404 like a visitor, so a draft's words and fields never reach a shared account.

**Who it emails.** `recipients.ts` takes the Audience's confirmed subscribers (PRD 27: double
opt-in only), leaves out suppressed addresses and anyone outside the segment's topics, then,
when `segment.segmentId` names a segment of people, anyone its rules don't match (read when
the post sends, a chunk at a time, through `segment-match.ts`; a segment that's gone matches
nobody, a save naming one that doesn't exist is refused, and a segment can't be deleted
while a post or its queued send names it; see [Automations](automations)), and splits the rest by copy. A subscriber whose verified account's plan passes the post's lock gets
the full copy; everyone else gets the free copy, which stops at the break with the paywall's
button. Paid and free segments use the same split.

**The block.** `sending.block()` refuses a send past the test list until:

- a provider is set (`RESEND_API_KEY`, or `EMAIL_PROVIDER=ses` with its keys);
- the sending domain and postal address are saved;
- the last domain check found SPF, DKIM and DMARC passing (`dns.ts`, by live lookup with a
  timeout); the reason names each failing record and the value to add;
- sending isn't paused for complaints.

Publishing a post that emails, or confirming a schedule, checks it first and is refused with
`SENDING_BLOCKED` and that reason. A test send isn't blocked by the records, so a writer can
see the email before the domain is set up.

**The queue.** Publishing writes a **send** and one **delivery** row per recipient, with the
copy each gets, in one transaction; the post's content is frozen into the send. The server's
tick (every 20 seconds, in `index.ts`) claims queued deliveries in batches of 100 with
`FOR UPDATE SKIP LOCKED`, renders each email (`renderNewsletterEmail` in
`packages/emails/src/newsletter.tsx`, with `fillEmail` from
`packages/contracts/src/newsletter-email.ts`) and hands the batch to the provider. A delivery is sent once even when two servers tick at
once, and a retried Resend batch carries the same idempotency key, so Resend sends nothing new.
SES has no such key, so a batch interrupted mid-call isn't resent. The tick also publishes
scheduled posts that come due, and clears the site's rendered pages when it does.

**Warm-up.** A new sending domain follows daily caps from its first broadcast: 50, 100, 200,
400, 750, 1,250, 2,000, 3,000, 5,000, 8,000, 12,000, 20,000, 30,000 and 50,000, then none. A
send bigger than the day's cap carries on the next day. Messages to an event's attendees
([Events](52-events.md)) go from the same sender and count toward the same cap
(`sentTodayFromSender`), and wait while sending is paused. An admin can turn the warm-up off for
a domain with a sending history.

**The email's design (PRD 145, part A).** Posts and welcome emails are drawn in React Email,
in the same frame and design as every other email the product sends ([Email](email) has how):
the logo, colours, fonts, button shape and footer set in Admin → Emails → Design, or the site's
own styles until one is saved. `renderNewsletterEmail(content, copy, frame)` renders a copy once
with slots (`%%LINK_n%%`, `%%VOTE_n%%`, `%%UNSUBSCRIBE%%`, `%%PREFERENCES%%`, `%%REFERRALS%%`,
`%%PIXEL%%`) and `fillEmail` puts in each recipient's, so tracking, polls, unsubscribe and the
free copy work as before; `tests/unit/email-design.test.ts` checks the links, images, words and
slots against the renderer before PRD 145 (`tests/fixtures/newsletter-email-v1.ts`). The postal
address is one value: Newsletter → Sending and the Design page both edit it. The editor's email
preview is the server's render (`POST /api/admin/newsletter/email-preview`, which only reads, so
the demo login can use it, at most 60 a minute per person with the Design page's), so it shows
the design and what will arrive.

**Templates and blocks (PRD 145, part B).** `POST /api/admin/newsletter/posts` takes an optional
`start` (a template's subject, preview line and words), so a new post begins with them; the
dialog lists the templates from `GET /api/admin/email/library`. The body's and paid part's
blocks (`::button`, `::card`, `:::columns`) are drawn by `renderNewsletterEmail`, and a card's
post or product is looked up when the send is queued, kept with the send's content so every
copy shows the same. The post's page, the RSS summary and the admin's web preview show the
blocks as plain links (`plainEmailMarkdown`). [Email](email) has the syntax and the rules.

**Campaigns (PRD 145, part C).** A campaign is a row in `newsletter_posts` with `kind`
`campaign` (migration 0154; posts are `post`), so the posts service saves, schedules, sends and
reports on it, and `/api/admin/newsletter/posts/<id>/…` serves both. `create` and `update`
hold it to an email: `delivery` is `email` (so no public read, feed, sitemap or search finds
it; the check constraint `newsletter_posts_campaign_email_only` holds every writer to that),
with no lock, paid part, episode, poll or comments, and its segment is everyone in the
newsletter narrowed to `segment.segmentId`. Its name is only the admin's: its send's content
carries `campaign`, so the email has no headline or byline and its HTML title is the subject.
`postIssues` with `campaign` refuses a send with no name, words or segment, and a scheduled
campaign can't drop its segment (unschedule it first), so it never widens to the whole list; a
sent one's segment can't change at all. The scheduler runs the same check when a post or
campaign comes due (`issueOf`): one emptied since it was scheduled is published with its send
paused, saying why, and resuming a send that hasn't started checks the post again and sends it
as it is now (`refreshUnstarted`). The posts list (`kind = 'post'`) leaves
campaigns out; `campaigns.ts` lists them (`GET /api/admin/newsletter/campaigns`), creates one
(`POST`, audited as `newsletter.campaign_created`) and works out the reach
(`GET …/campaigns/<id>/reach?segmentId=`, 20 a minute for each person; its sample masked for a
read-only account): the recipients are `recipientsOf`, exactly who the send would email; who's left out pages through the subscribers who aren't confirmed or are
suppressed, and the verified accounts with no subscriber row, matched against the segment's
rules with `matchByPlan`. A pending row with consent is "never confirmed"; one without (a
download only) counts as not subscribed. The segment's **Used by** names an unsent campaign,
and the segment can't be deleted while one uses it. Admin search finds campaigns and opens
them at their own address.

**Each email** has an HTML and a plain-text part, alt text on images, the postal address, why
the reader gets it, "Manage what you get", and the headers `List-Unsubscribe` (the audience's
one-click endpoint, `/api/audience/unsubscribe/one-click?token=…`) and
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058). One-click unsubscribes at once,
well inside Gmail and Yahoo's 48 hours, and the audience tells sending, so the address is left
out of the next send and of any batch not yet sent.

**Links and opens.** Each link in a broadcast goes through `/l/<token>` on the site's own
address, signed per delivery and link. A click is counted and redirected. A link to this site
gets `utm_source=newsletter`, `utm_medium=email`, `utm_campaign=<slug>` and
`utm_content=link-<n>`, so the visit is tagged to the post in Analytics; a link elsewhere goes
as written. A 1×1 image at `/l/o/<token>.gif` counts
opens. Clicks and opens within 10 seconds of sending, or from a scanner's user agent, are
counted as machine; opens from Apple's privacy proxy too. Results leave machine clicks out.

**Polls (PRD 120).** A post's poll is kept on its row (`newsletter_posts.poll`, jsonb) as
`Poll`, with ids `settlePoll` gives on the server: an edit keeps an answer's id, and so its
votes, when the answer comes back with it. Votes are rows in `poll_votes`, shared with the
community's polls (`modules/polls/service.ts`), and counts are counted from them.

- **On the page.** The post's server render carries the poll's words, so the block draws it at
  once; the browser then asks `GET /api/newsletter/posts/{id}/poll` for it as this reader sees
  it, and a signed-in member votes with `PUT` and `{ choices }` (none takes the vote back; 30
  a visitor in 10 minutes).
  Someone signed out reads "Sign in to vote, or vote from the email." with a sign-in link (a
  vote is a 401). The read-only demo can't vote (403). A post that isn't on the site answers
  404, except to an admin, who sees "Votes open once the post is published." (a vote is a 403):
  drafts are an admin's alone, so the demo viewer and content editors get the 404 too.
  A closed poll's vote is a 409.
- **In the email.** Each answer is a link, `%%VOTE_<n>%%` in the rendered email, filled per
  delivery with `/email/poll?token=<delivery>.<answer>.<signature>` (signed over
  `vote:<delivery>:<answer>` like the other one-click links). Vote links don't go through
  `/l/`, so they're not counted as clicks. A test send's links open `/email/poll?test=1`,
  which counts nothing. A closing time in the email is written in UTC and says so; a post sent
  after its poll closed says "This poll has closed." instead of asking for a vote.
- **The vote page.** `/email/poll` sends the token once on arrival with
  `POST /api/newsletter/poll-votes` (a visitor write: the token says whose vote), so a scanner
  that only fetches the link never votes. A click from a scanner's user agent or within 10
  seconds of sending isn't counted; the page shows the poll to answer instead. In a poll of
  several answers, each click adds its answer. The page then shows the counts (as the poll
  allows), with **Change my vote** sending `{ token, choices }`, until the poll closes. A link
  to an answer since taken out says "That answer was taken out of the poll. Choose another."
  It allows 30 a visitor in 10 minutes.
- **Who's voting.** A subscriber whose address belongs to a verified account votes as that
  member, so their vote from the email and on the page is one; otherwise they vote as the
  subscriber. One vote each either way.
- **Who sees what.** The team (admins and the read-only demo) sees the counts whatever the
  poll says. Results add the tally (`polls.tally`, with the split between the site and email).
  No one is shown who voted for what in a newsletter's poll.
- **Edits.** Taking an answer away deletes its votes; making several answers one each, taking
  the poll away or replacing it deletes every vote (`pollEditLosses`). Deleting the post
  deletes its votes.

**Bounces and complaints.** The provider's webhook (Resend's signed with Svix, or SES's
through SNS with its signing certificate checked) reports deliveries, bounces and complaints.
It serves account mail too: each message is tagged `stream=newsletter` or `stream=account` when
it's sent, and each event carries its tag. Account mail's bounces and complaints are only logged
("An account email wasn't delivered", without the address; see [Email](email)). For the
newsletter's:

- a hard bounce, or a soft bounce on the third try, suppresses the address for good;
- an earlier soft bounce is retried four hours later, even after the send is marked sent;
- a complaint suppresses the address and unsubscribes it in the Audience;
- a send Resend skipped because the address is on its suppression list (`email.suppressed`)
  counts as a hard bounce;
- when complaints reach 0.3% of a send, sending pauses with the reason in Admin, and an admin
  resumes it after looking. Admin warns from 0.1%. Resend's own policy wants under 0.08%.

**The pre-send check** (`presendIssues`) reports errors (no postal address, an empty post)
and warnings: images without alt text, links to pages that don't exist on the site, the HTML
against Gmail's ~102 KB clip, fewer than 60 words an image, spam-trigger phrases, and a subject
in capitals, with repeated `!` or `$`, or longer than inboxes show, a block line that isn't
written right (by line number, as it shows as text), and a card whose post or product isn't
there any more (it's left out of the email).

**Welcome emails** (`welcome.ts`, part B). The six emails (`welcome-1` to `-3`, `paid-1` to
`-3`) are rows of `newsletter_welcome_emails`. One that's on has one open send of kind
`welcome` (no post), and each new subscriber gets a delivery on it due at their confirmation
plus the delay. The audience's `onSubscribed` listener enrols a subscriber when they confirm;
billing's `planChanged` hook enrols an organisation's confirmed-subscriber members, after the
webhook commits, when it goes from the free plan to a paid one. Deliveries go through the same
tick as broadcasts, so the provider adapter, warm-up caps, the complaint pause, suppressions,
unsubscribes, tracked links and `List-Unsubscribe` all apply. Welcome deliveries are claimed
before a broadcast's, so a big send under warm-up caps doesn't hold them past their time, and a
welcome send's complaints can pause sending only once it has gone to 200 people (one complaint
from the first reader would otherwise be 100%). Links carry
`utm_campaign=welcome:<n>` (or `paid:<n>`). Nothing is queued while `sending.block()` refuses,
so a site with no provider key builds up no backlog, and a delivery that couldn't go within two
days of its time (`welcomeLateDays`) is skipped rather than sent late. Turning an email off
skips what it hasn't sent.

**Referrals** (`referrals.ts`, part B). A confirmed subscriber's code
(`newsletter_referral_codes`) is made the first time they open their page while referrals are
on. `rememberFriend()` keeps `?friend=` in session storage (the latest link followed wins),
and the newsletter signup, the `NewsletterSignup` block, any form with the newsletter as a
destination (overlays too), a paywall's "Free with your email" box (`/api/site/paywall-email`)
and a free tool's "Email me this" with its consent box ticked (`emailToolResult`) send it as
`referral` (`friendCode()`); the audience hands it to `onSubscribed`, which the tool's consent
signup now tells too. A referral (`newsletter_referrals`) is refused when the
newcomer's mailbox is the referrer's (`mailboxOf`: lower case, `+tags` off, Gmail's dots off)
or its domain is a throwaway one (`isDisposableEmail`, subdomains too), and counts only once
the newcomer confirms. A link only counts while its referrer is still subscribed. Each
confirmation (and opening the page) checks the referrer's milestones, and a reward they've
reached is granted once (`newsletter_referral_grants`, unique per subscriber and reward) and
audited as `newsletter.reward_granted`. While referrals are off, signups through a link still
count but no reward is granted until they're on again. Claiming a course reward enrols the
subscriber's verified account (an enrolment they already have, bought or granted, is kept as
it is) and is audited as `newsletter.reward_claimed`. Referrals never touch the affiliate `ref` cookie,
commissions or payouts. The page's token is the subscriber's unsubscribe token, as
`/email/preferences` uses, and it shows only that subscriber's own numbers.

**Subject tests** (`subject-test.ts`, part B). When a post with `subjectB` and a
`subjectTest` is published, each recipient is put in a group by a hash of the send's id and
their address: `sample`% of the list split evenly between the two subjects, the rest held. The
split is the same however the list is ordered, and a list too small to give each subject one
reader isn't tested. After `waitHours` the tick counts each subject's human clickers
(machine clicks left out), the one with more wins (a tie keeps the first), and the held
deliveries are queued with the winner. The decision is audited as
`newsletter.subject_test_decided`.

**Revenue per post** (`revenue.ts`, part B). Analytics' event store hands each stored
`page_viewed` tagged `utm_source=newsletter` to the newsletter, which keeps it in
`newsletter_visits` with its campaign (the post's slug or a welcome email's). Conversions come
from what's already stored: sign-ups and first payments on `first_touches` (PRD 38), invoices
on `paid_invoices` (billing's invoice listener writes them) and paid store orders. Last touch
credits the newsletter visit nearest before the conversion within 30 days; first touch credits
the post when the visitor's first visit to the site came from it. `GET
/api/admin/newsletter/revenue?days=` feeds the Analytics view, and a post's results carry its
own. Nothing reads Stripe. The server's daily prune (`pruneVisits`, in `index.ts`'s
`pruneEvents`) deletes visits older than Analytics' `retentionDays` (400), as it does the page
views they came from.

**Imports** (`imports.ts`, `import-routes.ts`, part C1). The browser reads the export (a zip
is unpacked there with `fflate`, keeping only the lists, posts' pages, JSON and feeds the
import reads) and POSTs the files as text, up to 24 MB, so the two routes are spared the app's
1 MB body limit (`isNewsletterImportUpload`). `packages/contracts/src/newsletter-import.ts`
reads each platform's files, so the dry run and the import read them the same way: Substack's
`paywall-jump` element and Ghost's `<!--members-only-->` comment mark the break, subscribe
forms and buttons are dropped, the HTML becomes Markdown (`htmlToMarkdown`, the course
import's), beehiiv's email HTML is cut to its `content-blocks` row, and a date without a zone
is UTC. Each post keeps where it came from in `newsletter_posts.origin` (`substack:142391205`,
unique), and inserts skip an origin already there, so a second run, or two at once, adds
nothing twice; a taken slug gets `-2`. Subscribers go through the audience service's
`importSubscribers`, which inserts them with their tokens and `source` `import:<platform>`
and skips addresses already there; it never calls the signup or confirmation listeners, so
no confirmation, welcome email or referral follows. Bounces and complaints are added to
`newsletter_suppressions`. Each import is a `newsletter_imports` row with its counts, and is
audited as `newsletter.imported` with counts only; `/check` writes nothing and isn't audited.

Paying subscribers' subscriptions (part C3) are billing's: `imports.ts` passes each paying
person's address and Stripe customer to `billing.claims.match`, which reads Stripe (the
gateway's `liveSubscriptions`) and says whether it moves or why not, before anything is
written; a Stripe error fails the check with a 502 rather than guessing. The import's
`claims.record` keeps each that moves as a `subscription_claims` row (source
`newsletter-import:<platform>`, the import's id) and `claims.attachSource` links those whose
person is here; the rest wait. How a claim becomes a subscription, through Stripe's webhook,
is in [Billing](billing). `GET /api/admin/newsletter/imports` carries the claims' counts.

**Translations** (`translations.ts`, part C2). `newsletter_post_translations` keeps one row
per post and language: `fields` is the draft by field key, `published` the copy readers get,
`source` each field's original when it was last translated (a field whose original differs now
is outdated), and `drafted_by_agent`. Only the site's other languages are accepted. A save
carries the `updatedAt` it started from, like a post's, and only the fields sent change; a
field left blank falls back to the original for readers. Publishing needs a title, and an
agent's draft is published only from the editor, with the copy it was opened at. The page hook
in `reach-routes.ts` answers `/<language>/newsletter/<slug>` with the post as the original's
hook made it (so the lock is checked once) translated by `translatePost`: a sealed post stays
sealed, and an opened one gets the translated paid part. The response carries the page's
language and alternates, so the server render writes `hreflang` and the canonical. `GET
/api/newsletter/archive/<language>` is the archive with each card translated where it can be.
`sources.ts` adds each published translation to the sitemap and search with the original's
alternates. Agents read a post with `get_post_text` and save a language with
`save_post_translation`, which keeps every link and image address exactly as in the original
(PRD 60's `linkChanges`).

**Recommendations** (`recommendations.ts`, part C2). `newsletter_recommendations` holds up to
twelve, by `position`. Addresses must be https. `GET /api/newsletter/recommendations` is the
public list (name, description, logo, host and this site's link); the address itself is only
in the redirect. `GET /api/newsletter/recommendations/<id>/go` adds one to `clicks` unless the
request has no user agent, is a known crawler, link preview or script (`isBot`, the site's rule
for counting visits) or a browser's prefetch, then redirects with `302`. Clicks are a count: no reader, cookie
or address is stored. The block reads the list once per tab (`["newsletter-site",
"recommendations"]`), and admin writes clear it.

**What the demo login sees** (PRD 114). Grow, the Analytics view and a post's results are
counts, sums and the creator's own words, so a viewer reads them as they are. The one value
masked is a coupon milestone's promotion code, which works for whoever reads it: a viewer gets
"Hidden in the demo" (`privacyOf`). The test list on Sending and the suppressions are masked as
PRD 114 set out.

### Podcasts (PRD 122, part A)

An episode is a post with `newsletter_posts.episode` set: `{ audioId, duration, number,
season, type, explicit, paid }` (`episodeSchema`), so the archive, the paywall and the email
come with it. The audio is a library file of kind `audio`, MP3 or M4A up to 100 MB (see
[Media library](media)). The editor's **Podcast episode** field reads its length in the browser
when it's chosen, and asks for minutes when it can't. A paid episode needs the post's lock
(`postIssues`): **Members only** adds a paywall break when the post has none, and
`hasPaidPart` counts a paid episode, so a post can be paid with no paid words. A web-only
episode publishes without the sending block, like any web-only post.

**The page.** The post's page API gives `episode` (`siteEpisodeSchema`): its facts and, for a
reader who hears it, `audio: { src, mime }`. A paid episode the reader doesn't pass has
`audio: null`, and the player shows locked above the paywall. The player
(`blocks/episode.tsx`) plays, seeks, goes back 15 and on 30 seconds and changes speed.
**Listen in your podcast app** shows the public feed with Copy and Open in Apple Podcasts,
Overcast or Pocket Casts, Follow links once the show's Apple and Spotify pages are saved, and,
when paid episodes are published, the signed-in reader's private feed (made when they ask,
`POST /api/newsletter/podcast/feed`) or a link to sign in. The archive's card says
"Episode, 45 min" instead of the reading time (`episodeLength` in `packages/contracts/src/podcast.ts`:
seconds under a minute, "4 sec", then the nearest minute, then hours and minutes), and the email has a Listen button to the post's
page, since email can't play audio.

**Audio is never at /media.** `media.open` refuses kind `audio`, so a file's address can't
outlive who may hear it. The podcast routes serve it, outside `/api` so podcast apps find it on
the site's domain (Caddy and Vite send `/newsletter/podcast.xml` and `/newsletter/podcast/` to
the server; a post whose address starts "podcast" stays a page):

| Address | What it is |
| --- | --- |
| `/newsletter/podcast.xml` | The public feed: the free episodes, newest first, up to 1,000, with Apple's tags (`itunes:image`, `itunes:category`, `itunes:explicit`, `itunes:type`, each episode's `itunes:duration`, `itunes:episode`, `itunes:season` and `itunes:episodeType`, and `itunes:owner` once an email is set). Cached 5 minutes. |
| `/newsletter/podcast/audio/<postId>.<mp3\|m4a>` | A free episode's audio, or a paid one for a signed-in reader past its lock (the site's player). Range, HEAD, ETag, 304 and 416. A free one is cached 5 minutes, so an episode made paid soon stops coming from caches. |
| `/newsletter/podcast/<nonce>.<signature>.xml` | A member's private feed: the free episodes and the paid ones their plan passes, checked on every fetch (`viewers.ofMember`), with `itunes:block`, `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`. |
| `/newsletter/podcast/<token>/<postId>.<ext>` | A private feed's audio, checked the same way on every request. |
| `/newsletter/podcast/artwork/<id>-<revision>.jpg` | The show's artwork as a square JPEG of 1400 to 3000 pixels, cropped around its focal point, cached a year (the revision changes on Replace). Made on its first request, in the media library's image queue under its pixel limit; a library file replaced by one Apple doesn't take (an SVG or GIF, or under 1400 pixels) answers 404, and one that didn't come out is tried again after ten minutes. |

The feeds answer 404 until the newsletter's post page is published. Audio and artwork, public and
private, carry `Cross-Origin-Resource-Policy: cross-origin` like the media library's files, so
players on other sites (Apple Podcasts or Pocket Casts on the web) can load them.

**Private feeds.** `newsletter_podcast_feeds` holds a row per member who asked: a random
nonce. The address is the nonce and an HMAC of the user and the nonce under the server's secret
(`signatureOf`, as the events calendar feed signs its own). A wrong signature, a banned account
or a read-only one answers 404, and the demo login gets 403 when it asks for an address.
Two first requests at once get the same address (the first nonce written is kept).
**Make a new address** (`{ "reset": true }`) replaces the nonce, so the old address and its
audio links stop working. When a plan is cancelled, the next fetch drops the paid episodes and
their audio answers 404. The request log leaves the token out (`loggedPath`).

**Admin → Newsletter → Podcast** (`/admin/newsletter/podcast`; `GET` and `PUT
/api/admin/newsletter/podcast`, the save audited as `newsletter.podcast_updated`) keeps the show
in the one `newsletter_podcast` row: its name (blank uses the site's), description, author,
artwork (a library image at least 1400 pixels on its shorter side; the save refuses a smaller
one), Apple's category and subcategory, language, order (episodic or serial), explicit, the
owner's name and email, copyright, and the show's Apple Podcasts and Spotify pages. Its checks
(`podcastChecks`) say what Apple and Spotify still need, and it says **Ready to submit** when
every required one passes. It shows the public feed to submit once, and counts of episodes and
of members with a private feed (a count, never who).

### Environment

| Variable | What it does |
| --- | --- |
| `RESEND_API_KEY` | Resend's API key (`re_...`). Set, Resend sends. |
| `RESEND_WEBHOOK_SECRET` | The signing secret (`whsec_...`) of the Resend webhook at `/api/newsletter/webhooks/resend`. Unset, that address answers 404 and bounces aren't heard. |
| `EMAIL_PROVIDER` | `resend` or `ses`, for the newsletter and account mail. Unset: Resend when its key is set, SES when its keys are, otherwise the newsletter goes to the server log outside production and nowhere in production. The old `NEWSLETTER_PROVIDER` is still read for one release; `EMAIL_PROVIDER` wins if both are set. |
| `AWS_SES_REGION`, `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY` | Amazon SES (SESv2), with keys allowed `ses:SendEmail`. |
| `AWS_SES_CONFIGURATION_SET` | The configuration set sends go through; its event destination is the SNS topic. |
| `AWS_SES_SNS_TOPIC_ARN` | The topic subscribed to `/api/newsletter/webhooks/ses`. Messages from any other topic are refused. |

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/contracts/src/newsletter.ts` | Post, segment, send, results, settings and DNS schemas; limits, the warm-up caps and complaint rates; `dnsBlock`. |
| `packages/contracts/src/newsletter-email.ts` | What a copy is, the frame's settings, slots per recipient and `fillEmail`, `presendIssues` and the spam phrases. |
| `packages/emails/src/newsletter.tsx` | `renderNewsletterEmail`: a post's HTML and text in the email design, the free copy at the break, with slots. |
| `packages/contracts/src/newsletter-site.ts` | Addresses (`/newsletter`, `/l/`), the archive and public post shapes, head tags and structured data. |
| `packages/contracts/src/site-template/pages/newsletter.ts` | The post and archive system pages. |
| `packages/contracts/src/site-template/newsletter-issue.ts`, `apps/server/src/modules/newsletter/samples.ts` | The template's sample issues (PRD 106, part B), and adding each once to a newsletter with no issue of its own beyond drafts. |
| `packages/contracts/src/newsletter-translations.ts`, `newsletter-recommendations.ts` | Part C2: a post's text fields, limits, `translatePost` and `translatePostCard`, outdated fields and the translation shapes; recommendation limits, input, host and link. |
| `packages/db/src/schema/newsletter-reach.ts` | `newsletter_post_translations` and `newsletter_recommendations`. |
| `apps/server/src/modules/newsletter/translations.ts`, `recommendations.ts`, `reach-routes.ts` | Translated posts, recommendations and their routes, and the page hook for `/<language>/newsletter`. |
| `apps/server/src/modules/agent-tools/post-translation-tools.ts` | `get_post_text`, `save_post_translation`. |
| `apps/web/src/features/newsletter/admin/translations.tsx`, `recommendations.tsx` | The editor's Translations panel and Grow's Recommendations card. |
| `apps/web/src/features/newsletter/blocks/recommendations.tsx`, `recommended.tsx` | The recommendations block, its cards and the list after a signup. |
| `packages/contracts/src/newsletter-grow.ts` | Part B: welcome email ids, campaigns and input; referral codes, rewards, limits, `mailboxOf`, `isDisposableEmail`; the Grow overview and referral page shapes. Subject tests, post revenue and the revenue report are in `newsletter.ts`. |
| `packages/db/src/schema/newsletter.ts` | `newsletter_posts`, `_sends`, `_deliveries`, `_links`, `_clicks`, `_suppressions` and the `newsletter_settings` row; from part B `newsletter_welcome_emails`, `_referral_codes`, `_referrals`, `_referral_rewards`, `_referral_grants` and `_visits`; from part C1 `newsletter_imports` and `newsletter_posts.origin`. |
| `packages/contracts/src/newsletter-import.ts` | Part C1: the import's input and limits, reading each platform's posts and subscribers (with their Stripe customer, part C3), and the dry run's and record's shapes. |
| `apps/server/src/modules/newsletter/imports.ts`, `import-routes.ts` | The dry run, the import, the earlier imports, and their admin routes. |
| `apps/server/src/modules/billing/claims.ts` | Part C3: paying subscribers' Stripe subscriptions matched, kept and linked to their person's workspace (see [Billing](billing)). |
| `apps/server/src/modules/newsletter/welcome.ts` | Welcome emails: saves, tests, enrolling at confirmation and on a paid plan, skipping late ones. |
| `apps/server/src/modules/newsletter/referrals.ts` | Referral codes, counting and refusing referrals, milestones, grants and the subscriber's page. |
| `apps/server/src/modules/newsletter/subject-test.ts` | The split, the winner and sending it to the rest. |
| `apps/server/src/modules/newsletter/revenue.ts` | Newsletter visits, and revenue per post and welcome email, first and last touch. |
| `apps/server/src/modules/newsletter/service.ts` | Posts: saves, publishing, scheduling, the archive and what a reader sees. |
| `apps/server/src/modules/newsletter/sending.ts` | The block, settings, the queue, tests, webhooks' effects, tracking, results, health and suppressions. |
| `apps/server/src/modules/newsletter/recipients.ts` | Who a segment emails, and which copy each gets; `matchByPlan`, a segment's rules read with each person's plan. |
| `packages/contracts/src/campaigns.ts` | PRD 145 part C: a new campaign, the list's rows, the reach and the reasons someone is left out. |
| `apps/server/src/modules/newsletter/campaigns.ts`, `campaign-routes.ts` | The campaigns list, creating one, its reach and who's left out, and their admin routes. |
| `apps/web/src/features/email/campaigns/` | Admin → Emails → Campaigns: the list, New campaign, the segment picker and the reach; the editor is the email editor's campaign page (`CampaignEmailPage` in `features/email-editor/kinds.tsx`, PRD 146). |
| `apps/server/src/modules/email/transport.ts` | The provider adapter, shared with account mail: Resend, SES, the development log and the tests' fake. |
| `apps/server/src/modules/newsletter/dns.ts` | The records to add and their live checks. |
| `apps/server/src/modules/newsletter/webhooks.ts` | Svix and SNS verification, and each provider's events with their stream. |
| `apps/server/src/modules/newsletter/routes.ts` | Admin, public, webhook and `/l/` routes, and the page API's hook. |
| `apps/server/src/modules/newsletter/rss.ts`, `sources.ts` | The feed, and the posts in the sitemap, llms files and search. |
| `apps/server/src/modules/agent-tools/newsletter-tools.ts` | `draft_post`, `update_post`, `schedule_post`, `post_results`, `newsletter_health`. |
| `apps/web/src/features/newsletter/admin/` | Admin → Newsletter: posts, the editor (with the subject test), results, Sending, Grow (`grow.tsx`) and Import (`import.tsx`). |
| `apps/web/src/features/newsletter/referrals.tsx` | `/email/referrals`, the subscriber's referral page. |
| `packages/contracts/src/polls.ts`, `apps/server/src/modules/polls/service.ts` | PRD 120: the poll, its limits, edits and closing time; votes, counts and tallies, shared with the community. |
| `apps/server/src/modules/newsletter/polls.ts` | Who may vote on the page, and votes from the email's links (`voteUrl`, `readVote` and `voteFrom` in `sending.ts` sign and read them). |
| `apps/web/src/features/newsletter/poll.tsx`, `poll-email.tsx`, `admin/poll-fields.tsx` | The post's poll on its page, `/email/poll`, and the editor's poll; the card is `features/polls/poll-card.tsx`. |
| `apps/web/src/features/admin/newsletter-report.tsx` | Admin → Analytics → Newsletter. |
| `packages/contracts/src/overlay-starters/list.ts` | The "Sent by a friend" starter (`sent-by-a-friend`). |
| `apps/web/src/features/newsletter/blocks/` | The post and archive blocks the system pages use, the Post blocks (`pieces.tsx`, PRD 156), and the signup block any page can hold (`signup.tsx`). |
| `apps/web/src/features/editor/post-preview.tsx` | Previewing a post on the Post page's canvas (PRD 156, part B), from `GET /api/admin/newsletter/page-preview`. |
| `apps/web/src/features/newsletter/preferences.tsx` | `/email/preferences`. |
| `packages/contracts/src/feature-catalogue.ts`, `site-template/pages/features.ts` | The Newsletter entry (group grow) and its page, `/features/newsletter`. |
| `packages/contracts/src/podcast.ts` | PRD 122: the episode and show schemas, Apple's categories, the addresses, the checks, `episodeLength`, `playerTime` and `podcastAppLinks`. |
| `packages/db/src/schema/podcasts.ts` | `newsletter_podcast` and `newsletter_podcast_feeds`; an episode is `newsletter_posts.episode`. |
| `apps/server/src/modules/newsletter/podcast.ts`, `podcast-routes.ts` | The show, the feeds' XML, private feed addresses, who hears an episode, the artwork and their routes. |
| `apps/web/src/features/newsletter/admin/episode.tsx`, `podcast.tsx` | The editor's episode field, and Admin → Newsletter → Podcast. |
| `apps/web/src/features/newsletter/blocks/episode.tsx` | The player and Listen in your podcast app. |
| `docs/public/56-the-newsletter.md`, `apps/web/tests/demos/recipes.ts` | The public guide and the `newsletter` clip's recipe. |

## Change it

### Set up sending with Resend

1. Choose the sending subdomain, such as `news.example.com`, and add it as a domain in Resend.
   Keep open and click tracking off for it: the newsletter tracks its own. Account mail's
   `mail.` subdomain goes in the same Resend account (see [Email](email)).
2. Set `RESEND_API_KEY` on the API service.
3. In Resend, add a webhook at `https://<web domain>/api/newsletter/webhooks/resend` for
   `email.delivered`, `email.bounced`, `email.complained` and `email.suppressed`, and set its
   signing secret as `RESEND_WEBHOOK_SECRET`. The one webhook serves both streams.
4. In Admin → Newsletter → Sending, save the from name, the domain and the postal address.
5. Add the records Sending lists at your DNS host:
   - MX `send.news.example.com` → `10 feedback-smtp.<region>.amazonses.com` (the return path);
   - TXT `send.news.example.com` → `v=spf1 include:amazonses.com ~all`;
   - TXT `resend._domainkey.news.example.com` → the `p=…` key Resend shows;
   - TXT `_dmarc.news.example.com` (or `_dmarc.example.com` for the whole domain) →
     `v=DMARC1; p=none; rua=mailto:dmarc@example.com`.
6. Press **Check again** beside the records. When SPF, DKIM and DMARC pass, the block lifts. Send a test first.

### Set up sending with Amazon SES

1. Create the domain identity in SES with Easy DKIM, and a configuration set whose event
   destination is an SNS topic for sends, deliveries, bounces and complaints.
2. Subscribe the topic to `https://<web domain>/api/newsletter/webhooks/ses` over HTTPS. The
   server confirms the subscription itself.
3. Set `EMAIL_PROVIDER=ses`, `AWS_SES_REGION`, the keys, `AWS_SES_CONFIGURATION_SET` and
   `AWS_SES_SNS_TOPIC_ARN`. Account mail goes through SES too.
4. In Sending, save the domain and paste the three DKIM tokens SES shows. Add the three CNAMEs
   `<token>._domainkey.news.example.com` → `<token>.dkim.amazonses.com`, a custom MAIL FROM of
   `send.news.example.com` (its MX and SPF as above), and DMARC. Press **Check again**.

### Sell a paid newsletter

A paid subscription is a plan; there's no second subscription system. Add a "Supporter" plan
(see [Billing](billing)), ranked below Pro, then lock each paid post with
`{ "plans": ["supporter", "pro", "team"] }`, or with `{ "paid": true }` to let every paid plan
read. Readers who don't pass get the paywall at the
break, on the web and in their email, and its button opens Checkout.

### Add a spam phrase or a pre-send check

Add the phrase to `spamPhrases`, or the check to `presendIssues`, in
`packages/contracts/src/newsletter-email.ts`, with a case in
`apps/server/tests/unit/newsletter.test.ts`. An error is something to fix before sending; a
warning is the writer's call.

## Rules

- Only confirmed subscribers are emailed. Never add members or form answers to the list
  without their double opt-in. A campaign follows the same rule: it reaches the confirmed
  subscribers in its segment, and names how many it leaves out and why, never who. The one exception is an import of people who subscribed to this
  newsletter on Substack, beehiiv, Ghost or Kit, on the admin's word: they join confirmed, with
  no email, and unsubscribes, bounces and complaints there stay off the list.
- Imports never email anyone and never call the signup or confirmation listeners. Imported
  posts are published web only or saved as drafts; only an admin sends a post.
- Paid subscribers' payments stay in the creator's Stripe. An import never writes subscription
  rows and never charges anyone: it asks Stripe to name the workspace on an existing
  subscription, and Stripe's webhook, their only writer, writes it.
- A moved subscription goes only to someone who verified its address. Don't match by name or
  link an unverified account.
- Sending past the test list stays blocked until SPF, DKIM and DMARC pass. Don't bypass the
  block for a deadline: a domain that sends unauthenticated mail to Gmail and Yahoo is
  rejected or filtered, and its reputation takes weeks to recover.
- Every broadcast carries `List-Unsubscribe` and `List-Unsubscribe-Post`, the postal address
  and why the reader gets it. One-click must keep working without a sign-in.
- Suppressions are kept for good. Removing one is an admin's decision, audited, for an address
  that asked to come back.
- The paid part never reaches a reader who doesn't pass the lock: not in the page API, the
  rendered HTML, the RSS feed, search, the llms files, an agent's read or the free copy.
- Tests use the fake transport and a DNS table. They never call Resend, SES or a resolver.
- Agents never send or schedule. `schedule_post` only asks.
- Report opens as including privacy opens. Compare posts by clicks, and pick a subject test's
  winner by clicks too.
- Welcome emails go through the same queue and block as broadcasts. Don't send them another way.
- Referrals are not affiliates: they never write commissions, payouts or the `ref` cookie. Only
  confirmed double opt-ins count, and each reward is granted once and audited.
- A subscriber sees only their own referrals. Admin shows referral counts, not who referred whom.
- Revenue per post reads what Analytics and billing stored. It never calls Stripe.
- A translation never opens what the lock keeps shut: the translated paid part only replaces a
  paid part the server already gave that reader.
- A translation keeps the original's links and images. Agents can't add, drop or change one,
  and a person publishes what an agent wrote.
- A paid episode's audio never reaches someone its lock keeps out: not at `/media`, not in the
  public feed, and not in a private feed whose member's plan has stopped. Check who may listen
  on every request; don't cache it.
- A private feed is its member's alone. Admin shows how many there are, never whose or their
  addresses, and the demo login gets none.
- A poll's vote links are signed per delivery and answer, and only a `POST` from the vote page
  counts one. Never count a vote on a `GET`, and keep vote links out of click tracking.
- Recommendations go out through `/go` and count clicks only. Don't add the reader's address,
  a cookie or a referral code to the click or the newsletter's address.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/newsletter.test.ts
```

```bash
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/newsletter.test.ts
```

The integration test publishes a paid post to subscribers through the fake transport and
checks the block, the single send, the free copy, one-click unsubscribe, signed webhooks, a
soft bounce sent again, the complaint pause, tracking, results, what visitors and members see,
the feed, the sitemap and the agent tools. For PRD 120 it adds a poll, keeps it through an
edit, keeps a draft's poll from readers, then votes from the email's links (a scanner and a
forged token not counted, a second link moving the vote), shares a member's email vote with the
page, reads the results' split, and checks that taking an answer away deletes its votes.
`tests/unit/polls.test.ts` covers the email's vote links in both copies and where the poll
sits. `playwright test polls` drives `/email/poll`: a vote counted once, the counts, a changed
answer, a test send's link and a broken one.
It also asks `GET /api/admin/newsletter/page-preview` for the draft (PRD 156, part B): sealed
for the admin, its author's bio as plain words, refused to visitors and members, and nothing
of it for the demo viewer, who gets 404 on the draft's page. `tests/unit/data-fields.test.ts`
covers the post and author fields, and that none carries the paid part;
`playwright test post-blocks` drives Previewing a post and the Post blocks.

```bash
pnpm --filter @repo/web exec vitest run tests/ssr-newsletter.test.tsx
```

```bash
WEB_PORT=<port> pnpm --filter @repo/web exec playwright test tests/e2e/newsletter.spec.ts
```

The server render test checks a sealed post, the head and the archive; the Playwright spec
drives the archive's search, a post's signup, `/email/preferences` and Admin → Newsletter
against a stubbed API, including a subject test and a sent post's results.

Podcasts (PRD 122):

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/podcasts.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/podcasts.test.ts
WEB_PORT=<port> pnpm --filter @repo/web exec playwright test tests/e2e/podcasts.spec.ts
```

The unit test checks both feeds' XML (well formed, Apple's required tags, escaping), the
artwork's crop, the checks and the email's Listen button. The integration test uploads audio,
publishes a free and a paid episode, checks the public feed and Range requests, refuses paid
audio to visitors, gives a member a private feed through Stripe's signed fixtures, drops the
paid episode when the plan is cancelled, resets the address and checks the artwork. The spec
drives the player, Listen in your podcast app, the editor's Members only and Admin → Newsletter
→ Podcast against a stubbed API.

Part B:

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/newsletter-grow.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/newsletter-grow.test.ts tests/integration/form-destinations.test.ts
WEB_PORT=<port> pnpm --filter @repo/web exec playwright test tests/e2e/newsletter-grow.spec.ts
```

The unit test covers the subject test's split and winner, `mailboxOf`, throwaway domains, the
schemas, welcome campaigns, the friend starter and the footer's "Refer a friend". The
integration test sends welcome emails through the fake transport (none while blocked, none
after an unsubscribe, the paid welcome on an upgrade), counts and refuses referrals, grants a
milestone once, shows a viewer totals only, runs a subject test to its winner and, with
Stripe's signed fixtures, traces a click to a sign-up and the plan it paid for. The
Playwright spec drives Grow as an admin and a viewer, the referral page, the Analytics view
and the friend overlay.

Part C1:

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/newsletter-import.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/newsletter-import.test.ts
WEB_PORT=<port> pnpm --filter @repo/web exec playwright test tests/e2e/newsletter-import.spec.ts
```

The unit test reads each platform's fixtures (`apps/server/tests/fixtures/newsletter-import/`):
the paywall splits, locks, drafts, skipped rows, beehiiv's content block and thumbnails,
Ghost's images and email-only posts, Kit's feed, and where each subscriber stood. The
integration test dry-runs and imports Substack's posts (published web only, nothing sent, a
re-run adding nothing), refuses subscribers without the admin's word, imports Substack's and
Kit's lists with no listener heard, suppresses bounces and complaints, leaves an address
already here alone, refuses the viewer and members, and checks the audit holds counts only.
The Playwright spec unpacks a Substack zip in the browser, dry-runs and imports it, holds a Kit
list until the box is ticked, sends Ghost's site address, and checks the viewer and a phone.

Part C3:

```bash
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/newsletter-paid-moves.test.ts
```

Against a fake Stripe gateway and the signed `customer.subscription.updated.moved` fixture
(nothing reaches Stripe), it dry-runs a Ghost list whose paying members' customers move or
can't (another address, a price on no plan, nothing live, canceled, no customer), with nothing
written; imports it, linking the member who's here at once with the workspace in the
metadata Stripe is asked for; refuses checkout meanwhile (`MOVING`); delivers the webhook,
which writes Pro at the old price with `moved` set; counts the claims; adds nothing on a second
import; asks again after a refusal once due; and links a member who signs up later when they
make a workspace. The unit test reads each platform's Stripe customer column, and the
Playwright spec shows a check with moves, notes and the earlier imports' counts.

Part C2:

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/newsletter-reach.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/newsletter-reach.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-newsletter-reach.test.tsx
```

The unit test covers a sealed post in a language, cards, outdated fields, field checks and
recommendation addresses. The integration test drives the admin routes as an admin, a viewer
and no one, an agent's translation (a changed link refused, publishing only from the editor),
the French page sealed and opened, the archive, the sitemap, an outdated field, and
recommendations' limits, order and click counting (crawlers and prefetches left out). The
server render test checks the French post's alternates and topic links, the French archive's
cards and the block. The Playwright specs drive the Translations panel (`newsletter.spec.ts`),
Grow's Recommendations as an admin and a viewer, and the block and the list after a signup
(`newsletter-grow.spec.ts`).

Campaigns (PRD 145, part C):

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/campaigns.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/newsletter-campaigns.test.ts
WEB_PORT=<port> pnpm --filter @repo/web exec playwright test tests/e2e/campaigns.spec.ts
```

The unit test covers a new campaign's input, what stops a send and the left-out reasons. The
integration test, with the fake transport and a DNS table, refuses members and no one, creates
one from a template's words (and refuses a segment that's gone), keeps it out of the posts
list, counts its reach with a reason for each person left out, refuses a send without a
segment, keeps it email only, names it on its segment and refuses deleting the segment, keeps
the segment while it's scheduled, sends it to exactly the confirmed subscribers in the segment
with one-click unsubscribe, and shows the unsubscribe in the list and results. The Playwright
spec drives the list, New campaign from a template, the editor's reach, a change of segment
and the send, and the demo login reading only.

In the app: set the domain to one you control, check the records, send a test to yourself,
then open `/newsletter` signed out and signed in as a member.
