# One email provider for everything the starter sends

Read 2026-12-03. Every claim has its source link beside it, and every source was read on
2026-12-03 (the full list is at the end). Prices are USD. **UNVERIFIED** marks something the
vendor's pages don't say either way. "(our arithmetic)" and "(inference)" mark our own working.

**Recommendation: use Resend only, render every email from React Email components kept in the
repo, and remove Loops.** Loops can't carry the newsletter:

- its API creates and schedules campaigns but can't send them;
- campaign bodies must be written in its own markup (LMX), not our HTML;
- every campaign must carry Loops' own unsubscribe link and preference centre;
- campaigns only go to contacts stored in Loops.

So "Loops only" would mean discarding the sending that PRD 100 built. Resend can carry
everything. Account emails become React Email components in the repo, sent through `POST
/emails`. The newsletter stays as it is: our list and suppressions in Postgres, our HTML, our
`List-Unsubscribe` headers and our `/l/` links, sent through `POST /emails/batch`. Resend's
pricing FAQ explicitly allows this. We don't use Resend's Broadcasts or Audiences, which would
move the list into Resend.

Amazon SES stays as the fallback for both streams, behind the transport adapter we already
have (`apps/server/src/modules/newsletter/transport.ts`).

What a buyer has to do shrinks a lot:

| | Today | Recommended |
| --- | --- | --- |
| Accounts | Two | One |
| Templates to build in a vendor's editor | Up to 15 | None: they ship in code and work as soon as a key is set |
| Settings to set | About 20 | About 3 |

Designing emails inside the product becomes a natural part B, using React Email's own MIT
editor (`@react-email/editor`).

---

## 1. The comparison

Assumes a weekly newsletter, so each subscriber gets about 4.33 emails a month (our
arithmetic). Account email volume comes on top and isn't modelled.

| | Loops only | **Resend only (recommended)** | Amazon SES only | Today: Loops + Resend (or SES) |
| --- | --- | --- | --- | --- |
| Send our newsletter from our Admin over an API | **No.** The API creates, edits and previews campaigns; sending happens in Loops' dashboard ([Loops](https://loops.so/docs/guides/first-campaign-api)) | Yes, `/emails/batch`, already built ([Resend pricing FAQ](https://resend.com/pricing.md)) | Yes, already built (`transport.ts`) | Yes, through Resend or SES |
| Our own HTML, and a different body per reader (paid vs free copy) | **No.** Campaigns take LMX only, and Loops refuses HTML on purpose ([LMX](https://loops.so/docs/creating-emails/lmx), [HTML emails](https://loops.so/docs/guides/html-emails)). Show/hide works only on contact properties held in Loops ([LMX](https://loops.so/docs/creating-emails/lmx)) | Yes: `html`, `text`, `headers` per message ([send email](https://resend.com/docs/api-reference/emails/send-email)) | Yes | Yes |
| One-click `List-Unsubscribe` to our endpoint | **No.** Footers must keep Loops' unsubscribe link ([footers](https://loops.so/docs/creating-emails/footers)); custom headers aren't documented | Yes, through `headers` | Yes | Newsletter only. Loops' transactional API can't set it (PRD 100) |
| Our `/l/` click tracking | Marketing tracking is on by default with an account-wide off switch ([links](https://loops.so/docs/creating-emails/editor/links)) | Yes. Resend's own tracking is off by default, per domain ([tracking](https://resend.com/docs/dashboard/domains/tracking)) | Yes | Yes |
| Where the subscriber list lives | **In Loops.** Campaigns target Loops lists, segments or filters ([campaign guide](https://loops.so/docs/guides/first-campaign-api)) | Our Postgres | Our Postgres | Postgres, plus an optional Loops copy (`LOOPS_AUDIENCE_SYNC`) |
| Account email templates | Built in Loops' editor; one template id per kind in env | React Email components in the repo | The same components | 15 Loops template ids |
| Separate subdomains for account mail and the newsletter | **One domain per team.** A second domain needs a second team with separate data ([multiple domains](https://loops.so/docs/deliverability/sending-from-multiple-domains)) | Yes. Many domains per account (Free 3, Pro 10, Scale 1,000) ([pricing](https://resend.com/pricing.md)) | Yes | Yes, but on two vendors |
| Bounce and complaint events | Webhooks such as `email.hardBounced` and `email.spamReported`, HMAC-signed ([webhooks](https://loops.so/docs/webhooks)) | `email.bounced`, `email.complained` and `email.suppressed`, Svix-signed ([event types](https://resend.com/docs/webhooks/event-types)); already wired | SNS, already wired | Both |
| Idempotency key | 24 hours, transactional only ([OpenAPI](https://app.loops.so/openapi.json)) | 24 hours, on `/emails` and `/emails/batch` ([idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)) | None (handbook 41) | Both |
| API rate limit | 10 requests a second; content API 60 a minute ([API intro](https://loops.so/docs/api-reference/intro)) | 10 requests a second per team, can be raised on request ([rate limit](https://resend.com/docs/api-reference/rate-limit)) | Not checked here | |
| Price at 1k / 10k / 100k subscribers | $49 / $99 / $399, priced by contact ([pricing](https://loops.so/pricing); see §4) | **$20 / $20–35 / $350**, priced by email ([pricing](https://resend.com/pricing.md)) | about $0.43 / $4.33 / $43 at $0.10 per 1,000 ([SES pricing](https://aws.amazon.com/ses/pricing/)) | Resend's price **plus** Loops' |
| Accounts a buyer opens | 1, or 2 teams to split domains | **1** | 1 (AWS) | 2 |
| Settings a buyer sets | `LOOPS_API_KEY` plus up to 15 template ids | `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_FROM` | 6 to 7 (`AWS_SES_*`) | About 20 |
| Lock-in | High: templates and the list live in Loops | Low: templates are code producing plain HTML; list and suppressions are ours; SES is one setting away | Low | High for the account email templates |

---

## 2. Loops only

### 2.1 Is there a one-off campaign API?

**Yes, but it can't send.** Loops added a campaigns API during 2026. Dates come from the
[API changelog](https://loops.so/docs/api-reference/changelog):

| Date (2026) | What shipped |
| --- | --- |
| Apr 24 | Create and edit, in open alpha |
| Jun 19 | Audience targeting, scheduling and previews |
| Jun 22 | Open to everyone as the "Content API" |
| Sep 29 / Oct 8 | Metrics |
| Nov 5 | Render to HTML |
| Nov 20–24 | Custom footers |

The endpoints are listed in the [OpenAPI spec v1.25.1](https://app.loops.so/openapi.json) and
on [create campaign](https://loops.so/docs/api-reference/create-campaign):

- `GET/POST /v1/campaigns`
- `GET/POST /v1/campaigns/{campaignId}` (POST updates)
- `GET /v1/campaigns/{campaignId}/metrics`
- `POST /v1/email-messages/{id}` for the content: subject, preview text, from, reply-to, a
  footer and an `lmx` body
- campaign groups and `POST /v1/audience-segments`

Every call authenticates with `Authorization: Bearer <key>`.

- **It can't send.** Loops' own guide says: "The API can create, edit, and preview campaigns,
  but it can't send them." Setting `scheduling` through the API only saves it on the draft;
  someone presses send in the dashboard
  ([first campaign via API](https://loops.so/docs/guides/first-campaign-api)). Our Admin →
  Newsletter couldn't send a post, and neither could the scheduler tick.
- **It doesn't take our HTML.** The body is LMX, Loops' own XML markup. It isn't HTML or MJML
  and has no raw-HTML tag ([LMX](https://loops.so/docs/creating-emails/lmx)). Loops leaves HTML
  out on purpose ([HTML emails](https://loops.so/docs/guides/html-emails)). You can upload MJML
  as a zip, but only in the dashboard
  ([custom email upload](https://loops.so/docs/creating-emails/uploading-custom-email)).
- **Targeting.** A campaign targets one mailing list, a saved segment, or a filter on contact
  properties and activity. There's no way to pass an explicit list of recipients
  ([OpenAPI](https://app.loops.so/openapi.json),
  [mailing lists](https://loops.so/docs/contacts/mailing-lists)).
- **Rate limits.** 10 requests a second per team on most endpoints; 60 requests per rolling
  minute on the content API ([API intro](https://loops.so/docs/api-reference/intro)).
- **MCP.** Loops' MCP server at `mcp.loops.so` can create and manage campaigns. Its page
  doesn't say it can send them ([MCP server](https://loops.so/docs/mcp-server)).

### 2.2 Could transactional email carry the newsletter instead?

No. The transactional body is `email`, `transactionalId`, `addToAudience`, `dataVariables` and
`attachments`. It has no HTML field and no headers field ([OpenAPI](https://app.loops.so/openapi.json)).
Only subject, from, reply-to, CC and BCC can change per send
([transactional](https://loops.so/docs/transactional)). Loops also forbids it: "You should not
send marketing content as transactional email through Loops."
([transactional](https://loops.so/docs/transactional)). SMTP also needs a template id
([SMTP](https://loops.so/docs/smtp)).

### 2.3 The rest of the checklist

- **Sending domain.** You add SPF, DKIM and MX records on a subdomain
  ([sending domain](https://loops.so/docs/sending-domain)). There's one domain per team, so
  password resets and the newsletter would share a reputation. The alternative is a second team
  that shares no data ([multiple domains](https://loops.so/docs/deliverability/sending-from-multiple-domains)).
  PRD 100 deliberately split them across subdomains.
- **Unsubscribe.** Every campaign and workflow email carries a footer with Loops' unsubscribe
  link to its Preference Center. Custom footers must keep `{system.unsubscribe_link}`, and
  Loops' Guardian check blocks publishing without it
  ([footers](https://loops.so/docs/creating-emails/footers),
  [November 2026 update](https://loops.so/changelog/product-update-november-2026)). Using our
  own unsubscribe endpoint isn't documented, and the footer rule works against it.
  Whether campaigns carry RFC 8058 one-click headers is **UNVERIFIED**. The
  [critical notices](https://loops.so/docs/creating-emails/critical-notices) page implies
  normal campaigns carry unsubscribe headers.
- **Bounces and complaints.** One webhook endpoint per account. Events include:
  - `email.delivered`, `email.softBounced`, `email.hardBounced`;
  - `email.spamReported`, `email.unsubscribed`;
  - `email.opened`, `email.clicked`;
  - `contact.unsubscribed`.

  Each webhook is signed with HMAC-SHA256 over `id.timestamp.body` and retried 8 times over
  about 28 hours ([webhooks](https://loops.so/docs/webhooks)). They would map onto our
  suppressions as: hard bounce or spam report → suppress; unsubscribe → opt out; soft bounce →
  log (inference). Loops also suppresses hard-bounced and complained contacts itself
  ([suppression](https://loops.so/docs/contacts/suppression)).
- **Click tracking.** On by default for marketing email. You can turn it off for the whole
  account, or for one link with `notrack`. Transactional email is never tracked
  ([links](https://loops.so/docs/creating-emails/editor/links)). Whether a custom tracking
  domain is possible is **UNVERIFIED**.
- **Paywalled posts.** A section can show or hide on a contact property, for example
  `if="{contact.plan}" ifValue="paid"`, and campaigns can only use contact properties
  ([LMX](https://loops.so/docs/creating-emails/lmx)). So every subscriber's plan would have to
  be copied into Loops and kept current. Today `recipients.ts` decides the copy at send time
  from our own billing data.
- **Contacts.** Campaigns need the list in Loops. The contact endpoints are
  `contacts/create`, `contacts/update` (an upsert), `contacts/find`, `contacts/delete`,
  `contacts/suppression` and `contacts/properties`. There's **no batch contact endpoint**
  ([OpenAPI](https://app.loops.so/openapi.json)). At 10 requests a second, syncing 100,000
  contacts takes about 2.8 hours (our arithmetic). Bulk import is by CSV in the dashboard
  ([CSV upload](https://loops.so/docs/add-users/csv-upload)).
- **Pricing.** Priced per subscribed contact, not per send
  ([pricing](https://loops.so/pricing)):
  - Free: up to 1,000 subscribed contacts and 4,000 sends (marketing plus transactional) per
    rolling 30 days, with Loops branding.
  - Growth: from $49 a month, with unlimited sends.
  - At 1k / 10k / 100k contacts: $49 (a weekly email to 1,000 people passes the free 4,000
    sends) / $99 / $399. The page's static text only shows the $49 tier. The $99 and $399
    figures come from the pricing slider's tier data, and third parties list the same bands
    ([Sequenzy](https://www.sequenzy.com/pricing/loops),
    [Comparedge](https://comparedge.com/tools/loops/pricing), both third parties).
- **Deliverability.** Mail goes through a small shared pool of Loops IPs by default
  ([transactional vs marketing](https://loops.so/docs/guides/transactional-vs-marketing-email)).
  How to get dedicated IPs, and what they cost, is **UNVERIFIED**.

### 2.4 Verdict on Loops only

Loops only would mean:

- rebuilding the newsletter in Loops' editor;
- sending each post by hand from Loops' dashboard;
- copying every subscriber and their plan into Loops;
- handing unsubscribes, the preference centre and click tracking to Loops;
- putting account mail and the newsletter on one domain.

It would throw away PRD 100's queue, warm-up, subject tests, welcome emails, referral footer
and revenue per post, which all depend on us sending each delivery. **Not viable.**

---

## 3. Resend only, with React Email

### 3.1 Can it replace every Loops transactional template?

**Yes, and none of the 15 kinds needs a Loops-only feature.** The 15 kinds are those in
`TransactionalEmail["kind"]` in `apps/server/src/modules/auth/email.ts`:

- account: `resetPassword`, `verifyEmail`, `magicLink`, `invitation`;
- notices: `affiliate`, `notice`;
- audience: `confirmSubscription`, `download`, `enquiry`, `toolResult`, `paywallLink`;
- forms: `formNotification`, `formReply`;
- store and courses: `order`, `course`.

Hooks' generic `email.send(template, to, data)` comes on top.

What Resend and React Email give us:

- **Send.** `POST /emails` takes `from`, `to`, `subject`, `reply_to`, `html`, `text`,
  `headers`, `tags`, `attachments`, `scheduled_at` and `topic_id`
  ([send email](https://resend.com/docs/api-reference/emails/send-email)).
  - `reply_to` covers enquiries and form notices.
  - `tags` lets one webhook tell account mail from newsletter mail.
  - Idempotency keys last 24 hours, the same as Loops', so the course emails'
    `course-email-<id>` keys keep working
    ([idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)).
- **Batch.** Up to 100 per call. The only documented gap is attachments
  ([batch](https://resend.com/docs/api-reference/emails/send-batch-emails)).
- **Render.** React Email 6 (April 2026) folds the components and `render` into the single
  `react-email` package ([React Email 6](https://resend.com/blog/react-email-6),
  [updating](https://react.email/docs/getting-started/updating-react-email)).
  - `await render(<Email />)` gives the HTML; `toPlainText(html)` gives the text part
    ([render](https://react.email/docs/utilities/render)).
  - It needs Node 20.19 or later and React 18 or 19
    ([repo](https://github.com/resend/react-email)).
  - The docs show it running in plain Node without Next.js, through Nodemailer
    ([Nodemailer](https://react.email/docs/integrations/nodemailer)).
  - A `<Tailwind>` component is available ([Tailwind](https://react.email/docs/components/tailwind)).
  - Latest release `react-email@6.11.18`, 2026-12-01, MIT
    ([releases](https://github.com/resend/react-email/releases)).
- **Resend Templates** launched on 2025-11-04
  ([announcement](https://resend.com/blog/introducing-templates)).
  - They're stored in Resend, published and versioned, and sent by id with string or number
    `variables`, up to 50 per template.
  - You can author them in a no-code editor or upload them from React Email files
    ([templates](https://resend.com/docs/dashboard/templates/introduction),
    [variables](https://resend.com/docs/dashboard/templates/template-variables)).
  - **We don't need them.** Templates kept in code are versioned with the repo, covered by our
    tests, previewable offline, and work unchanged through SES. Resend Templates would tie
    each email to one vendor again.

### 3.2 The newsletter: keep `/emails/batch`, not Broadcasts

Resend's pricing FAQ says: "A newsletter can be sent through the /emails API"
([pricing](https://resend.com/pricing.md)). The Acceptable Use Policy (updated 2026-10-13)
doesn't care which API you use. It requires:

- explicit opt-in;
- the company's name and address, and why the reader gets the email;
- an easy opt-out, honoured within 7 days;
- complaints under 0.08% and bounces under 4%.

([AUP](https://resend.com/legal/acceptable-use)). We already meet all of these.

Broadcasts are a worse fit:

- **No `headers` parameter**, so we couldn't set our own `List-Unsubscribe`
  ([create broadcast](https://resend.com/docs/api-reference/broadcasts/create-broadcast)).
- **Unsubscribes go through Resend.** Unsubscribe is Resend's `{{{RESEND_UNSUBSCRIBE_URL}}}`,
  leading to its own preference page
  ([broadcast editor](https://resend.com/docs/dashboard/broadcasts/editor)).
- **The list must be in Resend.** Broadcasts only go to contacts held in Resend, in a segment
  ([contacts](https://resend.com/docs/dashboard/contacts/introduction)).
- **One body per broadcast**, with placeholders filled from contact properties
  ([properties](https://resend.com/docs/dashboard/contacts/properties)). A paid and a free copy
  would be two broadcasts to two segments kept in sync (inference).
- **New names.** Audiences were renamed Segments in November 2025, and Topics hold preferences
  ([migration](https://resend.com/docs/dashboard/contacts/migrating-from-audiences-to-segments)).

The price is close either way at 100k (§4), so there's no cost reason to give up our own list.

### 3.3 Webhooks, domains, suppression

- **Webhooks.** Events include `email.sent`, `delivered`, `delivery_delayed`, `bounced`,
  `complained`, `opened`, `clicked`, `failed`, `suppressed`, plus `contact.*`, `domain.*` and
  `suppression.*` ([event types](https://resend.com/docs/webhooks/event-types)).
  - Since 2026-01-22 each event covers one recipient
    ([changelog](https://resend.com/changelog/webhook-event-visibility)).
  - They're Svix-signed and retried over about 27 hours
    ([verify](https://resend.com/docs/webhooks/verify-webhooks-requests),
    [retries](https://resend.com/docs/webhooks/retries-and-replays)).
  - Our handler at `/api/newsletter/webhooks/resend` already verifies Svix signatures.
- **Domains.** You can verify many domains and subdomains on one account, each with its own
  settings, and Resend recommends separate subdomains to keep reputations apart
  ([domains](https://resend.com/docs/dashboard/domains/introduction)). So `mail.example.com`
  (account mail) and `news.example.com` (the newsletter) sit side by side.
  - Regions: us-east-1, eu-west-1, sa-east-1 and ap-northeast-1
    ([regions](https://resend.com/docs/dashboard/domains/regions)).
  - Open and click tracking are off by default and set per domain
    ([tracking](https://resend.com/docs/dashboard/domains/tracking)). Keep them off on `news.`,
    or Resend would wrap our `/l/` links.
- **Dedicated IPs.** $30 a month on Scale, for senders above 3,000 emails a day
  ([pricing](https://resend.com/pricing.md),
  [dedicated IPs](https://resend.com/docs/knowledge-base/how-do-dedicated-ips-work)).
- **Suppression: one thing to decide.** Resend keeps its own suppression list (bounce,
  complaint, manual), and it "appl[ies] to your entire team". Suppressed addresses are skipped
  across all domains and subdomains, transactional and Broadcast alike
  ([suppressions](https://resend.com/docs/dashboard/emails/email-suppressions)).
  - What this means: someone who marks the newsletter as spam would also stop getting password
    resets (inference). Today the two vendors keep these apart.
  - A send to a suppressed address fires `email.suppressed`. There's an API to list and remove
    suppressions, 100 at a time in batch
    ([suppressions](https://resend.com/docs/dashboard/emails/email-suppressions)).
  - See open question 1 in §6.

### 3.4 Pricing

Resend prices transactional email by volume and marketing by contacts
([pricing](https://resend.com/pricing.md)).

**Transactional (what we'd use):**

| Plan | Price a month | Emails a month | Overage per 1,000 |
| --- | --- | --- | --- |
| Free | $0 | 3,000, **capped at 100 a day** | none |
| Pro | $20 | 50,000 | $0.90 |
| Pro | $35 | 100,000 | $0.90 |
| Scale | $90 | 100,000 | $0.90 |
| Scale | $350 | 500,000 | $0.70 |

Pro and Scale have no daily cap.

**Marketing (Broadcasts, by contact):** $0 for 1,000 contacts, $80 for 10,000, $450 for
100,000.

### 3.5 "Designing emails in the product"

Once templates are React Email components in the repo, an admin email-template editor is an
add-on, not a rewrite. What exists in 2026:

| Option | Licence | Stored as | Renders on the server | Fit |
| --- | --- | --- | --- | --- |
| **`@react-email/editor`** (React Email 6, April 2026) | MIT | TipTap JSON or HTML | `composeReactEmail` returns `{ html, text }`; the docs only show it in the browser | **Best fit.** Same team as the renderer, TipTap-based, React 18/19 |
| **Maily** (`@maily-to/core`, `@maily-to/render`) | MIT | TipTap JSON | `render(doc, { variables })` and `renderText(doc)` | **Alternative.** Variables, show/hide and repeat built in. One maintainer; v2 is beta and needs React ^19.2.8 |
| TipTap's static renderer, your own way | MIT | TipTap JSON | Maps each node to your own React Email component, no DOM needed | The server half of either option |
| Unlayer (`react-email-editor`) | Wrapper MIT; editor served by Unlayer | Design JSON | Browser export, or the paid Cloud API | Poor: Launch $250/mo, Scale $750/mo |
| Beefree SDK | Wrapper Apache-2.0; hosted, needs auth | JSON | Content Services API, with a quota | Poor: Essentials $400/mo, Core $1,200/mo |
| GrapesJS + `grapesjs-mjml` | BSD-3 | MJML | MJML compile | Workable, but MJML isn't React. The Studio SDK needs a licence key |
| Easy Email | MIT | MJML JSON | Undocumented | Poor: open source is Chrome-only, with no React 19 |
| EmailBuilder.js (Waypoint) | MIT | JSON | `renderToStaticMarkup` | Peer range stops at React 18 |

Sources for the table:

- React Email editor: [overview](https://react.email/docs/editor/overview),
  [compose](https://react.email/docs/editor/api-reference/compose-react-email),
  [extensions](https://react.email/docs/editor/api-reference/extensions-list),
  [custom extensions](https://react.email/docs/editor/advanced/custom-extensions),
  [npm registry](https://registry.npmjs.org/@react-email/editor) (v1.8.14 on 2026-12-01, MIT)
- Maily: [repo](https://github.com/arikchakma/maily.to),
  [npm registry](https://registry.npmjs.org/@maily-to/core)
- TipTap: [static renderer](https://tiptap.dev/docs/editor/api/utilities/static-renderer)
- Unlayer: [repo](https://github.com/unlayer/react-email-editor),
  [pricing](https://unlayer.com/pricing)
- Beefree: [pricing](https://developers.beefree.io/pricing-plans)
- GrapesJS: [core](https://github.com/GrapesJS/grapesjs), [mjml](https://github.com/GrapesJS/mjml),
  [Studio licences](https://app.grapesjs.com/docs-sdk/overview/licenses)
- Easy Email: [repo](https://github.com/zalify/easy-email-editor)
- EmailBuilder.js: [repo](https://github.com/usewaypoint/email-builder-js),
  [npm registry](https://registry.npmjs.org/@usewaypoint/email-builder)

Things to know about the React Email editor:

- It has no merge-tag or variable node built in
  ([extensions](https://react.email/docs/editor/api-reference/extensions-list)). You add one
  as a custom `EmailNode`
  ([custom extensions](https://react.email/docs/editor/advanced/custom-extensions)).
- Resend documents embedding it in your own app
  ([embed guide](https://resend.com/docs/knowledge-base/embed-react-email-editor)).

How other products expose template editing:

- **Supabase:** HTML templates with Go-template variables, edited in its dashboard or config
  ([Supabase](https://supabase.com/docs/guides/auth/auth-email-templates)).
- **Clerk:** a block editor with Handlebars variables
  ([Clerk](https://clerk.com/docs/guides/customizing-clerk/email-sms-templates)).
- **Better Auth:** no templating. It hands `user`, `url` and `token` to our callbacks
  ([Better Auth](https://www.better-auth.com/docs/concepts/email)), which is how the starter
  already works.

**Shape for us:**

- Each kind keeps a default React Email component in code.
- An admin can override a kind's subject, preview line and body in `@react-email/editor`.
- The override is stored as TipTap JSON, with a `variable` node limited to that kind's allowed
  variables (`url`, `name`, `title`…), declared in `packages/contracts`.
- At send time the server maps the JSON to React Email components with TipTap's static
  renderer and calls `render()`.
- Newsletter posts stay Markdown in our existing editor. Only their outer layout could share
  the template look, through React Email's `<Markdown>` component
  ([Markdown](https://react.email/docs/components/markdown)).
- Avoid the vendor-hosted builders (Unlayer, Beefree, GrapesJS Studio). Each buyer would need
  their own paid licence or key.

---

## 4. Cost at 1k, 10k and 100k subscribers

A weekly newsletter means 4,330 / 43,300 / 433,000 emails a month (our arithmetic). Account
emails come on top.

| Subscribers | Resend only, our list (recommended) | Resend Broadcasts instead | Amazon SES only | Loops only (if it could) | Today |
| --- | --- | --- | --- | --- | --- |
| 1,000 | **$20** (Pro 50k; Free's 100-a-day cap is too low for a broadcast) | $0 marketing, plus transactional | about $0.43 | $49 | Resend $20 + Loops $0–49 |
| 10,000 | **$20**, or $35 once account mail pushes the total past 50k | $80 + transactional | about $4.33 | $99 | Resend $20–35 + Loops |
| 100,000 | **$350** (Scale 500k) | $450 + transactional | about $43 | $399 | Resend $350 + Loops |

Notes on the figures:

- **Resend:** [pricing](https://resend.com/pricing.md).
- **SES:** $0.10 per 1,000 à la carte. SES now also sells plans (Essentials $0.16, Pro $0.22
  per 1,000). New AWS customers get Free Tier credits rather than a free email allowance. A
  dedicated IP is $24.95 a month ([SES pricing](https://aws.amazon.com/ses/pricing/)).
- **Loops:** [pricing](https://loops.so/pricing), with the caveat in §2.3.
- **Today's Loops line:**
  - With `LOOPS_AUDIENCE_SYNC` off, subscribers aren't Loops contacts. Loops costs $0 until
    account mail passes 4,000 sends in 30 days, then at least $49.
  - With the sync on, Loops charges for every confirmed subscriber.
  - Either way, dropping Loops removes a bill.

---

## 5. The trade-off for buyers of the starter

**Setup today:**

1. Open a Loops account and verify a sending domain in it.
2. Build and publish up to 15 transactional templates in Loops' editor, each with the right
   variables. Three are needed for account emails, four more for the audience, the rest
   optional.
3. Copy each template id into its own `LOOPS_*_TEMPLATE_ID` and set `LOOPS_API_KEY`.
4. Open a Resend account (or AWS for SES) and verify `news.`.
5. Set `RESEND_API_KEY`, add the webhook and set `RESEND_WEBHOOK_SECRET`.
6. Add DMARC.

That's two accounts, two domain verifications and about 20 settings. Until step 2 is done,
password reset, magic links, course emails and the paywall link don't send. README step 5,
handbook 02 and Admin → Setup all list this work.

**Setup with Resend only:**

1. Open a Resend account.
2. Add `mail.` and `news.` and paste the records that Admin → Newsletter → Sending already
   checks (extended to `mail.`).
3. Set `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `EMAIL_FROM`, and add one webhook.

Every email works with the starter's own designs from the first send. Buyers restyle them in
code or, after part B, in Admin.

| | Loops only | Resend only | SES only |
| --- | --- | --- | --- |
| Accounts | 1 (2 to split domains) | 1 | 1 (AWS) |
| Deliverability | Shared Loops IPs; account mail and newsletter on one domain | Shared IPs; separate `mail.` and `news.` subdomains in one account; dedicated IP $30/mo on Scale | Cheapest; dedicated IP $24.95/mo. A new account starts in SES's sandbox (verified recipients only, 200 a day), per region, until AWS grants production access, with a first reply within 96 hours ([production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)) |
| Lock-in | High | Low | Low |
| Who it suits | Not viable for this product | **The default** | Price-sensitive buyers at volume, or anyone already on AWS |

**SES stays the fallback either way.** `transport.ts` already sends the newsletter through
SESv2. Moving account email onto the same `Transport` interface gives buyers one switch,
`EMAIL_PROVIDER=ses`, for everything. The one difference: SES has no idempotency key, so a
retried account email could arrive twice (handbook 41 notes the same for batches).

---

## 6. Open questions to settle in part A

1. **Shared suppression.** A newsletter complaint suppresses that address for account mail too
   (§3.3). Choose one:
   - accept it;
   - let an address that complained still receive the account emails it asks for, by removing
     the Resend suppression when it asks, audited;
   - send account mail through SES.

   Either way, `email.suppressed` on an account email should log a warning with no address in
   it.
2. **Server rendering of edited templates.** It isn't documented whether `composeReactEmail`
   runs in Node, so try that before relying on it. TipTap's static renderer is the known-good
   path (part B).
3. **JSX on the server.** `apps/server/tsconfig.json` has no `jsx` setting. The components
   either live in a new `packages/emails` with its own TSX config (packages already export TS
   source, as `packages/contracts` does), or the server's tsconfig gains `"jsx": "react-jsx"`.
4. **Hooks' `email.send`.** It takes a Loops template id today, and `apps/server/src/app/index.ts`
   shows it with `LOOPS_WELCOME_TEMPLATE_ID`. It becomes the name of a component registered in
   the repo. That breaks hooks buyers have already written, so it needs a changelog note.
5. **The Free plan.** Resend's 100-a-day cap means a real site needs Pro ($20) once the
   newsletter passes about 100 recipients. Setup docs should say so.
6. **Rate limit.** Account mail and the newsletter share Resend's 10 requests a second
   ([rate limit](https://resend.com/docs/api-reference/rate-limit)). The tick already sends 100
   per call, and the senders already treat 429 as worth retrying, so this is likely fine. Check
   it under a large send.

---

## 7. Migration outline (PRD sketch)

### PRD: One email sender (Resend, with React Email; Loops removed)

**Part A: every email through one sender.**

- **Templates in code.** A new `packages/emails` workspace package holds:
  - React Email components for the 15 kinds, sharing one layout: the site's logo and colours
    from the theme tokens, and the footer with the postal address and unsubscribe link for
    audience emails;
  - `renderEmail(kind, data)`, returning `{ subject, html, text }`;
  - a preview script on `@react-email/ui`.

  Add dependencies with `pnpm add react-email@latest` and so on.
- **One transport.** Move `apps/server/src/modules/newsletter/transport.ts` to a shared
  `apps/server/src/modules/email/transport.ts`, used by the newsletter and by account mail.
  - Tag each message `stream=account|newsletter`.
  - `createEmailSender` in `apps/server/src/modules/auth/email.ts` keeps its signature, its
    `SERVICE_UNAVAILABLE` errors, `retryable` and `idempotencyKey`. It renders through
    `packages/emails` and sends through the transport.
  - `emailConfigured(env, kind)` becomes "a provider is set", since every kind has a default.
  - `createTemplateEmail` (hooks' `email.send`) takes a registered component name.
- **Settings** in `apps/server/src/config/env.ts`:
  - Remove all 17 Loops settings: `LOOPS_API_KEY`, `LOOPS_AUDIENCE_SYNC` and the 15 template
    ids (`RESET_PASSWORD`, `VERIFY_EMAIL`, `INVITATION`, `AFFILIATE`, `NOTICE`,
    `FORM_NOTIFICATION`, `FORM_REPLY`, `MAGIC_LINK`, `CONFIRM_SUBSCRIPTION`, `DOWNLOAD`,
    `TOOL_RESULT`, `PAYWALL_LINK`, `ENQUIRY`, `ORDER`, `COURSE`).
  - Rename `NEWSLETTER_PROVIDER` to `EMAIL_PROVIDER`, still reading the old name for one
    release.
  - Add `EMAIL_FROM` (account mail's from address, on `mail.`).
  - Keep `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and the `AWS_SES_*` settings.
  - Mirror the changes in `apps/server/.env.example`, `deploy/.env.example`,
    `deploy/compose.yaml`, `deploy/RAILWAY.md` and the dev pass-through in `turbo.json`. Read
    the installed Turborepo docs first, as AGENTS.md asks.
- **Domain check.** Extend `apps/server/src/modules/newsletter/dns.ts` and Admin → Newsletter
  → Sending to check `mail.` as well. Account mail isn't blocked on our check, because Resend
  itself refuses unverified domains. The Resend webhook handler (`newsletter/webhooks.ts`)
  reads the stream tag: newsletter events keep today's effects, and account-mail bounces and
  `email.suppressed` are logged (see open question 1).
- **Remove the Loops audience sync.** Take out the contacts and events calls in
  `apps/server/src/modules/audience/service.ts`, and the `tagLead` and `welcomeEmail` examples
  in `apps/server/src/app/index.ts`. PRD 100 part B's welcome emails replace the "Loops loop on
  `subscribed`" recipe in handbook 27. Buyers who want an outside ESP use outgoing webhooks.
- **Messages and warnings that name `LOOPS_*`:**
  - server: `setup/service.ts`, `status/service.ts`, `auth/methods.ts`,
    `forms/destinations.ts`, `automations/service.ts`, `affiliates/notify.ts`,
    `courses/imports.ts`, `courses/mail.ts`, `store/order-emails.ts`, `store/orders.ts`,
    `store/order-admin.ts`, `pages/comments.ts`, `index.ts`;
  - web: `features/audience/admin.tsx`, `features/forms/admin/connect.tsx`,
    `features/courses/admin/import.tsx`;
  - contracts: `packages/contracts/src/auth.ts`.
- **Tests:**
  - `tests/unit/providers.test.ts` becomes a render test plus the fake transport.
  - Integration tests that stub Loops: `auth-features`, `audience`, `audience-properties`,
    `affiliate-groups`, `affiliates-growth`, `annotations-part-b`, `automations`,
    `course-import`, `experiment-digest`, `form-destinations`, `form-download-step`,
    `page-comments`, `paywall-meter`, `setup`, `store-checkout`, `store-orders`.
  - Unit tests `audience`, `auth-methods` and `courses-run-themselves`.
  - E2E specs `audience`, `course-import`, `developers` and `setup`.
- **Docs:**
  - Rewrite handbook `12-email.md`. Update `41-newsletter.md` (shared transport, settings),
    `27-audience.md`, `42-hooks.md`, `02-getting-started.md`, `01-new-business.md`, and pages
    11, 21, 22, 23, 24, 36, 39, 40 and 46.
  - Public guides 03, 10, 11, 12, 34, 41 and 59.
  - README steps 5, 13 and 15 and the setup prompt, and the CHANGELOG.
- **Done when:**
  - With only `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `EMAIL_FROM` set, every one of the
    15 kinds sends, with HTML and text parts, from `mail.`.
  - The newsletter still sends from `news.`.
  - `EMAIL_PROVIDER=ses` sends both.
  - No `LOOPS_` string is left outside the CHANGELOG and older PRDs.
  - `pnpm verify` passes.

**Part B: design emails in the product.**

- **Admin screen.** Admin → Email → Templates, with the kind in the URL
  (`/admin/email/templates/$kind`). For each kind:
  - a live preview of the default;
  - an editor (`@react-email/editor`) for subject, preview line and body;
  - variable chips limited to the kind's allowlist in `packages/contracts/src/emails.ts`;
  - send a test to yourself, reset to default, version history, and an audit entry on save.
- **Storage.** A new `email_templates` table in `packages/db`: kind, TipTap JSON, subject,
  preview line, version, author.
- **Rendering.** An override is rendered with TipTap's static renderer into React Email
  components, then `render()`. A kind with no override uses its code component. Checks before
  saving: a required variable missing (a reset email without `url`), and Gmail's ~102 KB clip.
- **Optional:**
  - the newsletter's outer layout uses the same shell;
  - an agent tool that drafts a template override (agents never send, as with posts);
  - the demo login sees templates read-only, following the PRD 114 pattern.

**Not planned:** Resend Broadcasts and Audiences, Resend Templates, a Loops adapter.

---

## Sources (all read 2026-12-03)

**Loops**

- https://loops.so/docs/guides/first-campaign-api
- https://loops.so/docs/api-reference/intro
- https://loops.so/docs/api-reference/create-campaign
- https://loops.so/docs/api-reference/changelog
- https://app.loops.so/openapi.json (v1.25.1)
- https://loops.so/docs/creating-emails/lmx
- https://loops.so/docs/guides/html-emails
- https://loops.so/docs/creating-emails/uploading-custom-email
- https://loops.so/docs/transactional
- https://loops.so/docs/guides/transactional-vs-marketing-email
- https://loops.so/docs/smtp
- https://loops.so/docs/sending-domain
- https://loops.so/docs/deliverability/sending-from-multiple-domains
- https://loops.so/docs/creating-emails/footers
- https://loops.so/docs/creating-emails/critical-notices
- https://loops.so/changelog/product-update-november-2026
- https://loops.so/docs/contacts/mailing-lists
- https://loops.so/docs/webhooks
- https://loops.so/docs/contacts/suppression
- https://loops.so/docs/creating-emails/editor/links
- https://loops.so/docs/add-users/csv-upload
- https://loops.so/docs/mcp-server
- https://loops.so/pricing
- https://www.sequenzy.com/pricing/loops (third party)
- https://comparedge.com/tools/loops/pricing (third party)

**Resend**

- https://resend.com/pricing.md
- https://resend.com/legal/acceptable-use
- https://resend.com/docs/api-reference/emails/send-email
- https://resend.com/docs/api-reference/emails/send-batch-emails
- https://resend.com/docs/dashboard/emails/idempotency-keys
- https://resend.com/docs/api-reference/rate-limit
- https://resend.com/blog/introducing-templates
- https://resend.com/docs/dashboard/templates/introduction
- https://resend.com/docs/dashboard/templates/template-variables
- https://resend.com/docs/api-reference/broadcasts/create-broadcast
- https://resend.com/docs/dashboard/broadcasts/editor
- https://resend.com/docs/dashboard/contacts/introduction
- https://resend.com/docs/dashboard/contacts/properties
- https://resend.com/docs/dashboard/contacts/migrating-from-audiences-to-segments
- https://resend.com/docs/webhooks/event-types
- https://resend.com/changelog/webhook-event-visibility
- https://resend.com/docs/webhooks/verify-webhooks-requests
- https://resend.com/docs/webhooks/retries-and-replays
- https://resend.com/docs/dashboard/domains/introduction
- https://resend.com/docs/dashboard/domains/regions
- https://resend.com/docs/dashboard/domains/tracking
- https://resend.com/docs/knowledge-base/how-do-dedicated-ips-work
- https://resend.com/docs/dashboard/emails/email-suppressions
- https://resend.com/docs/knowledge-base/embed-react-email-editor

**React Email and editors**

- https://resend.com/blog/react-email-6
- https://react.email/docs/getting-started/updating-react-email
- https://react.email/docs/utilities/render
- https://react.email/docs/integrations/nodemailer
- https://react.email/docs/components/tailwind
- https://react.email/docs/components/markdown
- https://react.email/docs/editor/overview
- https://react.email/docs/editor/api-reference/compose-react-email
- https://react.email/docs/editor/api-reference/extensions-list
- https://react.email/docs/editor/advanced/custom-extensions
- https://github.com/resend/react-email and https://github.com/resend/react-email/releases
- https://registry.npmjs.org/@react-email/editor
- https://github.com/arikchakma/maily.to and https://registry.npmjs.org/@maily-to/core
- https://tiptap.dev/docs/editor/api/utilities/static-renderer
- https://github.com/unlayer/react-email-editor and https://unlayer.com/pricing
- https://developers.beefree.io/pricing-plans
- https://github.com/GrapesJS/grapesjs, https://github.com/GrapesJS/mjml and
  https://app.grapesjs.com/docs-sdk/overview/licenses
- https://github.com/zalify/easy-email-editor
- https://github.com/usewaypoint/email-builder-js and
  https://registry.npmjs.org/@usewaypoint/email-builder

**Others**

- https://aws.amazon.com/ses/pricing/
- https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html
- https://supabase.com/docs/guides/auth/auth-email-templates
- https://clerk.com/docs/guides/customizing-clerk/email-sms-templates
- https://www.better-auth.com/docs/concepts/email
