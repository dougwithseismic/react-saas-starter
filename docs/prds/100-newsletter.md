# PRD 100: Newsletter

## Goal

The user, 2026-12-01: posts "written in the rich text editor, published to an archive on the
site and emailed to the audience. Paid posts use paywall locks, and a paid subscription is a plan.
Welcome emails, referrals, and opens and clicks traced through to revenue. Built for
deliverability from day one."

Email is the second rung of the creator ladder, and the one creators rent from Substack (10% of
paid subscriptions), beehiiv or Kit. Here the newsletter lives on the creator's own domain and
Stripe account. Each issue is also a page on their site that search engines and answer engines
read. Every click is followed through to sign-ups and real Stripe revenue, the same way the rest
of the site is measured.

## Market gaps this aims at

(From `docs/MARKET.md`, creator platforms and email deliverability, 2026-12-01.)

- **The platform's cut.** Substack takes 10% of paid subscriptions (about 13% with Stripe), which
  is $1,000 a month at $10k in sales. Here there's no platform cut, only Stripe's fees and the
  sender's cost.
- **Reputation that leaves with you.** Substack sends from substack.com even on a custom domain, so
  a writer's sender reputation stays behind when they leave. Still, 93% of Substack's Gmail mail
  lands in Primary (August 2026). That's the bar, and we must reach it from the creator's own
  domain.
- **Attribution.** It's last-click on Substack, an add-on on Kajabi and per link on Circle. No one
  credits the post that started a subscription. We trace each post through to Stripe revenue,
  first and last touch.
- **Email beside community is missing or extra.** Circle sells email as an add-on, Skool and
  Mighty Networks have none, and Podia caps lists. Here the newsletter is part of the same
  product.
- **Lock-in.** Substack followers and iOS billing can't be exported. Here the list and the Stripe
  subscriptions are the creator's own, and they export in one click.

## Locked decisions

### Posts and the archive

- A **post** has:
  - a title, slug, subtitle, cover, author(s) (the `/authors` profiles) and topics;
  - a body written in PRD 97's rich text editor (stored as Markdown), with images from the media
    library, buttons and embeds;
  - an optional **paywall break**: "Paid subscribers only below this line".
- Its statuses are draft, scheduled, published (web and email, web only, or email only) and
  archived.
- `/newsletter` is the archive.
  - It's server-rendered, newest first, with topic filters, search and the signup.
  - Each post is at `/newsletter/<slug>`, with `Article` structured data, a share image, an RSS
    feed at `/newsletter/rss.xml`, and entries in the sitemap and llms files.
- The post and archive pages are system pages designed in the editor, like store/product. They
  look like the site.
- Glossary terms (PRD 96) link in posts. Comments arrive with PRD 101.

### Who gets it

- The audience is the existing **Audience** (PRD 27): confirmed double opt-in subscribers. Members
  are added only with their consent at sign-up.
- Segments:
  - all subscribers;
  - free;
  - paid (members whose plan passes the post's lock);
  - topics a subscriber chose;
  - audience properties (from PRD 95B's answers).
  A send shows its exact recipient count before it goes.
- Paid posts use PRD 94's locks.
  - The paywall break seals everything below it on the web (server-side, no leaks).
  - Free subscribers' emails stop at the break with the post's paywall call to action.
  - Paid members get the whole post.
- A paid subscription is a plan in `packages/contracts/src/billing.ts`. The docs show adding a
  "Supporter" plan. There's no separate subscription system.
- Every email has:
  - a one-click unsubscribe (RFC 8058 `List-Unsubscribe` and `List-Unsubscribe-Post`, plus the
    footer link), honoured at once, well inside Gmail and Yahoo's 48 hours;
  - a "Manage what you get" link to topic and frequency choices, which needs no sign-in.

### Sending, built for deliverability from day one

- **The provider.**
  - Broadcasts go through a provider adapter with a broadcast stream kept apart from
    transactional mail. Loops stays on transactional unless it's chosen for both.
  - The default provider is **Resend**, with **Amazon SES** as the cheaper alternative behind
    the same adapter. The list, suppressions and send log live in Postgres, and the provider
    only delivers. The provider's webhooks feed bounces, complaints and deliveries back.
  - Resend is chosen because it lets us set `List-Unsubscribe` and `List-Unsubscribe-Post` to
    our own endpoint, which Loops' transactional API can't. It costs about $20 a month at 10k
    subscribers sent weekly.
  - Before building, confirm that Resend's terms allow newsletters through its normal sending
    API. If they don't, SES is the default.
  - Mail sends from its own `news.` subdomain, so the newsletter's reputation is kept apart from
    sign-in and receipt mail.
  - The audience's existing marketing emails move to this sender too, so every marketing email
    carries one-click unsubscribe. Today none does, although the unsubscribe endpoint already
    exists.
  - The user sets the provider's keys.
- **Domain setup.**
  - Admin → Newsletter → Sending checks, by live DNS lookup, the sending subdomain's SPF, DKIM,
    DMARC (with alignment), return path and the click-tracking domain.
  - Each record shows its exact value to add and a pass or fail.
  - Sending to more than a test list is blocked until SPF, DKIM and DMARC pass.
- **Sending itself.**
  - A queue sends in batches with a rate limit, and follows a warm-up schedule for a new domain
    or IP (daily caps that grow).
  - Each email has a plain-text part, and the HTML is lean and accessible, with images given alt
    text.
  - A test send goes to yourself.
  - A pre-send check covers: missing alt text, broken links, the size against Gmail's ~102 KB
    clipping limit, an image-to-text ratio warning, and spam-trigger phrasing.
- **Suppression.**
  - Hard bounces, complaints and unsubscribes are suppressed for good.
  - Soft bounces are retried, then suppressed after repeats.
  - The complaint rate is tracked against the 0.1% target and 0.3% ceiling. Admin → Newsletter
    warns before it gets close and pauses sending at the ceiling.
- **Honest numbers.**
  - Opens are reported as "opens (includes Apple Mail privacy opens)", with machine opens
    flagged, so no one makes decisions on inflated opens.
  - Clicks are the number that counts.
  - Clicks go through a branded redirect on the site's own domain (`/l/<token>`), which tags the
    visit to the post.

### Measured to revenue

- A click opens the site as a tagged visit (`utm_source=newsletter`, the post, the link).
- The visit flows into Analytics' attribution:
  - post → click → visit → sign-up → plan or order → Stripe revenue;
  - first and last touch, like the rest of the site.
- Each post shows: sent, delivered, honest opens, clicks per link, unsubscribes, complaints, new
  free and paid subscribers it brought, and revenue traced to it.
- `/newsletter` signups and the paywall break's upgrades are tracked as their own sources.

### Welcome emails and referrals (part B)

- **Welcome sequence.**
  - One to three emails, written in the rich text editor, sent after confirmation on a delay
    (e.g. now, day 2, day 5).
  - Paid upgrades get their own welcome.
  - They use the same sending and suppression rules, and are measured like posts.
- **Referrals.**
  - Each subscriber gets a referral link and a page showing their count.
  - Milestones (e.g. 1, 3 and 10 confirmed referrals) unlock rewards the creator chooses:
    - a download (such as chapter one of Fit for Business);
    - a course;
    - a month of a plan as a Stripe coupon;
    - a thank-you.
  - Only confirmed double opt-ins count. Self-referrals and disposable domains are refused.
  - Rewards are granted once and audited.
  - Referrals are separate from affiliates (PRD 21), who earn cash commissions on payments.
- **Subject line tests:** two subjects go to a sample (e.g. 20%), and the winner by clicks (not
  opens) goes to the rest after a set time.

### Agents and admin

- **Admin → Newsletter:**
  - Posts: a list with status, sends and results.
  - The editor: the rich text body on the left, and settings and a live email/web preview
    toggle on the right.
  - Schedule.
  - Audience counts.
  - Sending: domain checks, warm-up and health.
  - Welcome and referrals.
- **MCP tools:**
  - `draft_post`;
  - `update_post`;
  - `schedule_post`, which needs an admin's confirmation in the editor before anything sends;
  - `post_results`;
  - `newsletter_health`.
  Agents never send an email on their own.
- Every send, schedule, cancel and suppression change is audited.

## Acceptance criteria

- WHEN an admin publishes a post to web and email THEN `/newsletter/<slug>` SHALL render on the
  server with `Article` data and appear in the RSS feed, AND every confirmed subscriber in the
  segment SHALL get the email once, even if the send is retried.
- WHEN the sending domain's DKIM or DMARC fails THEN a send to more than the test list SHALL be
  refused, with the record to fix.
- WHEN a recipient uses one-click unsubscribe from their mail client THEN they SHALL be suppressed
  before the next send, with no sign-in.
- WHEN a post has a paywall break THEN free subscribers' email and web copy SHALL stop at the
  break with the upgrade call to action, AND the sealed part SHALL be absent from the HTML for
  them. Paid members SHALL get it all.
- WHEN a hard bounce or complaint webhook arrives THEN the address SHALL be suppressed. WHEN
  complaints reach 0.3% of a send THEN sending SHALL pause with a warning.
- WHEN a reader clicks a link in a post and later subscribes to a plan THEN the post's results
  SHALL show the click, the sign-up and the Stripe revenue traced to it.
- WHEN opens are shown THEN they SHALL be labelled as including privacy opens. Tests and
  decisions SHALL use clicks.
- WHEN an email is rendered THEN it SHALL have a plain-text part, alt text on images, and be under
  Gmail's clipping size. The pre-send check SHALL warn otherwise.

## Parts

- **Part A: write, publish and send.**
  - Posts, the archive, RSS and SEO.
  - The provider adapter and broadcast queue.
  - Domain checks and the send block.
  - One-click unsubscribe, manage preferences, and suppression from webhooks.
  - Warm-up caps.
  - The pre-send check and test send.
  - Segments.
  - Paid posts with the paywall break.
  - Branded click tracking, and results with honest opens and clicks.
  - Agent tools, docs and changelog.
- **Part B: grow it.**
  - Welcome sequences.
  - Referrals with milestones.
  - Subject line tests.
  - Revenue traced per post in Analytics.
  - A newsletter overlay starter (PRD 95).
- **Part C: switch to it.**
  - Import posts and subscribers from Substack, beehiiv, Ghost and Kit exports. Substack's export
    carries Stripe ids, so paid subscriptions reattach in the same Stripe account, as Ghost does.
  - Paid subscribers move via Stripe (the creator's own account), keeping their price.
  - Translated posts (PRD 54).
  - Recommendations: other newsletters a creator vouches for.
- **Part D: imports finished** (parked 2026-12-04: the user doesn't want more import upkeep now).
  Old addresses redirect (Substack's `/p/<slug>`, Ghost's and beehiiv's post paths) to the
  imported posts; images are copied into the media library instead of hot-linked; authors and
  tags are mapped; Markdown keeps list numbers; Ghost's pages and Substack's threads come across
  (Substack's podcast episodes wait for PRD 122).

## Implementation Notes

(Filled in as each part ships.)

### Part A (2026-12-01)

- **Resend's terms.** Checked before building: its Acceptable Use Policy allows newsletters
  through the normal sending API to recipients who opted in, with a postal address, why the
  reader gets it and a frictionless opt-out. It wants complaints under 0.08% and bounces under
  4%. Resend stayed the default; SES sits behind the same adapter (`transport.ts`), SESv2
  signed with SigV4 by `aws4fetch`. With no provider set, emails go to the server log outside
  production and nothing sends in production.
- **Where it lives.** `apps/server/src/modules/newsletter/` (posts, sending, recipients, DNS,
  webhooks, RSS, sources, routes), contracts in `newsletter.ts`, `newsletter-email.ts` and
  `newsletter-site.ts`, tables in `packages/db/src/schema/newsletter.ts` plus
  `subscribers.topic_ids`. Handbook: `docs/handbook/41-newsletter.md`.
- **Post body and paid part** are two Markdown fields, `body` and `paidBody`, rather than a
  marker inside one field: the paid part can never be sent by a parser that misses a marker,
  and the break is wherever one ends. A paid part without a lock is dropped, never shown.
- **Sealing** reuses PRD 94: the page API's newsletter hook asks `paywalls.lockCheck`, marks the
  response `paywalled`, and the renderer's `personal`/`Vary: Cookie` path keeps a member's HTML
  from anyone else. Search, the feed, the sitemap and llms files read the free part only.
- **Exactly once.** Publishing writes the send and every delivery in one transaction, with the
  post frozen into the send. The tick claims deliveries with `FOR UPDATE SKIP LOCKED`, so a second
  server never takes the same ones. A Resend batch carries an idempotency key (its batch id), so
  a retried call sends nothing new; SES has none, so a batch interrupted mid-call isn't resent.
- **The block** needs a provider, a domain, a postal address, SPF, DKIM and DMARC passing at the
  last check, and no complaint pause. DMARC is found on the subdomain or the organisational
  domain (public-suffix aware for `co.uk` and the like). The return path and click tracking are
  checked but don't block.
- **One-click unsubscribe** uses the audience's existing endpoint, now in `List-Unsubscribe` and
  `List-Unsubscribe-Post`; the audience tells the newsletter (`onUnsubscribed`) so a send in
  progress skips the address. Preferences are `/email/preferences?token=`, the same token.
- **Segments**: all, free, paid (by the post's lock) and topics. Audience properties wait for
  PRD 95B's answers.
- **Honest numbers.** Clicks and opens within 10 seconds of sending, from scanner user agents,
  or (opens) from Apple's 17.0.0.0/8 proxy are machine. Results show machine opens apart and
  leave machine clicks out.
- **Agents.** `schedule_post` stores a schedule request; nothing is scheduled until an admin
  confirms it in the editor. Agents edit drafts only.
- **Found in review.** A soft bounce's retry was never claimed once the send was marked sent;
  the claim now takes due retries of sent sends too. A stale Resend batch sent again keeps the
  same recipients under its idempotency key, so Resend doesn't refuse it as a changed payload.
  A partial save reset unsent fields to their defaults (`.partial()` keeps defaults); the
  update schema takes them off. The editor's preview used the site settings' name while
  emails go out under `APP_NAME`; the sending overview now says which name is used.
- **Shown on the site (PRD 104).** The catalogue's Newsletter entry (group grow, icon
  `newsletter`), its page `/features/newsletter`, the public guide
  `docs/public/56-the-newsletter.md` and the `newsletter` clip's recipe. The site template is
  at point 31: `features/newsletter`, `newsletter/archive` and `newsletter/post`.
- **A signup any page can hold** (for PRD 106's marketing pages): the `NewsletterSignup` block,
  server-rendered like the others, sends to the audience's subscribe endpoint tagged
  `newsletter` with the newsletter's consent line. On the read-only demo login the server refuses
  the write (`readOnlyAccounts`), as it does for `EmailSignup` and `Form`, and the form shows why.
- **Migration** `0073_newsletter` on this branch (after 77B's `0072_site-styles`).
- **Deferred.** Moving the audience's existing marketing emails (confirmation stays
  transactional) onto the newsletter's sender; revenue per post (part B, with Analytics'
  attribution; clicks are already tagged with `utm_source=newsletter` and the post's slug);
  segments on audience properties (95B); a paid member who is staff isn't counted in the paid
  segment unless their own plan passes.
- **Needs you.** `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET` (or the `AWS_SES_*` set with
  `NEWSLETTER_PROVIDER=ses`), the sending domain's DNS records as Admin → Newsletter → Sending
  lists them, the Resend webhook at `/api/newsletter/webhooks/resend`, the postal address,
  and recording the `newsletter` clip after deploy.

### Part A in production (2026-12-02)

- Merged as fd61b55 (#122) and live on server and web at 23:27Z (2026-12-01 UTC). Migration
  0073_newsletter ran.
- Site patch applied:
  - added `/features/newsletter` and the `newsletter/post` and `newsletter/archive` templates;
  - replaced `/`, `/features`, `/pricing` and `/customers/this-site`;
  - left `/store/product` alone, since it has unpublished changes.
- Checked signed out:
  - `/newsletter` renders "The newsletter" archive with Subscribe;
  - `/features/newsletter` renders;
  - `/newsletter/rss.xml` answers 200 as `application/rss+xml`.
- Checked with the read-only account, Admin → Newsletter shows:
  - 0 posts;
  - "Emails can only go to your test list";
  - the provider keys to set;
  - 0 confirmed subscribers.
- Review before the merge:
  - recipients are confirmed subscribers less suppressions;
  - admin routes use `requireAdmin`;
  - the Resend webhook is svix-verified with a timing-safe compare, and answers 404 until
    `RESEND_WEBHOOK_SECRET` is set;
  - tracked links redirect only to URLs stored at send time;
  - with no provider, production sends nothing.
- Needs you: `RESEND_API_KEY` (or the SES keys with `NEWSLETTER_PROVIDER=ses`) and
  `RESEND_WEBHOOK_SECRET`, plus the `news.` DNS records Admin → Newsletter → Sending shows.

### Part B (2026-12-03)

- **Where it lives.** `apps/server/src/modules/newsletter/` gains `welcome.ts`, `referrals.ts`,
  `subject-test.ts` and `revenue.ts`. Contracts are in `newsletter-grow.ts`, with subject tests
  and post revenue in `newsletter.ts`. The new tables are `newsletter_welcome_emails`,
  `_referral_codes`, `_referrals`, `_referral_rewards`, `_referral_grants` and `_visits`, plus
  columns on posts, sends, deliveries and settings. In the web app: Admin → Newsletter → Grow
  (`admin/grow.tsx`), `/email/referrals` (`referrals.tsx`) and Admin → Analytics → Newsletter
  (`admin/newsletter-report.tsx`). Handbook: `41-newsletter.md`, plus `13-analytics.md`,
  `23-site-editor.md`, `36-forms.md` and `32-agent-tools.md`.
- **Welcome emails ride the broadcast queue.** Each email that's on has one open send of kind
  `welcome` (`newsletter_sends.post_id` became nullable). Each confirmation adds a delivery due
  at the confirmation plus the delay. The block, warm-up caps, the complaint pause,
  suppressions, unsubscribes, tracked links and `List-Unsubscribe` all apply without new code.
  Nothing is queued while sending is blocked, so a site with no provider builds no backlog. A
  delivery that couldn't go within two days of its time is skipped, not sent late.
- **The paid welcome** listens to billing's `planChanged` hook (free to paid), after the
  webhook commits. It enrols the organisation's members who are confirmed subscribers. Billing
  is made before the newsletter, so `paidWelcomeHooks` forwards to it once the newsletter
  exists.
- **Referrals.**
  - The link is `/newsletter?friend=<code>`. The browser keeps the code for the visit, and the
    newsletter signup, the `NewsletterSignup` block and any form with the newsletter as a
    destination send it. Forms carry it in the submission's context.
  - The code is counted in the audience's `onSubscribed`, so every signup goes through the
    existing subscribe path and its double opt-in.
  - Refused: the same mailbox (case, `+tags`, Gmail's dots) and a built-in list of
    throwaway domains, subdomains included.
  - A grant is unique per subscriber and reward, and audited with the subscriber's id, not
    their address.
  - Nothing touches affiliates.
- **Rewards.**
  - A download links to the existing download.
  - A course is claimed from the page by someone with a verified account on the same address.
    It enrols through the courses module.
  - A coupon is a promotion code the creator made in Stripe. The server never calls Stripe.
  - A thank-you is a message.
- **Subject tests.**
  - The split is a SHA-256 hash of the send and the address: deterministic, and independent
    of the list's order.
  - The winner is decided on the tick after the wait, by human clickers. Machine clicks are
    left out, and a tie keeps the first subject.
  - The held deliveries are re-queued with the winner, and the decision is audited.
  - A list too small to give each subject a reader isn't tested.
- **Revenue per post.**
  - The newsletter listens on the event store's `onRecorded`, as experiments do, and keeps
    each stored `page_viewed` tagged `utm_source=newsletter` as a visit.
  - Conversions are read from `first_touches`, `paid_invoices` (billing's invoice listener)
    and paid store orders.
  - Last touch is the nearest newsletter visit within 30 days. First touch is the visitor's
    first visit.
  - It's built on the existing attribution, and the tests use Stripe's signed event fixtures.
- **The overlay starter is "Sent by a friend".** A generic newsletter signup would repeat what
  the post page and the `NewsletterSignup` block already do. This one shows only on a referral
  link, through a `query` audience rule on `friend`, and its signup credits the friend. It's in
  the library and never published by itself.
- **The demo login (PRD 114, rebased onto #165).**
  - Grow, the Analytics view and results are counts, sums and the creator's own words, so
    there's no list of referrers, welcome recipients or test samples to mask.
  - A coupon's promotion code is masked with `privacyOf`, because it works for whoever reads
    it.
  - The referral page shows a subscriber their own address, behind their email token.
  - No subscriber export was added.
- **Found in review.**
  - The subject test's number fields clamped on every keystroke, so typing 30 with a minimum
    of 10 gave 50. They now take what's typed and clamp on blur (`WholeNumberInput`).
  - Overlay and form signups dropped the referral code. It now travels in the form
    submission.
  - A second server could hold a stale copy of a subject test before it was decided, and
    send the held readers the losing subject. A released reader with no group now re-reads
    the winner.
  - A welcome email's first complaint was 100% of one reader and paused all sending. A
    welcome send now needs 200 sent before its complaints can pause anything.
  - Under warm-up caps a big broadcast could hold welcome emails back past their two days, so
    they were skipped. Welcome deliveries are now claimed first.
  - A referrer who had unsubscribed kept counting referrals and earning rewards. Their link no
    longer counts, and rewards go only to a subscriber who is still confirmed.
  - Rewards were granted while referrals were off. Referrals made then still count, but the
    rewards wait until referrals are on again.
  - Claiming a course reward on a course the subscriber had already bought relabelled the
    enrolment as an admin's, and the claim wasn't audited. An existing enrolment is now kept,
    and every claim is audited as `newsletter.reward_claimed`.
  - Every plain-text email had a stray blank line where the referral link goes when
    referrals were off.
- **Migration** `0099_newsletter-grow`, generated with drizzle-kit after main's
  `0098_member-profiles` (PRD 101, part A2). No site template changed, so no template point.
- **Honest but off in production.** With no provider key:
  - Grow says "Welcome emails aren't sending" with the reason, and nothing is queued.
  - Subject tests can be set, but no email goes.
  - Referrals still count signups from the site.
- **Known gaps.**
  - Visits are recorded only where Analytics is allowed by cookie consent.
  - Invoice revenue is before refunds. (Closed by PRD 127, part A: refunds and lost
    chargebacks now come off.)
  - A plan granted by a store bundle doesn't start the paid welcome.
  - There's no top-referrers list. Admin shows totals, and a list would need PRD 114's
    masking.
  - `newsletter_visits` has no retention pruning yet. (Closed: the daily prune deletes visits
    older than Analytics' 400 days.)
  - A welcome test goes only to the admin and the test list.
  - The referral code also reaches the creator's own form webhooks, in the context.
  - A paywall's email box and a tool's consent signup don't carry the referral code yet, so
    those signups aren't credited to a friend. (Closed: both send it, and the tool's consent
    signup tells the audience's signup listeners as a signup does.)
  - The revenue view reads billing's `paid_invoices` by organisation without an index on it.
    That's fine at a creator's scale, but it's billing's table to index.
- **Needs you.**
  - The provider keys from part A.
  - A promotion code made in Stripe for a coupon milestone.
  - Turning referrals on in Admin → Newsletter → Grow.

### Part C1: imports (2026-12-04)

Part C is split. C1 imports posts and subscribers. C2 links paid subscribers to their Stripe
subscriptions and adds translated posts and recommendations.

- **Where it lives.** Contracts: `packages/contracts/src/newsletter-import.ts`. Server:
  `apps/server/src/modules/newsletter/imports.ts` and `import-routes.ts`, plus
  `importSubscribers` and `existingAddresses` on the audience service. Web: Admin →
  Newsletter → Import (`admin/import.tsx`). Database: the `newsletter_imports` table and
  `newsletter_posts.origin`. Handbook: `41-newsletter.md`.
- **Modelled on the course import (PRD 99).**
  - The browser reads the files and POSTs them as text. Zips are unpacked in the browser with
    `fflate`, and only the files the import reads are kept: Substack's per-post delivery and
    open logs never leave the browser.
  - `/check` is the dry run and writes nothing. The POST applies the import, and a re-run adds
    only what's missing.
  - The audit holds counts only.
  - There's no background queue. An export of up to 3,000 posts or 250,000 subscribers is
    applied in one request with chunked inserts.
- **What each platform's export gives.** This was checked against Ghost's own migrators
  (TryGhost/migrate) and real Substack exports committed to GitHub.
  - **Substack:** `posts.csv` plus `posts/<id>.<slug>.html`. The audience is `everyone`,
    `only_paid` or `only_free`, and the paywall is the `paywall-jump` div. The subscriber list
    is `email_list.<name>.csv`: `active_subscription` marks a payer and `email_disabled` an
    unsubscribe. The older paid list's `type` column is read too.
  - **beehiiv:** a posts CSV whose `content_html` is the whole email, cut here to its
    `content-blocks` row. `status=confirmed` means published, the audience is
    free/premium/both, and thumbnails are relative to beehiiv's image host. Subscribers are
    active, inactive or pending, on the free or premium tier.
  - **Ghost:** a JSON export (html, `visibility` of public, members, paid or tiers,
    `<!--members-only-->`). Images point at `__GHOST_URL__`, so the screen asks for the old
    site's address. Without it, the site's images are left out and the problems list says so.
    `sent` (email-only) posts come over as drafts. Members' paid status is a comp plan, a
    paid tier or a Stripe customer.
  - **Kit:** no export carries post bodies, so posts come from the RSS feed. Subscribers are
    active, cancelled, bounced, complained or inactive (never confirmed, so not imported).
- **Consent.** The handbook's rule was "never add imports without their double opt-in". C1
  makes one exception: active subscribers on the old platform join confirmed, but only after
  the admin ticks "These people subscribed to my newsletter on <platform>". Without the tick
  the server answers 400. `consent_at` is the date they subscribed there, and the consent text
  names the platform. Re-confirming a whole list would lose most of it, and every switching
  tool works the same way.
- **No emails.**
  - Imported posts are published web only (`delivery: "web"`) with their own dates, or saved
    as drafts, so `publishNow` never sends them.
  - Imported subscribers go in without the audience's `onSubscribed` and `onConfirmed`, so no
    confirmation, welcome email or referral credit follows. The integration test listens and
    hears nothing.
  - Unsubscribes come over as unsubscribed. Bounces and complaints are added unsubscribed and
    put in `newsletter_suppressions`.
  - Addresses already here are left as they are, whatever the export says.
- **Paid subscribers (until C2).** People paying on the old platform join the list with the free
  posts. Their subscriptions keep billing in the creator's Stripe, untouched, and the dry run
  says so. C2 will link them by reading Stripe (customer and subscription ids) and leave the
  webhook as the only writer of subscription rows.
- **Fixed while testing.** beehiiv writes times without a zone. They were being read in the
  server's local time; the import now reads them as UTC. The course import's shared
  `readDate` is unchanged. An untitled Substack draft was also listed twice ("no title" and
  "no HTML file"); it's now listed once.
- **Migration** `0118_newsletter-imports` (renumbered at merge). No template
  point.
- **Known gaps.**
  - Images stay where the old platform hosts them, and aren't copied to storage.
  - Authors and tags aren't mapped to `/authors` profiles or topics.
  - `htmlToMarkdown` (shared with the course import) loses ordered-list numbers and the line
    breaks inside code blocks.
  - Old URLs (`/p/<slug>`) don't redirect.
  - Substack's podcast episodes, threads and pages are skipped, and Ghost's pages too.
  - Kit's post import depends on the creator having a public feed.
  - Import sends and parses the files again after the dry run, on the request thread, as the
    course import does. A large export (up to 24 MB) holds the server for a second or two each
    time. Caching the dry run's plan, or parsing in a worker, would fix both imports at once.
  - The browser unzips the export on the main thread (`unzipSync`), so a very large zip
    freezes the page for a moment.
  - The import report on the admin screen is a near copy of the course import's; a shared
    report component would serve both, and the glossary import.
- **Needs you.** Nothing new: no new Railway settings or keys.

### Part C1 in production (2026-12-04)

Live in #211 (f8d18b95); server and web deployed with #210 and #209.
- Migration 0118_newsletter-imports is applied (119 in all), and `newsletter_imports` exists.
- `/api/admin/newsletter/imports` answers 401 signed out.
- No template point.
- The squash commit's description is wrong on two points: people paying on the old platform keep
  paying in Stripe untouched (nothing is reattached yet), and there are no redirects from old
  paths. The changelog entry is right.

### Part C2 (2026-12-04)

- **Where it lives.** `apps/server/src/modules/newsletter/` gains `translations.ts`,
  `recommendations.ts` and `reach-routes.ts`, and agent tools gain
  `post-translation-tools.ts`. Contracts are `newsletter-translations.ts` and
  `newsletter-recommendations.ts`, and the tables are `newsletter_post_translations` and
  `newsletter_recommendations` (`schema/newsletter-reach.ts`). In the web app: the editor's
  Translations panel (`admin/translations.tsx`), Grow's Recommendations card
  (`admin/recommendations.tsx`), and the `NewsletterRecommendations` block with the list after a
  signup (`blocks/recommendations.tsx`, `blocks/recommended.tsx`). Handbook: `41-newsletter.md`
  and `32-agent-tools.md`.
- **Translated posts follow PRD 54, as courses did (PRD 99 C2).**
  - One row per post and language: the draft by field key, the published copy, each field's
    original when it was translated (so a field whose original changed is marked outdated) and
    whether an agent wrote it. Only the site's other languages are accepted.
  - The fields are the title, subtitle, body, the part below the paywall break and the search
    title and description. A blank field falls back to the original.
  - Saves carry `baseUpdatedAt` like posts. Publishing needs a title, and an agent's draft is
    published only from the editor, with the copy it was opened at.
  - `/<language>/newsletter/<slug>` wraps the default page hook, so the lock is checked once
    and the translation is applied to what that reader already gets: a sealed post stays
    sealed in every language. The page carries its language and alternates, so the server
    render writes `hreflang` and the canonical. A translation is live only while its post is.
  - `/<language>/newsletter` is the archive with each card in that language where it has a
    published translation, and the original's address where it doesn't. Topic and search
    fetches go to `GET /api/newsletter/archive/<language>`.
  - The sitemap and site search list each published translation with the original's
    alternates (`app.ts`'s `siteSources` now gets the translations).
  - **Emails stay in the default language.** Subscribers have no language yet, so a translated
    email would have no one to go to.
- **Agents** read with `get_post_text` and save with `save_post_translation`. A translation
  must keep every link and image address exactly (PRD 60's `linkChanges`, as answers and the
  glossary use). The post's own links are relative site paths, so the answer tools' link guard
  (published pages or `sources`) refused them.
- **Recommendations.**
  - Up to twelve, in an order set with arrows. The address must be https. The public list
    gives name, description, logo, host and this site's `/go` link, never the address itself.
  - `/go` counts a click unless the request has no user agent, is a crawler, link preview or
    script (`isBot`, the site's rule for counting visits) or a browser prefetch, then
    redirects. No reader, cookie or address is stored.
  - The block is in the archive template, so a site gets it with the template point. Visitors
    see nothing until there's one; the editor shows three made-up samples on example domains,
    marked Sample.
  - After any newsletter signup succeeds, the first three show under "Check your inbox". The
    list is fetched only then.
- **Migration** `0119_newsletter-reach`, generated with drizzle-kit after main's `0118`.
  **Template point 61**: the archive page gains the recommendations section. Both are numbered
  at merge: if main moves first, they're regenerated.
- **Found in review.**
  - The archive in each language had no `hreflang` alternates; it now lists every site
    language.
  - Two first saves of a language at once (an agent and a person) hit the primary key and
    answered 500; the second is now refused like any other change since.
- **Known gaps.**
  - Part C1's notes leave linking imported paid subscribers to their Stripe subscriptions to
    C2. This part was claimed and built as translated posts and recommendations only, so that
    linking isn't here yet.
  - Search on a translated archive matches the default language's words.
  - There's no setting to turn the list after a signup off, short of having no
    recommendations.
  - Clicks are counted per request, not per reader.
  - The newsletters recommended see no referrer: the site's `secureHeaders` sends
    `no-referrer`, and a per-route `Referrer-Policy` is overwritten.
  - `newsletter-tools.ts` links agents to `/admin/newsletter/<id>/edit`, but the editor is at
    `/admin/newsletter/<id>` (from part A).
- **Needs you.**
  - Another site language in Site settings → Languages, to translate posts.
  - The newsletters to recommend, and their logos.

### Part C2 in production (2026-12-04)

- Merged as #214 (2d6aebe5) after a rebase: the migration became `0121_newsletter-reach` (same
  SQL) and the template is point 61. The gate passed 1542 browser tests, and five mobile
  workshop and UI kit tests that failed under load passed 15 of 15 on a re-run.
- Production has 122 migrations, with `newsletter_post_translations` and
  `newsletter_recommendations`. The site patch replaced `/`, `/customers/this-site` and
  `/newsletter/archive` (114 pages up to date; `/store/product` left alone for its unpublished
  changes).
- `/newsletter` renders, and with no recommendations yet the new section shows nothing, as
  designed. `GET /api/newsletter/recommendations` answers `{"recommendations":[]}` and the admin
  route answers 401 signed out. `/fr/newsletter` is a 404 because production has only its main
  language.
- Linking imported paid subscribers to their Stripe subscriptions, the rest of part C as
  written, is part C3 (creator lane).

### Part C3: paid subscribers move (2026-12-04)

- **Where it lives.** `apps/server/src/modules/billing/claims.ts` (new) holds the moves, with
  two optional `BillingGateway` methods in `stripe.ts` (`liveSubscriptions`,
  `claimSubscription`), the `subscription_claims` table (`schema/billing.ts`) and
  the counts' shape in `packages/contracts/src/billing.ts`. The
  import (`newsletter/imports.ts`) matches and records; the list parser reads each platform's
  Stripe customer column. Better Auth's `afterEmailVerification` and user hook and
  `afterCreateOrganization` try a person when they're verified or make a workspace, and
  `index.ts` sweeps every 15 minutes. Handbook:
  `41-newsletter.md` and `20-billing.md`.
- **Design.**
  - The subscription already bills in the creator's Stripe, so nothing moves money. The
    server asks Stripe to put the person's workspace in the subscription's metadata, and the
    `customer.subscription.updated` that follows goes through the webhook, which links the
    customer and writes the subscription as for a checkout. The webhook stays the only writer,
    and the plan comes from the price as for every subscription.
  - The check reads Stripe for every paying customer named, before anything is written, and
    says per row whether it moves or why not: another address on the customer, nothing live,
    not paying, two live subscriptions, a price on no plan, no customer in the row (comped and
    gifted). With billing off it says once that paying subscribers come with the free copy.
  - A claim goes to an account that verified the address and manages a workspace with nothing
    open to pay for and no other Stripe customer. Taking it is one conditional update, and
    Stripe's call has an idempotency key per subscription and workspace, so two tries ask
    once. A refusal is asked again after 15 minutes, doubling, eight times.
  - Checkout (and a bundle's subscription) answers 409 `MOVING` for 15 minutes after asking,
    until the webhook writes it, so nobody pays twice in the gap.
  - `PlanChanged.moved` is set on the subscription's first event here, so the paid welcome
    email isn't sent to someone who paid on the old platform.
- **Also fixed.** `newsletter-tools.ts` linked agents to `/admin/newsletter/<id>/edit`; it's
  now `/admin/newsletter/<id>`, the editor's address. The comparison pages
  (`packages/contracts/src/site-template/versus/`): Substack's and Ghost's said an importer was
  planned, that free readers had to confirm by double opt-in and that paid subscriptions needed
  a script; Ghost's "Import from Substack, paid subscribers included" row was "no". They say
  what C1 and C3 do now. WordPress's posts step names the feed import.
- **Migration** `0122_newsletter-paid-moves`, generated with drizzle-kit after main's `0121`,
  numbered at merge. No template point.
- **Known gaps.**
  - Someone who signs up with a different address from the one on the old platform isn't
    matched. Their subscription waits until an account verifies that address.
  - Someone who checks out here before their subscription links pays twice; the check can't
    know they will.
  - A claim Stripe accepted whose webhook never arrives stays "moving now". Stripe retries
    webhooks for three days.
  - Substack's export zip lists subscribers in `email_list.<name>.csv`, which may not carry
    the Stripe customer. The subscriber CSV from the dashboard does
    (`stripe_connected_customer_id`).
  - A price in another currency than the plan's is moved and billed in that currency.
  - Several workspaces: the claim goes to the first the person manages with nothing open
    (and no prepaid term that gives the plan).
  - Past 50 paying customers the check lists the account's live subscriptions in one pass, so
    a large account's check takes longer.
- **Needs you.**
  - Which plan the old platform's prices are: add each price id to that plan's
    `STRIPE_PRICE_<PLAN>` after a comma, then check the import again.
  - The webhook endpoint sends `customer.subscription.updated` (it already must).

### Part C3 in production (2026-12-04)

- Merged as #217 (404d4264) after a rebase: the migration became `0123_newsletter-paid-moves`
  (same SQL) and the template is point 63. The gate passed 1548 browser tests; of six that failed
  under load, five passed 3 of 3 alone, and the offline install test failed 1 of 3 on main's own
  code (a navigation to `/home` interrupts it), sent to the design lane to fix.
- Production has 124 migrations, with `subscription_claims`. The site patch replaced
  `/compare/starter-vs-substack`, `/compare/starter-vs-ghost` and `/compare/starter-vs-wordpress`
  (114 pages up to date after it); none of them says the importer is planned any more.
- Production has no Stripe settings, so billing is off: the import's check says once that paying
  subscribers come over with the free copy, and nothing is asked of Stripe. With keys set, the
  webhook must send `customer.subscription.updated` (handbook 20).

