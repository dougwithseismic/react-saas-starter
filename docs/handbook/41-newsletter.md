---
title: Newsletter
summary: Admin → Newsletter writes posts in the formatted text editor, publishes them to /newsletter on the site and emails them to confirmed subscribers through Resend or Amazon SES, from the site's own domain; sending waits for SPF, DKIM and DMARC, every email has one-click unsubscribe, bounces and complaints suppress, a paywall break seals paid posts, and clicks go through /l/ on the site.
area: Product
order: 41
---

## What it does

The newsletter is the site's own Substack, on the business's domain and Stripe account. Part
A of PRD 100 is writing, publishing and sending. Welcome emails, referrals, subject line tests
and revenue per post come in part B; importing from Substack, beehiiv, Ghost and Kit in part C.

Admins can, in Admin → Newsletter (`/admin/newsletter`):

- write a **post**: a title, address, subtitle, cover, authors (the `/authors` profiles),
  topics (the answers library's), and a body in the formatted text editor (PRD 97), stored as
  Markdown;
- add a **paywall break**: everything below "Paid subscribers only below this line" is the
  paid part, and the post's lock (any [members-only rule](site-editor): signed in, any paid
  plan, some plans, or a feature) says who reads it;
- choose where it goes: web and email, web only, or email only; and who it emails: everyone,
  free subscribers, paid ones (whose plan passes the lock) and topics they chose. The exact
  count shows before it goes;
- set the email's subject and preview line, and how the post looks in search and when shared;
- run the **pre-send check** and send a **test** to themselves and the test list, in both
  copies (the whole post, and the free copy that stops at the break);
- publish now, or schedule it, and cancel or resume a send part way through;
- read each post's **results**: delivered, bounces, complaints and their rate, unsubscribes,
  clicks per link, and opens labelled "Opens (includes Apple Mail privacy opens)" with the
  ones that look automatic counted apart. Judge posts by clicks.

Admin → Newsletter → Sending holds the sender: the from name (blank uses `APP_NAME`, which the emails and the editor's preview both show) and address, reply-to, the
sending domain (a `news.` subdomain, so the newsletter's reputation is kept apart from sign-in
and receipt mail), the postal address every email carries, the test list, the warm-up, the
domain's records with a pass or fail each and the exact value to add, sending health over 30
days, and the suppression list.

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
  with no sign-in.

The post and archive pages are system pages designed in the page editor, like the store's.
Admin → Newsletter adds them from the template when they're missing, and they can't be deleted.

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
server renderer never keeps a member's HTML for a visitor. Admins and viewers see drafts as a
preview, kept by no one and never indexed.

**Who it emails.** `recipients.ts` takes the Audience's confirmed subscribers (PRD 27: double
opt-in only), leaves out suppressed addresses and anyone outside the segment's topics, and
splits the rest by copy. A subscriber whose verified account's plan passes the post's lock gets
the full copy; everyone else gets the free copy, which stops at the break with the paywall's
button. Paid and free segments use the same split.

**The block.** `sending.block()` refuses a send past the test list until:

- a provider is set (`RESEND_API_KEY`, or `NEWSLETTER_PROVIDER=ses` with its keys);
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
`FOR UPDATE SKIP LOCKED`, renders each email (`packages/contracts/src/newsletter-email.ts`)
and hands the batch to the provider. A delivery is sent once even when two servers tick at
once, and a retried Resend batch carries the same idempotency key, so Resend sends nothing new.
SES has no such key, so a batch interrupted mid-call isn't resent. The tick also publishes
scheduled posts that come due, and clears the site's rendered pages when it does.

**Warm-up.** A new sending domain follows daily caps from its first broadcast: 50, 100, 200,
400, 750, 1,250, 2,000, 3,000, 5,000, 8,000, 12,000, 20,000, 30,000 and 50,000, then none. A
send bigger than the day's cap carries on the next day. An admin can turn the warm-up off for a
domain with a sending history.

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

**Bounces and complaints.** The provider's webhook (Resend's signed with Svix, or SES's
through SNS with its signing certificate checked) reports deliveries, bounces and complaints:

- a hard bounce, or a soft bounce on the third try, suppresses the address for good;
- an earlier soft bounce is retried four hours later, even after the send is marked sent;
- a complaint suppresses the address and unsubscribes it in the Audience;
- when complaints reach 0.3% of a send, sending pauses with the reason in Admin, and an admin
  resumes it after looking. Admin warns from 0.1%. Resend's own policy wants under 0.08%.

**The pre-send check** (`presendIssues`) reports errors (no postal address, an empty post)
and warnings: images without alt text, links to pages that don't exist on the site, the HTML
against Gmail's ~102 KB clip, fewer than 60 words an image, spam-trigger phrases, and a subject
in capitals, with repeated `!` or `$`, or longer than inboxes show.

### Environment

| Variable | What it does |
| --- | --- |
| `RESEND_API_KEY` | Resend's API key (`re_...`). Set, Resend sends. |
| `RESEND_WEBHOOK_SECRET` | The signing secret (`whsec_...`) of the Resend webhook at `/api/newsletter/webhooks/resend`. Unset, that address answers 404 and bounces aren't heard. |
| `NEWSLETTER_PROVIDER` | `resend` or `ses`. Unset: Resend when its key is set, otherwise the server log outside production and nothing in production. |
| `AWS_SES_REGION`, `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY` | Amazon SES (SESv2), with keys allowed `ses:SendEmail`. |
| `AWS_SES_CONFIGURATION_SET` | The configuration set sends go through; its event destination is the SNS topic. |
| `AWS_SES_SNS_TOPIC_ARN` | The topic subscribed to `/api/newsletter/webhooks/ses`. Messages from any other topic are refused. |

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/contracts/src/newsletter.ts` | Post, segment, send, results, settings and DNS schemas; limits, the warm-up caps and complaint rates; `dnsBlock`. |
| `packages/contracts/src/newsletter-email.ts` | The email's HTML and text, the free copy at the break, slots per recipient, `presendIssues` and the spam phrases. |
| `packages/contracts/src/newsletter-site.ts` | Addresses (`/newsletter`, `/l/`), the archive and public post shapes, head tags and structured data. |
| `packages/contracts/src/site-template/pages/newsletter.ts` | The post and archive system pages. |
| `packages/db/src/schema/newsletter.ts` | `newsletter_posts`, `_sends`, `_deliveries`, `_links`, `_clicks`, `_suppressions` and the `newsletter_settings` row. |
| `apps/server/src/modules/newsletter/service.ts` | Posts: saves, publishing, scheduling, the archive and what a reader sees. |
| `apps/server/src/modules/newsletter/sending.ts` | The block, settings, the queue, tests, webhooks' effects, tracking, results, health and suppressions. |
| `apps/server/src/modules/newsletter/recipients.ts` | Who a segment emails, and which copy each gets. |
| `apps/server/src/modules/newsletter/transport.ts` | The provider adapter: Resend, SES, the development log and the tests' fake. |
| `apps/server/src/modules/newsletter/dns.ts` | The records to add and their live checks. |
| `apps/server/src/modules/newsletter/webhooks.ts` | Svix and SNS verification, and each provider's events. |
| `apps/server/src/modules/newsletter/routes.ts` | Admin, public, webhook and `/l/` routes, and the page API's hook. |
| `apps/server/src/modules/newsletter/rss.ts`, `sources.ts` | The feed, and the posts in the sitemap, llms files and search. |
| `apps/server/src/modules/agent-tools/newsletter-tools.ts` | `draft_post`, `update_post`, `schedule_post`, `post_results`, `newsletter_health`. |
| `apps/web/src/features/newsletter/admin/` | Admin → Newsletter: posts, the editor, Sending. |
| `apps/web/src/features/newsletter/blocks/` | The post and archive blocks the system pages use, and the signup block any page can hold (`signup.tsx`). |
| `apps/web/src/features/newsletter/preferences.tsx` | `/email/preferences`. |
| `packages/contracts/src/feature-catalogue.ts`, `site-template/pages/features.ts` | The Newsletter entry (group grow) and its page, `/features/newsletter`. |
| `docs/public/56-the-newsletter.md`, `apps/web/tests/demos/recipes.ts` | The public guide and the `newsletter` clip's recipe. |

## Change it

### Set up sending with Resend

1. Choose the sending subdomain, such as `news.example.com`, and add it as a domain in Resend.
2. Set `RESEND_API_KEY` on the API service.
3. In Resend, add a webhook at `https://<web domain>/api/newsletter/webhooks/resend` for
   `email.delivered`, `email.bounced` and `email.complained`, and set its signing secret as
   `RESEND_WEBHOOK_SECRET`.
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
3. Set `NEWSLETTER_PROVIDER=ses`, `AWS_SES_REGION`, the keys, `AWS_SES_CONFIGURATION_SET` and
   `AWS_SES_SNS_TOPIC_ARN`.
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

- Only confirmed subscribers are emailed. Never add members, imports or form answers to the
  list without their double opt-in.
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
- Report opens as including privacy opens. Compare posts by clicks.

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
the feed, the sitemap and the agent tools.

```bash
pnpm --filter @repo/web exec vitest run tests/ssr-newsletter.test.tsx
```

```bash
WEB_PORT=<port> pnpm --filter @repo/web exec playwright test tests/e2e/newsletter.spec.ts
```

The server render test checks a sealed post, the head and the archive; the Playwright spec
drives the archive's search, a post's signup, `/email/preferences` and Admin → Newsletter
against a stubbed API.

In the app: set the domain to one you control, check the records, send a test to yourself,
then open `/newsletter` signed out and signed in as a member.
