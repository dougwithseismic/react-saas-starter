# Market

First written 2026-11-28; refreshed with live research 2026-11-29 (sources at the end).

## What buyers use today

- **SaaS starter kits:** ShipFast, Supastarter, Makerkit, Bullet Train, SaaS Pegasus, Gravity,
  and open-source boilerplates (create-t3-app, Next.js SaaS templates). Most give auth, billing
  and a landing page; few give an admin panel, fewer an affiliate program, almost none an
  in-place page editor. In the last four months Pegasus shipped its own MCP server with tools
  shared between MCP and in-app agents, Makerkit shipped TanStack Start, Expo and Cloudflare
  kits, and Supastarter localised its Stripe checkout.
- **For the marketing site:** a separate Framer or Webflow site, or a headless CMS, with the
  product on another origin. Framer's agent now builds funnels and A/B tests and adds
  country-based triggers; Webflow added AI translation to every Localization plan.
- **For CRO testing:** GrowthBook, PostHog, Statsig (now under Amplitude), Optimizely, and VWO
  plus AB Tasty (merged as Wingify in September). Script-tag tools flash the control and slow the
  page; product-analytics tools need a developer to wire each variant in code.

## Table stakes

Auth with organisations, Stripe billing with webhooks, transactional email, a landing page,
typed end to end, one-click deploy, docs. Newly expected in 2026:
- an MCP server or agent that can run experiments and edit pages, with a human approval step
  (GrowthBook 5.2, VWO's MCP, Framer's agent, Pegasus);
- AI-written variants (GrowthBook's AI visual editor, VWO Copilot, Framer, Webflow);
- localisation of the site and checkout, with AI translation;
- contextual bandits and personalisation by device, source or country (GrowthBook 5.1, Webflow
  Optimize, Framer).

## Our wedge

One codebase where the marketing site, the product and the growth tooling share data:
- pages edited in place in a Framer-style editor and published without a deploy;
- A/B and bandit tests built in that same editor, assigned on the server before render (no
  flicker), counting real sign-ups and first payments, not just clicks;
- an affiliate program paid from real invoices;
- one tool registry served to browser agents (WebMCP) and remote agents (MCP), so an agent can
  run the growth loop that rivals sell as separate products.

Rivals reward tests on events; we own the billing data, so tests and bandits can optimise for
revenue. No starter covers the marketing site from its agent tools.

## What it takes to switch

Clone, set a handful of environment variables, deploy (Railway template). The site template's
pages are data, so a buyer replaces copy and images in the editor rather than in code.

## Gaps against the 2026 bar (planned as PRDs 51–56)

1. Agent writes without a human approval step, and no agent tools to draft a test or a rule.
2. No AI variant writing in the editor.
3. Bandits reward conversions, not revenue, and pick one arm for everyone.
4. One language only: no per-language paths, hreflang or checkout locale.
5. No integration or use-case pages; no self-serve product tour.
6. Seats exist only as plan limits (no Stripe seat quantity or meters); no SSO. Parked: B2B
   buyers check for it, but it is a billing change that needs Stripe keys live first.

## Next gaps (planned as PRDs 58–62, 2026-11-29)

1. Agents can test and translate copy but not simply edit it, or write answers and articles; no
   rival starter lets an agent work across the marketing site, so this deepens the wedge.
2. Answers, docs and comparisons are one language only (PRD 54's limit).
3. Targeting by device and source, not country (Framer, Webflow Optimize and GrowthBook target
   by country).
4. Refunds don't take revenue back out of revenue bandits (PRD 53's limit).

## Next gaps (planned as PRDs 63–67, 2026-11-29)

1. Seats are plan limits only and there's no SSO: B2B buyers check for both (gap 6, unparked;
   built against Stripe fixtures so it works once keys are set).
2. Agents can run tests but nothing tells them what to test next; we hold the funnel, revenue
   and test history, so the server can rank opportunities and the agent drafts the test.
3. Switching still means rebuilding the old site by hand; the buyer's agent can import it into
   our blocks as drafts.
4. No outbound webhooks for Zapier, Make or the buyer's own systems (growth tools all have them).

## Next gaps (planned as PRDs 68–72, 2026-11-29)

1. The Team plan lists an audit log, but only platform admins have one; B2B buyers check for a
   workspace audit log.
2. "No flicker" has no real-user numbers behind it; rivals (Optimizely, VWO) report speed impact
   per variant. Core Web Vitals per page and variant back the claim and catch regressions.
3. Usage-based pricing (Stripe meters) is how AI and API products bill; starters leave it to the
   buyer.
4. Data export (GDPR portability, "can we leave?") and a public status page are trust checks
   buyers make before signing.

## Framer parity (planned as PRDs 73–83, 2026-11-29)

The user, 2026-11-29: get feature parity with Framer, "a load better", with form builders and
webhooks for forms and "a really smooth, fucking amazing UX for everything". Framer's editor was
measured in the user's (archived) WithSeismic.com project; recon in `docs/parity/framer/recon/`.
Framer has Canvas, CMS, Localization, Analytics and Settings modes, an agent with MCP, Branches,
Automations and Connectors (Nov 2026).

| Area | Framer | Us before this wave | Plan |
| --- | --- | --- | --- |
| Forms | inputs sent to email, Google Sheets or a signed webhook; paid UTM capture; no multi-step, logic, uploads or inbox | three fixed forms | 73 builder + inbox + results, 74 destinations, 75B uploads |
| CMS | collections, typed fields, `/:slug` pages, lists, CMS agent, MCP import | answers library only | 76 |
| Assets | uploads, components, colour/text/link styles, fonts, code files | bundled images, fixed presets | 75 media, 77 styles, 78 components |
| Canvas | breakpoints, stacks, effects, overlays, slideshows, embeds | breakpoints (primitives), motion presets | 77 editor speed, 79 interactions/overlays/embeds |
| Settings | code, redirects, headers, firewall, files, versions, page metadata with CMS variables, site search | SEO, sitemap, auto redirects | 80 settings, 81 versions/previews |
| Automations | weekly report, form → Slack, publish → Slack, site audit | Slack alerts (PRD 48) | 74 (form → Slack), 82 |
| Collaboration | multiplayer, comments, roles | 409 on conflicting saves | 83 |
| Convert | A/B tests, funnels, triggers | stronger: server-side tests on revenue | keep; forms become goals (73) and overlays get triggers (79) |

**Where we beat Framer here**: forms with multi-step, rules, uploads and an inbox, free campaign
and first-touch capture, and submissions as experiment goals; CMS items and forms in the same
database as sign-ups and revenue; everything in the buyer's own codebase with agent tools.

## The creator platform wave (planned as PRDs 99–103 and 93 part D, 2026-12-01)

The user, 2026-12-01: "The starter becomes the platform a founder or expert uses to publish, teach,
sell and build a community. It runs on code and a Stripe account they own, and no platform takes
a cut." Kajabi, Circle, Skool, Substack and Teachable each own one step of the ladder: free
content, email, product, course, membership, community. We hold the whole ladder in one
codebase, so every step is measured to revenue, can be A/B tested, can pay affiliates, can be
translated and can be run by agents over MCP. The two scans below set each PRD's targets.

## Creator platforms (researched 2026-12-01)

Prices are USD per month on annual billing, from vendor pages on 2026-12-01 unless marked. Reddit
blocks our fetcher, so Reddit sentiment is second-hand, through a competitor's summary of 118
Reddit, Trustpilot and G2 quotes from July 2025 to April 2026
([Ruzuku](https://www.ruzuku.com/learn/research/course-platform-satisfaction-2026)). Complaints
are paraphrased with links. Trustpilot scores were read on 2026-12-01.

### The eight at a glance

| | Owns | Price and cut | Money held by | Courses | Email | Community, app | Export |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Kajabi** | product → course → membership | $143 / $199 / $399; 0% fee; cards 2.9–2.7% + 30¢, +0.7% subscriptions ([pricing](https://kajabi.com/pricing), [fees](https://help.kajabi.com/en/articles/17174624-kajabi-payments-fees-united-states)) | Kajabi Payments; subscriptions can't move to Stripe (vendor claim, [AccessAlly](https://kb.accessally.com/tutorials/kajabi-to-accessally-migration)) | quizzes, certificates, drip by date (early 2026); no offline video in the app ([help, Oct 2026](https://help.kajabi.com/en/articles/17616207-use-a-kajabi-mobile-app)) | broadcasts, paid newsletters | channels, challenges, meetups, leaderboard; shared app, own-brand app on Pro only | contacts CSV; courses only to another Kajabi site ([Ruzuku](https://www.ruzuku.com/learn/articles/switching-from-kajabi)) |
| **Circle** | community → membership | $89 (2%) / $199 (1%) / $419 (1%) / Plus custom (0.5%) + Stripe ([pricing](https://circle.so/_llms/pricing.md)) | Stripe-backed paywalls; whether the creator owns the account is unconfirmed | quizzes, drip, cohorts, AI chapters (Oct 2026); no native certificates ([Circle](https://circle.so/de/compare/vs-thinkific)) | Email Hub add-on, from $19 | spaces, chat, events with replays, member map, points and levels ([product, Nov 2026](https://circle.so/_llms/product.md)); own-brand app on Plus only | members CSV; posts unconfirmed |
| **Skool** | community + course → membership | $9 (10% + 30¢) / $99 (2.9% + 30¢; 3.9% above $899) ([FAQ, Nov 2026](https://help.skool.com/article/86-payments-faq)) | Skool, as merchant of record; no own Stripe; USD only | drip only by days since joining; no quizzes or certificates ([Ruzuku, Sep 2026](https://www.ruzuku.com/learn/articles/is-skool-any-good)) | broadcast only | feed, chat, calendar, calls, levels; one app for every group, 3.9★ ([SkoolPrep, Nov 2026](https://skoolprep.com/skool-app-review)); no custom domain | members CSV; no posts, courses or API ([SchoolMaker](https://schoolmaker.com/blog/skool-migration)) |
| **Substack** | free content → email → paid | free; 10% + Stripe, about 13% in all ([Verge via Slashdot, May 2026](https://tech.slashdot.org/story/26/05/14/199230/)); custom domain $50 | writer's Stripe, but iOS in-app purchase is mandatory ([FAQ](https://on.substack.com/p/in-app-payments-iap-faq)) | none | paid posts, archive, welcome email, recommendations, referrals, segments ([Aug 2026](https://alternativeto.net/news/2026/8/substack-unveils-creator-match-audience-specific-content-global-reply-rules-and-more/)); sends from substack.com ([EmailToolTester](https://www.emailtooltester.com/en/blog/substack-email-deliverability/)) | Notes, chat, live video; reader app is Substack's network | posts zip, subscribers with Stripe IDs ([Ghost](https://docs.ghost.org/migration/substack)); not followers or iOS billing |
| **Teachable** | product → course | $29 (7.5%) / $69 / $139 (0%) ([pricing](https://teachable.com/pricing)) | Teachable Payments; international cards 3.9% + 30¢ | quizzes, drip, comments, bundles; certificates on $139 only; offline in the apps since Jan 2026 ([blog](https://www.teachable.com/blog/teachable-mobile-apps)) | basic, built in | community from $69; student apps | unconfirmed |
| **Mighty** (pricing now at onmighty.com) | community → course → membership | $79 (2%) / $209 (1%) / $419 (1%) / Pro custom (0.5%) ([pricing](https://www.onmighty.com/pricing)) | host's own Stripe; Apple takes about 15% on iOS ([docs](https://docs.mightynetworks.com/for-hosts/payments-and-access/how-do-i-connect-and-disconnect-stripe-to-my-mighty-network)) | courses inside the feed; quizzes, cohorts, drip | none | events, livestream, AI Cohost, MCP; own-brand apps on Pro only | members only ([docs](https://docs.mightynetworks.com/for-hosts/analytics/can-i-download-my-member-data)) |
| **Podia** | free content → email → course | $42 (5%) / $84 / $150; email cap 100 / 500 / 1,000 ([pricing](https://www.podia.com/pricing)) | creator's Stripe or PayPal | multiple-choice quizzes only ([Ruzuku](https://ruzuku.com/learn/articles/is-podia-any-good)) | capped by plan | shared home feed, DMs (June 2026, [Podia](https://www.podia.com/articles/meet-the-new-podia)); no native app | unconfirmed |
| **Udemy** (Coursera since May 2026, [Axios](https://axios.com/2026/05/11/coursera-udemy-ai-skills)) | course marketplace | instructor keeps 37% of organic sales, 97% via own coupon ([help](https://support.udemy.com/hc/articles/229605008-Instructor-revenue-share)) | Udemy | best phone player: offline lectures to whole courses, casting, reminders, notes, AI; 4.7★ from 77K ([App Store](https://apps.apple.com/app/562413829)) | 4 + 2 announcements per course a month ([rules](https://support.udemy.com/hc/articles/229605828-Announcements-Rules-and-Guidelines)) | Q&A only | none |

**Measurement to revenue:**
- Circle has the most: since 2026-10-22, GA4 and Meta purchase events and revenue per checkout link ([release](https://circle.so/product-updates/october-2026-release)). Revenue by channel is promised next.
- Substack credits paid upgrades to the last click ([guide](https://thepublishingspectrum.substack.com/p/substacks-new-growth-sources-feature)).
- Kajabi needs add-ons for revenue by source.
- We found nothing for the others (unconfirmed).
- No platform measures what a lesson, email or post earns in renewals or refunds.

**Complaints:**
- **Kajabi** (Trustpilot 3.3 from 2,349 reviews): AI-only support, annual lock-in, and "Their community feature is horrible" (Nov 2026, [Trustpilot](https://www.trustpilot.com/review/kajabi.com)). It raised prices in January 2026 without grandfathering ([Learning Revolution](https://www.learningrevolution.net/kajabi-review)).
- **Circle** (4.2 from 154): mobile admin lags the web version ([G2](https://www.g2.com/products/circle-so-circle/reviews)). Certificates need Zapier and email costs extra ([GroupApp, a competitor](https://www.group.app/blog/circle-review/)).
- **Skool** (1.5 from 61): ignored support, hard cancelling, content locked behind levels, constant notifications ([Trustpilot](https://www.trustpilot.com/review/skool.com)).
- **Substack** (1.4 from 191): a cancel flow that sends readers from the app to the browser, removed publications, and writers losing access to their posts ([Trustpilot](https://www.trustpilot.com/review/substack.com)). Writers are leaving for Ghost and beehiiv over the fee.
- **Teachable** (3.4 from 1,128): chatbot-only support. Its June 2025 restructure raised renewals ([FreshLearn](https://freshlearn.com/blog/teachable-community-upset-over-pricing-changes-2025/)).
- **Mighty** (3.2 from 222): login loops, an update that broke replies, deleted content ([Trustpilot](https://www.trustpilot.com/review/mightynetworks.com)).
- **Podia** (4.1 from 159): a reviewer says the 2026 rebuild merged accounts and notifications across creators without warning ([Trustpilot](https://www.trustpilot.com/review/podia.com)).

### Table stakes

- **Courses:** video hosting, free previews, progress and resume across devices, drip, quizzes, certificates, comments, a student app or mobile player.
- **Selling:** coupons, upsells, payment plans, bundles, memberships, affiliates, tax.
- **Newsletter:** archive, free and paid posts, welcome email, recommendations or referrals, opens and clicks, custom domain, subscriber import and export.
- **Community:** spaces, threads, reactions, DMs, events with RSVP and replays, directory, roles, moderation, push and email notifications per space, points and levels.

### Where they fall short

**Courses**
1. Offline video only works on Udemy and Teachable. Kajabi downloads attachments only; Skool, Circle and Podia document no offline mode.
2. Thin credentials: Skool has no quizzes or certificates, Circle no native certificates, and Podia multiple-choice quizzes only. Teachable keeps certificates for its $139 plan.
3. Rigid drip: Skool can't start a cohort on a date. Kajabi added drip by date only in 2026.
4. Lessons are fixed templates, and every Skool community looks alike ([Ruzuku](https://www.ruzuku.com/learn/articles/is-skool-any-good)). Lessons built as pages beat this.
5. No completion funnel tied to revenue: no platform links where students drop off to refunds or renewals.

**Bundles**
1. Kajabi Cart takes one-time offers only ([help](https://help.kajabi.com/en/articles/17174669-kajabi-cart-overview)).
2. Podia can't bundle drafts, pre-launch products or other bundles ([help](https://intercom.help/podia-3dd936dd4247/en/articles/11370865-creating-a-bundle)).
3. Circle's upgrade upsells (Oct 2026) cover subscriptions only.
4. Skool's access and levels are per group, with no cross-group bundles.
5. We found no platform that credits what a buyer already owns (unconfirmed).

**Newsletter**
1. Substack's 10% cut costs $1,000 a month at $10k in sales.
2. Substack sends from substack.com even on a custom domain, so the sender reputation stays behind when a writer leaves. Still, 93% of its Gmail mail lands in Primary (Aug 2026). We must match that from the creator's own domain.
3. Attribution is last-click (Substack), an add-on (Kajabi) or per-link (Circle). None credits the post that started a subscription.
4. Community tools lack email: Circle sells it as an add-on, Skool and Mighty have none, and Podia caps lists.
5. Substack followers and iOS billing can't be exported.

**Members' home**
1. Members live in the platform's app. Skool and Kajabi put many creators in one app. Own-brand apps start at $399 a month (Kajabi) or custom pricing (Circle, Mighty).
2. Podia's shared cross-creator home drew complaints.
3. Cancelling is painful on Substack and Skool. Fix: self-serve orders, receipts, cancellation and email settings in one place.
4. Kajabi's app opens events and live rooms in a web view.

**Community**
1. Skool's levels reward likes, not help:
   - 1 point per like on a post or comment, and owners can't change the values.
   - Levels 1–9 need 0, 5, 20, 65, 155, 515, 2,015, 8,015 and 33,015 points, counted per group.
   - Admins can lock courses to a level.
   - Leaderboards cover 7 days, 30 days and all time ([help](https://help.skool.com/article/31-points-and-leveling), [SkoolPrep](https://skoolprep.com/gamification-secrets-skool-leaderboard)).

   Opening: reward answers, lesson completion and attendance.
2. Notification overload: Kajabi's per-channel all, mentions or none setting is the bar, and digests should be on by default.
3. Mobile admin lags on Circle and Skool.
4. Reliability: Mighty and Circle have reports of deleted content, so we need version history and soft delete.
5. Social proof: Circle's member reviews (Nov 2026) don't say how they're verified. Ours should count only real members.

### The mobile bar

What we must at least match:
- **Navigation:** bottom tabs for Community, Courses, Calendar and Chat (Skool); a "recently viewed" card (Kajabi).
- **Resume:** pick up at the same timestamp on any device; mark complete at 90% watched (Kajabi).
- **Video:** speed, captions, chapters, 10-second skips, AirPlay and casting; audio on the lock screen (Kajabi, Udemy).
- **Offline:** download a lesson, section or course over Wi-Fi only, at a chosen quality (Udemy).
- **Notifications:** push for replies, mentions and events with per-space controls; study reminders (Udemy); one-tap RSVP (Skool).
- **PWA install:** iOS only allows web push after Add to Home Screen ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)), so the app needs an install prompt. Offline video and background audio in an iOS PWA are unconfirmed; test them on real devices.
- **Ratings to beat:** Udemy 4.7 and Skool 3.9 on the App Store.

### Switching

| From | Exports | We need |
| --- | --- | --- |
| Kajabi | contacts and per-product customer CSVs; videos by hand | contact import with tags and access; courses from video URLs; let old subscriptions run out on Kajabi |
| Circle | members CSV; posts unconfirmed | members with space access; posts with their dates |
| Skool | members CSV; no API | a re-subscribe flow, since Skool holds the billing, with a free bridge period |
| Substack | posts zip; subscribers with Stripe IDs | archive importer; reattach subscriptions in the same Stripe account, as Ghost does |
| Teachable, Mighty, Podia | member exports; courses by hand | CSV import with progress; Mighty and Podia subscriptions already sit in the creator's Stripe (unconfirmed) |
| Udemy | no student list | free previews and links within the announcement limits |

### Pricing context

Scenario: 1,000 members paying $10 a month, so $10k a month, on US cards and the cheapest plan that fits.
Stripe's own fees come to $590 (2.9% + 30¢), plus $70 for Stripe Billing (0.7%, [Stripe](https://stripe.com/billing/pricing)). Stripe Billing may also apply on Circle, Mighty and Podia (unconfirmed).

| Platform | Plan | Monthly cost | Share |
| --- | --- | --- | --- |
| Us | own Stripe | $660, plus hosting and email | 6.6% |
| Teachable | $69 (0%) | $659 ($729 with certificates) | 6.6% |
| Skool | $99 (fees include processing) | $689 ($1,309 on the $9 plan) | 6.9% |
| Podia | $150 (1,000-subscriber cap) | $740 | 7.4% |
| Kajabi | $143, plus 0.7% on subscriptions | $803 | 8.0% |
| Mighty | $79, plus 2% | $869 | 8.7% |
| Circle | $89, plus 2%, plus $19 Email Hub | $898 | 9.0% |
| Substack | 10% plus Stripe | $1,660 | 16.6% |
| Udemy | marketplace | $6,300 if organic; $300 through the instructor's own coupon | 3–63% |

Fees are close at this size. The real costs differ elsewhere:
- Substack's cut grows with revenue.
- Kajabi and Circle charge more for affiliates, branded apps and email.
- Skool holds the billing.
- Udemy holds the student.

Our pitch is no cut, with the members, the Stripe account and the app under the creator's own name.

## Product feeds, ad catalogues and newsletter deliverability (researched 2026-12-01)

Researched 2026-12-01 for PRD 103 (feeds and ad catalogues) and PRD 100 (newsletter). Links sit
beside each claim. **(unconfirmed)** marks a claim from a third party, or one the primary docs
didn't state outright. **(inferred)** marks my reading rather than a quoted rule.

### What the repo has today

- **No Meta pixel, Conversions API or product feed.** Nothing matches `fbq`, `_fbp`, `_fbc`,
  `graph.facebook` or a catalogue feed. The only Meta trace is `fbclid`: forms store it with each
  submission (`formClickIdKeys` in `packages/contracts/src/forms.ts`), and SEO strips it, along with
  `ttclid` and `gclid`, from canonical URLs (`apps/server/src/modules/seo/routes.ts:92`).
- **Feeds:** only RSS, for answers and the changelog (`/answers/rss.xml`, `/changelog/rss.xml`). That's
  the pattern for a server-rendered feed route.
- **Store fields that feeds need:** products have kind (physical/digital), Markdown description,
  media, tags, categories, `trackStock`, `sellWhenOut` and SEO. Variants have SKU, price,
  compare-at price, stock, weight, image and `available`, with money in minor units (GBP by
  default). There's **no brand, GTIN/barcode, MPN, condition, Google category, gender or
  age group** (`packages/contracts/src/store.ts`).
- **Email (updated 2026-12-03, PRD 116):** one provider sends every email, Resend by default or
  SES. Account mail goes from `EMAIL_FROM` on `mail.`, each kind a React Email template in
  `packages/emails`; the newsletter (PRD 100) goes from `news.`. The list stays in Postgres and
  nothing is copied to an outside audience (`docs/handbook/12-email.md`, `27-audience.md`).
- **Unsubscribe:** there's double opt-in with HMAC tokens, and `/email/unsubscribe` posts the token
  (it never acts on a GET). `POST /api/audience/unsubscribe/one-click?token=` implements RFC 8058,
  and the newsletter's emails carry `List-Unsubscribe` and `List-Unsubscribe-Post` pointing at it.
  Account mail with an unsubscribe link carries `List-Unsubscribe` too.
- **Useful plumbing:** cookie consent has an opt-in mode, a server-side `consentGate`
  (`13-analytics.md`), and affiliate short links at `/r/<code>`. That's a first-party redirect
  pattern that click tracking could reuse.

### Ad catalogues and conversion events

#### Meta catalogue fields ([field reference](https://developers.facebook.com/docs/commerce-platform/catalog/fields))

| Field | Meta format and limits | Source in our store |
|---|---|---|
| `id` | ≤100 chars, unique; Meta suggests SKU | variant id (stable; SKUs can be edited) |
| `title` | ≤200 chars | product title + option values |
| `description` | ≤9,999 chars, plain text, no HTML or links; required for Advantage+ | Markdown stripped to text (`rich_text_description` takes sanitised HTML) |
| `availability` | `in stock`, `out of stock`, `preorder` (only for eligible integrations) | stock, `trackStock`, `sellWhenOut` |
| `condition` | `new`, `refurbished`, `used`, `used_like_new`, `used_good`, `used_fair`, `cpo`, `open_box_new` | new field; default `new` |
| `price` | `9.99 USD`: period decimal, ISO 4217, one currency per feed | minor units → `12.50 GBP` |
| `sale_price` | lower than `price`, same format | when compare-at > price: `price`=compare-at, `sale_price`=price |
| `sale_price_effective_date` | `YYYY-MM-DDTHH:MM±HH:MM/YYYY-MM-DDTHH:MM±HH:MM` | none (no sale windows yet) |
| `link` | http(s); for Shops, on your own domain | `/products/<slug>?variant=<id>` |
| `image_link` | JPEG/PNG, ≥500×500, <8 MB, no placeholders | variant image, else the cover |
| `additional_image_link` | up to 50 | other product media |
| `brand` | ≤100 chars | new field, defaulting to the site name |
| `item_group_id` | ≤100 chars, case-sensitive, shared by variants | product id |
| `size`, `color`, `material`, `pattern`, `additional_variant_attribute` (≤3) | ≤200 chars; colour as words, not hex | map option names → attributes |
| `gender` / `age_group` | `female\|male\|unisex` / `adult\|all ages\|teen\|kids\|toddler\|infant\|newborn` | new optional fields |
| `google_product_category` or `fb_product_category` | name or id; one of the two | per-category mapping |
| `product_type` | ≤1,000 chars | category trail |
| `custom_label_0`–`4` | ≤100 chars each | tags, margin band, etc. |
| `gtin` / `mpn` / `identifier_exists` | digits only (UPC 12, EAN 13, ITF 14) / ≤100 / yes-no; in practice Advantage+ needs `identifier_exists` when there's no GTIN, MPN or brand | new optional fields |
| `quantity_to_sell_on_facebook` | integer; replaces `inventory`; only for onsite (Shops) checkout | omit (we check out on our own site) |
| `shipping`, `shipping_weight` | `GB::Standard:3.99 GBP`, comma-separated / `10 kg` | shipping rates (PRD 93B), variant weight |
| `status` | `active`/`archived` (replaces `visibility`) | `archived` for unavailable variants |

**Formats and fetching.** Feeds can be CSV, TSV, RSS XML or Atom XML
([Feed API](https://developers.facebook.com/docs/marketing-api/catalog/guides/feed-api/)). Scheduled
fetches run hourly, daily or weekly, never more often than hourly, and "Meta supports basic auth on
HTTP and FTP" ([scheduled feeds](https://developers.facebook.com/docs/marketing-api/catalog/guides/scheduled-feeds)).
An unguessable token in the URL also works, because Meta just fetches the URL **(inferred)**. Meta
says not to cache feed files on your server or CDN
([inventory best practices](https://developers.facebook.com/documentation/ads-commerce/commerce-platform/best-practices/inventory)).

**Replace or update.** A replace `schedule` is a full refresh that deletes items missing from the
file. An `update_schedule` only creates or updates the items listed. Meta's own example pairs a
daily replace with an hourly update. It also advises marking items out of stock rather than
deleting them, so retargeting can move people to similar items
([scheduled feeds](https://developers.facebook.com/docs/marketing-api/catalog/guides/scheduled-feeds)).

**Errors.** Errors are reported per item. A `fatal` error means that item isn't ingested. A
`warning` skips the bad field and updates the rest. The upload session's `errors` edge returns a
sample, with `id` and `row_number`, and `error_report` builds the full file
([Feed API](https://developers.facebook.com/docs/marketing-api/catalog/guides/feed-api/)). So one bad
row doesn't fail a Meta feed **(inferred; not stated outright)**. Pinterest differs: a missing
required field "can cause the entire catalog to fail ingestion"
([Pinterest](https://help.pinterest.com/en/business/article/before-you-get-started-with-catalogs)).

**Batch API for price and stock.** Call `POST /{catalog_id}/items_batch` with
`item_type=PRODUCT_ITEM` and the methods CREATE, UPDATE or DELETE. `allow_upsert` defaults to true.
Each call takes up to 5,000 records (under 3,000 recommended) and 28 MB. It returns `handles`, which
you poll with `check_batch_request_status`, and error 80014 means rate-limited
([batch reference](https://developers.facebook.com/docs/marketing-api/catalog-batch/reference)). The
old `/batch` endpoint is gone from v27.0 onwards
([ppc.land, 2026-11](https://ppc.land/metas-api-v27-may-add-catalog-products-to-new-ads-by-default/)).
`localized_items_batch` updates country and language overrides on existing items. Meta's own pages
give its limit as both 5,000 and 1,000 **(unconfirmed)**
([reference](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/product-catalog/localized_items_batch)).
The rate limits are per ad account per hour: Catalog Batch allows 200 + 200 × log2(unique users),
and Catalog Management allows 20,000 + 20,000 × log2(unique users)
([rate limiting](https://developers.facebook.com/docs/marketing-api/overview/rate-limiting)).

#### Digital products

- **Meta's Commerce Policies**, which cover Shops, Marketplace and the WhatsApp catalogue, prohibit
  "downloadable digital content, digital subscriptions or digital accounts". Services are restricted
  ([Commerce Policies](https://www.facebook.com/policies_center/commerce/?locale=en_GB)).
- **Catalogue verticals:** Meta's "online products" catalogue is described with physical examples
  (clothing, home goods, beauty). Its digital verticals are apps and software, articles and
  publications, and streaming media, and services include professional services. **No vertical
  exists for courses, ebooks or downloads**
  ([create a catalog](https://www.facebook.com/business/help/1275400645914358)).
- **Advantage+ catalogue ads** fall under the Advertising Standards rather than the Commerce
  Policies. I found no rule that explicitly allows or bans digital items in them **(unconfirmed)**.
- **Google:** ebooks and digital books aren't allowed in Shopping ads (they are in free listings),
  and neither are "services that don't result in owning a physical product" or recurring payments
  for digital content ([unsupported content](https://support.google.com/merchants/answer/17233951)).
- **Pinterest and TikTok:** no written rule found. Merchants report digital-only stores being
  rejected **(unconfirmed)** ([Pinterest community](https://community.pinterest.biz/t/pinterest-merchant-rejected-need-help-with-digital-product-store-violations/31963)).

**Decision:** keep digital products **out of every feed by default**. Allow a per-product opt-in for
Meta, Pinterest and TikTok, with a warning. Never send them to Google.

#### Conversions API

| Event | When | `custom_data` |
|---|---|---|
| `ViewContent` | product page (selected or default variant) | `content_ids:[variantId]`, `content_type:"product"`, `value`, `currency` |
| `AddToCart` | cart add | `contents:[{id,quantity,item_price}]`, `content_type`, `value`, `currency` |
| `InitiateCheckout` | Embedded Checkout opens | `contents`, `num_items` (only valid here), `value`, `currency` |
| `Purchase` | Stripe webhook (server) + return page (pixel) | `contents`, `value` and `currency` **required**, `order_id` |

Sources: [custom data](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/custom-data)
and [server event](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/server-event).

- **Server event fields.** `event_name`, `event_time` (Unix seconds) and `action_source` are
  required. If any event in a request is more than 7 days old, the **whole request** is rejected.
  Website events need `event_source_url` and `client_user_agent`
  ([server event](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/server-event),
  [customer info](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters)).
  Send events within an hour. A request takes up to 1,000 events
  ([using the API](https://developers.facebook.com/docs/marketing-api/conversions-api/using-the-api)).
- **`user_data`.** `em` is trimmed, lowercased and SHA-256 hashed. `ph` is digits only, with the
  country code, then hashed. `external_id` hashing is recommended. `client_ip_address`,
  `client_user_agent`, `fbp` and `fbc` are **never** hashed. `fbc` has the form
  `fb.1.<creation ms>.<fbclid>`
  ([customer info](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters)).
  The Stripe webhook has no browser request behind it, so **store fbp, fbc, IP, UA, page URL and
  consent on the checkout session** when it's created **(inferred)**.
- **Match to the catalogue.** "IDs must match the IDs found in your product catalog"
  ([pixel for catalogue ads](https://developers.facebook.com/docs/meta-pixel/get-started/advantage-catalog-ads)).
  `content_type:"product_group"` is for ids that are product groups, which is what `item_group_id`
  holds ([custom data](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/custom-data)).
  The simplest rule is to always send variant ids with `product`.
- **Deduplication.** Meta matches `event_name` + `event_id` against the pixel's
  `fbq('track', …, {eventID})` within **48 hours**. When the two copies don't differ, the first one
  received is generally kept
  ([dedup](https://developers.facebook.com/docs/marketing-api/conversions-api/deduplicate-pixel-and-server-events)).
  Use an id like `purchase:<checkout_session_id>` on both sides.
- **Consent.** Limited Data Use (`data_processing_options:["LDU"]`, with `_country` and `_state`, `0`
  meaning geolocate) covers 14 US states only
  ([LDU](https://developers.facebook.com/docs/marketing-apis/data-processing-options)). There's no EU
  mode for the Conversions API. The pixel has `fbq('consent','revoke'|'grant')`, and Meta leaves
  GDPR compliance to the advertiser ([pixel GDPR](https://developers.facebook.com/docs/meta-pixel/implementation/gdpr)).
  **Gate both the pixel and the server events on our `consentAllows`.**
- **Testing.** `test_event_code` comes from Events Manager → Test Events. Test events are still
  processed, so remove the code in production
  ([using the API](https://developers.facebook.com/docs/marketing-api/conversions-api/using-the-api)).
- **Event Match Quality** is scored out of 10. Email, phone, IP, UA, fbp, fbc and first and last
  name weigh most, and events that carry only weak parameters (`ge`, `ct`, `st`, `country`) are
  rejected ([best practices](https://developers.facebook.com/docs/marketing-api/conversions-api/best-practices)).
- **Naming and token.** Events Manager now says "dataset", and the dataset id *is* the pixel id. Use
  the same one for browser and server events and post to `/{DATASET_ID}/events`
  ([Dataset Quality API](https://developers.facebook.com/docs/marketing-api/conversions-api/dataset-quality-api)).
  Use a **system user token**, from Events Manager → Settings → Generate access token, or a Business
  Settings system user given "Use events dataset". It needs no App Review
  ([get started](https://developers.facebook.com/docs/marketing-api/conversions-api/get-started)).
- **Version.** v27.0 came out on 4 Nov 2026 per secondary coverage
  ([ppc.land](https://ppc.land/metas-api-v27-may-add-catalog-products-to-new-ads-by-default/)), and
  Meta's Conversions API example already calls `v27.0`. v26.0 came out on 29 Jul 2026, and v21.0
  is removed on 21 Jan 2027 ([versions](https://developers.facebook.com/docs/graph-api/changelog/versions)).
  Pin the version in an env var.

#### Meta ad spend (part B)

- **Endpoint.** `GET /act_{id}/insights` with `level=campaign|adset|ad`, `time_increment=1` and
  `fields=spend,…`. It needs **`ads_read`**
  ([Insights](https://developers.facebook.com/docs/marketing-api/insights)). The level and
  time_increment parameter names come from the parameters page, which wouldn't load **(unconfirmed)**.
- **Rate limit.** Per ad account per hour, limited access allows 600 + 400 × active ads, and full
  access allows 190,000 + 400 × active ads. Full access needs 500+ calls in 15 days with under 15%
  errors. Watch the `x-fb-ads-insights-throttle` header
  ([rate limiting](https://developers.facebook.com/docs/marketing-api/overview/rate-limiting)).
- **Freshness.** Data refreshes every 15 minutes and stops changing after 28 days, so re-fetch the
  trailing 28 days. Figures are in the ad account's timezone and currency. Use async reports
  (`report_run_id`) for long ranges
  ([best practices](https://developers.facebook.com/docs/marketing-api/insights/best-practices)).

#### Google Merchant Center, Pinterest and TikTok

- **Google ([spec](https://support.google.com/merchants/answer/7052112)).**
  - Availability takes `in_stock`, `out_of_stock`, `preorder` or `backorder`. Price is `15.00 GBP`.
  - Limits: `id` ≤50, title ≤150, description ≤5,000, `brand` ≤70 (required for new items except
    media), up to 10 extra images.
  - GTIN is strongly recommended. MPN is needed only when there's no GTIN. Set
    `identifier_exists=no` only when an item truly has no identifiers.
  - `item_group_id` is required for variants in the UK and US.
  - Images must be ≥500×500, enforced from **31 Jan 2027**.
  - Scheduled fetch works over HTTP(S), FTP or SFTP, with optional credentials, daily, weekly or
    monthly ([schedule](https://support.google.com/merchants/answer/1219255)).
  - The Content API for Shopping **sunset on 18 Aug 2026** and has returned 410s since 1 Sep 2026.
    Use the Merchant API ([sunset](https://developers.google.com/shopping-content/guides/sunset)).
- **Pinterest ([catalogs](https://help.pinterest.com/en/business/article/before-you-get-started-with-catalogs)).**
  - Required: `id` ≤127, title ≤500, description ≤10,000, link, image_link, price and availability
    (`in stock`, `out of stock`, `preorder`). `item_group_id` is required for variants.
  - The page asks for images of at least 1000×1500.
  - Feeds can be CSV, TSV, XML or Sheets. Hosted files are fetched daily, and a bad required field
    can fail the whole catalogue.
- **TikTok ([parameters](https://ads.tiktok.com/help/article/catalog-product-parameters?lang=en),
  updated Feb 2025).**
  - Nine fields are required: `sku_id`, title, description, availability (`in stock`,
    `available for order`, `preorder`, `out of stock`, `discontinued`), condition, price, link,
    image_link and **brand**.
  - The image URL must end in JPG or PNG, at ≥500×500.
  - `item_group_id` is optional, and `sale_price_effective_date` "is not currently used".

| Our value | Meta | Google | Pinterest | TikTok |
|---|---|---|---|---|
| variant id | `id` | `id` (≤50) | `id` | `sku_id` |
| product id | `item_group_id` | `item_group_id` | `item_group_id` | `item_group_id` |
| in stock / sold out / sell when out | `in stock` / `out of stock` / `in stock` | `in_stock` / `out_of_stock` / `backorder` | `in stock` / `out of stock` / `in stock` | `in stock` / `out of stock` / `available for order` |
| price 1250, GBP | `12.50 GBP` | `12.50 GBP` | `12.50 GBP` | `12.50 GBP` |
| compare-at | `price` + `sale_price` | same | same | same |
| brand (new) | recommended | required | optional | required |
| category map | `google_product_category` | `google_product_category` | `google_product_category` | `google_product_category` (3 levels) |
| title limit | 200 | 150 | 500 | not stated |

##### Confirmed for the feed presets (read 2026-12-02, PRD 103 part C1)

- **Google.**
  - [Product data specification](https://support.google.com/merchants/answer/7052112): `id` ≤50,
    title ≤150, description ≤5,000, `brand` ≤70 and not "N/A", "Generic", "No brand" or "Does not
    exist"; images JPEG, WebP or PNG; availability `in_stock` or `out_of_stock` (with `preorder`
    and `backorder`); `identifier_exists`; `age_group` takes newborn, infant, toddler, kids or
    adult. Gender, age group and colour are required for apparel in Brazil, France, Germany, Japan,
    the UK and the US. Shipping can come from the account's settings instead of the feed.
  - [File formats](https://support.google.com/merchants/answer/160567): delimited text (.txt or
    .tsv) or XML (RSS 2.0 or Atom with `xmlns:g="http://base.google.com/ns/1.0"`).
  - [Additional images](https://support.google.com/merchants/answer/6324370): comma-separated in
    text files (a comma inside an address as `%2C`), one element each in XML.
  - [Scheduled fetch](https://support.google.com/merchants/answer/1219255): a file's link, daily,
    weekly or monthly, with optional login.
  - [Unsupported Shopping content](https://support.google.com/merchants/answer/17233951): digital
    books and services aren't allowed in Shopping ads.
  - [GTIN](https://support.google.com/merchants/answer/6324461): strongly recommended where one
    exists, and must be present and correct.
- **Pinterest.**
  - [Before you start](https://help.pinterest.com/en/business/article/before-you-get-started-with-catalogs)
    and the [data source specification](https://help.pinterest.com/en/business/article/data-source-specification):
    `id` ≤127, title ≤500, description ≤10,000, values in double quotes, `brand` optional, size,
    colour, material and pattern ≤30 each, `product_type` up to five levels.
  - [Data source ingestion](https://help.pinterest.com/en/business/article/data-source-ingestion):
    Add data source → Provide URL link, fetched once every 24 hours at a set time.
- **TikTok.**
  - [Catalogue product parameters](https://ads.tiktok.com/help/article/catalog-product-parameters?lang=en)
    (last updated February 2025): `sku_id`; availability includes `discontinued`; brand required;
    image address ending in JPG or PNG; `google_product_category` up to three levels.
  - [Create and manage catalogues](https://ads.tiktok.com/help/article/create-manage-catalogs?lang=en)
    (last updated January 2026): Add Products → Data Feed Schedule, CSV or XML from a URL.
- **Still unconfirmed:** TikTok's XML element names; Pinterest's XML namespace and the case of its
  GTIN column; whether TikTok and Meta take WebP images; Pinterest's and TikTok's policy on digital
  products; Google's quoting rules inside TSV; TikTok's names for its update methods.

### Email deliverability

#### Mailbox-provider rules

| Rule | Gmail | Yahoo | Microsoft (Outlook.com) |
|---|---|---|---|
| Bulk threshold | 5,000+/day to personal Gmail. **All subdomains count toward the primary domain**, and once a bulk sender, always one ([FAQ](https://support.google.com/a/answer/14229414)) | "bulk" (no figure) | 5,000+/day, enforced from **5 May 2025** ([Microsoft](https://techcommunity.microsoft.com/blog/microsoftdefenderforoffice365blog/strengthening-email-ecosystem-outlook%E2%80%99s-new-requirements-for-high%E2%80%90volume-senders/4399730)) |
| Authentication | SPF + DKIM + DMARC (`p=none` is enough). The From domain must align with SPF or DKIM. DKIM ≥1024-bit, 2048 recommended ([guidelines](https://support.google.com/a/answer/81126)) | SPF + DKIM, DMARC `p=none`, relaxed alignment ([Yahoo](https://senders.yahooinc.com/best-practices/)) | SPF and DKIM must pass, DMARC ≥`p=none`, aligned From. Otherwise junk, then `550 5.7.515` ([NDR](https://support.microsoft.com/en-us/outlook/fix-ndr-error-550-5-7-515-in-outlook-com)) |
| Unsubscribe | RFC 8058 one-click for marketing mail, plus a visible link. Honour it **within 48 h**. Transactional mail is exempt | RFC 8058 "highly recommended" (mailto acceptable). Honour it **within 2 days** | functional unsubscribe link recommended **(unconfirmed)** |
| Spam rate | under **0.10%**, never **0.30%** | under 0.3% | not published |
| Infrastructure | forward-confirmed PTR, TLS, RFC 5322 | valid forward and reverse DNS, RFC 5321/5322 | not stated |
| Enforcement | Feb 2024. Since **Nov 2025**, temporary and permanent rejections | from Feb 2024 | junk, then reject |

RFC 8058 also requires a DKIM signature that covers both `List-Unsubscribe` headers
([RFC 8058](https://www.rfc-editor.org/rfc/rfc8058)).
[Postmaster Tools v2](https://support.google.com/mail/answer/14668346) replaced the reputation charts
with a Compliance Status dashboard. For bulk senders it checks DMARC, one-click unsubscribe and
honouring unsubscribes, and it charts spam rate against the 0.1% and 0.3% lines. It works on the
primary domain only.

#### Practices

- **Sending subdomains:** use one subdomain for the newsletter (`news.`) and another for
  transactional mail (`mail.`), with DKIM aligned to the organisational domain. Gmail asks for
  consistent From addresses per type and no mixing of types
  ([guidelines](https://support.google.com/a/answer/81126)). A subdomain isolates reputation but not
  bulk status.
- **Warm-up:** "increase volume gradually" (Gmail). Loops sends to contacts active in the last 30
  days first and warns against warm-up tools ([Loops docs](https://loops.so/docs/llms-full.txt)).
  Ghost's warm-up takes about 6 weeks ([Ghost](https://ghost.org/help/custom-sending-domains/)). For
  a first or large send, go out in engagement-ordered batches over several days.
- **Bounces and complaints:** suppress hard bounces at once and soft bounces after repeats. Turn
  complaints from provider webhooks into unsubscribes. Yahoo's complaint feedback loop needs each
  DKIM domain registered. Gmail gives aggregate data only.
- **Double opt-in:** keep it. It costs some signups but keeps spam traps and typos off the list and
  proves consent. The repo already does it.
- **Opens:** Apple MPP preloads pixels. Vendors estimate roughly half of opens are machine opens,
  and Apple clients had about 77% of opens in September 2026 **(unconfirmed)**
  ([CMSWire](https://www.cmswire.com/digital-marketing/did-apple-and-gmail-break-email-measurement-or-just-expose-it/),
  [Benchmark](https://www.benchmarkemail.com/blog/mail-privacy-protection)). Report clicks first and
  label opens "estimated". Don't prune on opens alone.
- **Click tracking:** rewrite links through our own HTTPS domain (an `/r/`-style redirect), not the
  ESP's shared tracking domain. Discount the clicks link scanners make **(inferred)**.
- **BIMI** needs DMARC at `quarantine` or `reject`, an SVG logo and a VMC or CMC certificate
  ([Google](https://support.google.com/a/answer/10911320)). Leave it for later.
- **Content:** always send a plain-text part, keep a real text-to-image balance with alt text, and
  never send a single-image email. Gmail clips HTML over about 102 KB **(widely reported; not
  checked today)**.

#### Newsletter platforms

- **Substack** sends from its own substack.com domain, and publishers manage no DNS, so
  reputation is shared **(unconfirmed)**
  ([EmailToolTester](https://www.emailtooltester.com/en/blog/substack-email-deliverability/)).
- **beehiiv** has its own infrastructure, "Hex". It warms custom domains automatically ("Smart
  Warming"), and dedicated IPs are Enterprise-only, above about 700k emails/day
  ([warming](https://www.beehiiv.com/support/article/14976017431319-Smart-Warming-and-how-it-applies-to-you),
  [IPs](https://www.beehiiv.com/support/article/13092212986647)).
- **Kit** uses a verified sending domain (SPF and DKIM by CNAME, plus DMARC), and tags subscribers
  with no opens or clicks in 90 days as cold for cleaning. The cold rule comes from a third party
  **(unconfirmed)** ([Kit](https://help.kit.com/en/articles/2502558-using-a-verified-domain-for-email-sending)).
- **Ghost(Pro)** sends through Mailgun. A custom sending domain needs DMARC, and newsletters go from
  ghost.io during a roughly 6-week warm-up ([Ghost](https://ghost.org/help/custom-sending-domains/)).

#### Providers

Costs assume a weekly issue: 10k subscribers ≈ 43k emails/month, 100k ≈ 433k.

| Provider | Bulk support | Our own `List-Unsubscribe`? | ~10k subs | ~100k subs |
|---|---|---|---|---|
| **Resend** ([pricing](https://resend.com/pricing)) | Broadcasts (priced per contact) or `/emails/batch` (100 per call, all-or-nothing validation) | yes, via `headers` on `/emails` ([docs](https://resend.com/docs/dashboard/emails/add-unsubscribe-to-transactional-emails)) | $20 (Pro 50k) or Broadcasts $80 | $350 (Scale 500k) or Broadcasts $450 |
| **Amazon SES** ([pricing](https://aws.amazon.com/ses/pricing/)) | API only; you build lists, queues and bounce handling | yes | ≈$4 ($0.10/1k); new accounts default to Essentials at $0.16/1k since 21 Jul 2026 | ≈$43–69 |
| **Postmark** ([pricing](https://postmarkapp.com/pricing)) | Broadcast message streams on separate infrastructure | Postmark manages them by default and they can't be edited. Using your own endpoint needs support approval ([docs](https://postmarkapp.com/support/article/1299-how-to-include-a-list-unsubscribe-header)) | ≈$58–60 | ≈$525–566 (computed from list overage; slider tiers may be lower **(unconfirmed)**) |
| **Mailgun** ([pricing](https://www.mailgun.com/pricing/)) | API; dedicated IP from Foundation 100k | yes (custom headers) **(unconfirmed today)** | $35 (Foundation 50k) | ≈$456 (Scale + overage "from" $1.10) |
| **Loops** ([pricing](https://loops.so/pricing)) | campaigns per contact, unlimited sends; Loops owns the list | campaigns get Loops' own footer and headers; **its transactional API can't set headers** (repo) | $99 **(third-party)** | $399 **(third-party)** ([Sequenzy, 2026-10-08](https://www.sequenzy.com/pricing/loops)) |

**Recommendation: Resend by default, behind a transport interface.** Keep the list, consent,
suppression, tokens and per-recipient send log in Postgres. The provider only delivers. Resend
lets us set `List-Unsubscribe` to our existing one-click endpoint, covers transactional mail and
the newsletter on separate subdomains, and costs about $20/month at 10k. Define the `EmailTransport`
interface as `send`, `sendBatch` and `parseWebhook → delivered|bounced|complained`. Ship adapters
for Resend and SES (the cheapest at scale). (PRD 116 later moved transactional mail onto the same
provider, so the product no longer uses Loops.) Check
Resend's terms on sending marketing through `/emails` rather than Broadcasts before committing
**(unconfirmed)**.

## Next gaps (planned as PRDs 125–129 and 123 part B, 2026-12-05)

Read on 2026-12-05 from each platform's own release notes, except where marked:

- **Yearly prices and upgrade offers**: Substack's annual-upgrade discounts (2026-10-30,
  [on.substack.com](https://on.substack.com/p/new-on-substack-chat-channels-lists)); Circle's upsells
  ([October release](https://circle.so/product-updates/october-2026-release)). We had one price a
  plan → PRD 125.
- **Order bumps and payment plans**: Circle's order bumps
  ([November release](https://circle.so/product-updates/november-2026-release)); instalments are table
  stakes above (Kajabi, Teachable, Podia) → PRD 126.
- **Revenue per tier, MRR and churn**: beehiiv (2026-11-13, through
  [Releasebot](https://releasebot.io/updates/beehiiv), an aggregator) → PRD 127.
- **Lock-screen course audio**: Mighty (2026-11-02, [changelog](https://www.onmighty.com/changelog));
  the mobile bar above → PRD 128.
- **Branching and lifecycle automations**: Circle (November release), Ghost (2026-11-04,
  [changelog](https://ghost.org/changelog/)), Mighty (2026-11-16) → PRD 123 part B.
- **Review prompts**: Circle (October release) → PRD 129.
- Not planned: AI that answers members (Circle's Avatars, Mighty's Cohost) needs a model key on
  our server, which DECISIONS rules out. Kajabi posted no updates after July 2026.

## Design workspaces (researched 2026-12-02, planned as PRDs 107–112)

The user pointed at Hexby on 2026-12-02. Read from hexby.ai, its pricing page and its docs
(explore, visual review, install and open a project, AI assistant):
- **What it is:** a desktop app that opens a frontend repo (GitHub, GitLab, Bitbucket, a local
  folder, or imports from Lovable, Bolt, v0, Replit and others; React, Next.js, Angular, Vue, Nuxt,
  React Native), starts the project's own dev server and draws the running app on a canvas.
- **Maps:** All Components (search, filter, cards that turn live when zoomed), Pages (a page with
  everything it renders; a shared component is one record under each parent) and a Component Map
  of what renders what, with git-status borders on changed files.
- **Components:** a Component View at Desktop, Tablet and Mobile with a code dock; Design mode
  edits font, spacing, size, colour, alignment and text and saves back to code. No prop editing is
  documented; states come from asking the agent to "Show all states".
- **AI:** no model of its own. It drives the user's own agent (Claude Code, Codex, Cursor, Gemini,
  Copilot and others) over the Agent Client Protocol and exposes its tools over MCP. Explore takes a
  component and a preset (generate alternatives, polish, match a Figma frame or screenshot, show all
  states, try a new feature) and shows Current beside numbered alternatives; code is unchanged
  until one is applied. Compare is side by side, slider or overlay.
- **Annotate:** pins on elements, a Comments list, reply and resolve, "Fix with agent" and "Fix all
  with agent" into one queue, an Inbox.
- **Ship:** a design review board (agent-written brief, before/after screens, approve covers only
  the version sent) or a GitHub pull request with screenshots and the review link.
- **Price:** free in beta, no seat limit; the paid price isn't announced.

What it leaves for us: it works from outside the codebase, so it can't know which pages are drafts,
which blocks an editor can place, what's locked to members or in an experiment, and it can't ship
content without a deploy. Our design workspace is part of the product: it knows the site's pages
and their state, the block catalogue and schemas, the app's routes, the UI kit and the modules; it
runs in production for content and locally for code; block variants are data that can be published
and A/B-tested; and the agent is the buyer's own, as everywhere in the starter. Developers today
also reach for a separate component workshop (Storybook) that designers rarely open; ours sits in
the admin beside the page editor and its states are part of the test suite.

## Comparison pages (PRD 115)

The "starter vs <platform>" pages at `/compare` are built from the research in two ledgers, each
claim with its link and the date it was read:
- [docs/market/creators-ai.md](market/creators-ai.md): Kajabi, Skool, Substack, Circle and Ghost,
  checked again on 2026-12-03, and the AI builders, Lovable among them.
- [docs/market/sites-commerce.md](market/sites-commerce.md): Webflow, Framer, WordPress and
  Shopify, and Railway, the starter's own hosting line (Pro's $20 a month covers a typical app
  with Postgres, so the cost charts count $20 for us).
- [docs/market/versus-part-b.md](market/versus-part-b.md) (part B, read 2026-12-09): Teachable,
  Thinkific, Podia, Mighty (formerly Mighty Networks), Patreon, beehiiv, Kit, Gumroad,
  Squarespace, Wix, Bubble, Bolt, v0, and the starter kits ShipFast, MakerKit, supastarter and
  Open SaaS. The owner approved naming them on 2026-12-09.

Some platforms in part B cost less than we do at some level of sales, and their pages say so:
Kit's free plan always does; Teachable Builder does above about $7,000 a month in sales, Squarespace
Advanced above about $7,200, Podia Shaker above about $9,100 and Wix Business Elite above about
$19,900. None of those pages leads with a saving. Teachable has no course export, and from
3 September 2026 it charges $0.50 a month for each student above 100 who didn't buy at checkout.
Mighty Networks now trades as Mighty.

Every claim on a comparison page traces to one of them or to this file. Anything they mark
unconfirmed stays off the pages, and `checkCompetitors` refuses an entry without dated sources or
without three rows the platform wins.

**Correction to "Creator platforms" above:** Kajabi's "0% revenue share" holds only on Kajabi
Payments. Taking payments through an outside processor, such as your own Stripe account, costs
2% on Basic, 1% on Growth or 0.5% on Pro; PayPal is exempt ([kajabi.com/pricing](https://kajabi.com/pricing),
read 2026-12-03; [creators-ai.md](market/creators-ai.md), line 16).

## Support chat (scanned 2026-12-08)

Prices are in US dollars, before tax, read from each vendor's own pricing page **as of December 2026** unless marked otherwise. "Annual" means billed yearly. Where a figure is our own arithmetic, it says "derived".

Market context worth knowing first:

- Intercom now trades as **Fin**. Salesforce completed its purchase of Fin (the former Intercom) on 10 September 2026 and has said nothing public about pricing or product continuity ([Salesforce, Sep 2026][sf-fin]).
- Front stopped offering its legacy Front Chat to new customers on 26 October 2026; chat now goes through its "Resolve" product ([Front help][front-chat]).
- Zendesk's live visitor list only works on legacy Zendesk Chat. It doesn't work on messaging or the Agent Workspace ([Zendesk help][zd-visitors]). Customers have asked for it back ([Zendesk community, Jan 2025][zd-visitors-request]).
- Help Scout has moved back to per-user pricing, with AI billed per resolution ([Help Scout pricing][hs-pricing]).
- PostHog now offers a free support inbox and widget that attaches session replays and events to every conversation, and you can reply from an MCP client ([PostHog docs][ph-support]). Of everything here, it comes closest to what we plan to build.

### The alternatives at a glance

| Product | Pricing model (as of Dec 2026) | Live visitor list | AI and its price (as of Dec 2026) | Self-host |
|---|---|---|---|---|
| **Intercom / Fin** | Per seat: Essential [$29/seat/mo annual, $19 for new customers][ic-pricing]; Advanced [$85][ic-pricing]; Expert [$132][ic-pricing] | No list of anonymous visitors. "See who's online now" shows known users ranked by last activity ([help][ic-online]), and customers have asked for a visitor list ([community idea][ic-visitors-idea]) | Fin agent [$0.99 per outcome][ic-pricing], with a monthly minimum when you use your own helpdesk; Copilot [$29/teammate/mo annual][ic-pricing] | No |
| **Crisp** | Per workspace: Free [$0, 2 seats][crisp-pricing]; Mini [$45/mo, 4 seats][crisp-pricing]; Essentials [$95, 10 seats][crisp-pricing]; Plus [$295, 20 seats][crisp-pricing] | Yes. A "live geolocation map" of active visitors that you can start chats from ([pricing][crisp-pricing]), plus MagicBrowse co-browsing once the visitor clicks Allow ([help][crisp-magicbrowse]). Which plans include it isn't clear | Hugo agent runs on monthly AI credit: [$5 / $25 / $75][crisp-hugo] on Mini, Essentials and Plus. Billed by tokens, about [$0.05–$0.10 per conversation][crisp-hugo]; optional pay-as-you-go after that | No |
| **tawk.to** | Free chat; [$29/mo][tawk-pricing] removes branding; hired human agents [$1/hr][tawk-pricing] | Yes. The Visitors tab shows each session's pages; the map view adds current page, referrer and time on site; you can filter by country and join a chat proactively ([help][tawk-visitors]) | AI Assist [from $29/mo][tawk-pricing], with a free tier for low volume. Its AI page also mentions a [$39/seat Pro plan][tawk-ai], so the two pages conflict | No |
| **Chatwoot** | Cloud, per agent: free tier [(2 agents, 500 conv/mo)][cw-pricing]; [$19 / $39 / $99][cw-pricing] | No visitor list. "Live View" is a real-time dashboard of conversations ([features][cw-features]) | Captain AI: [300–800 credits/mo included][cw-pricing] on paid cloud plans, then [$20 per 1,000][cw-pricing]. Not in free self-host ([self-host plans][cw-selfhost]) | **Yes.** Core is MIT; the `enterprise/` folder has its own licence ([LICENSE][cw-licence]). Community [$0][cw-selfhost]; Premium [$19/agent][cw-selfhost]; Enterprise [$99/agent][cw-selfhost] |
| **Help Scout (Beacon)** | Per user: [$25 / $45 / $75 annual][hs-pricing] ([$30 / $54 / $90 monthly][hs-pricing]); free plan [5 users, 25 contacts/mo][hs-pricing] | No live list found. Beacon records the pages and articles a customer read before getting in touch ([Help Scout blog, Jul 2025][hs-beacon-blog]) | Envoy AI agent [$0.75 per resolution][hs-pricing] with a spend cap; AI Drafts unlimited on Plus ([pricing][hs-pricing]) | No |
| **Plain** | Per user: Foundation [$45 annual / $55 monthly][plain-pricing]; Horizon [$99 annual][plain-pricing] | No (none in its chat docs) ([docs][plain-chat]) | Ari agent costs [100 credits per resolution][plain-pricing], and top-ups cost [$10 per 1,000 credits][plain-pricing], so about $1.00 per resolution (derived) | No |
| **Front** | Per seat: [$25 / $65 / $105 annual][front-pricing]. Starter gets [one channel type][front-pricing] | No (none found) | Autopilot [from $0.39 per conversation][front-pricing]; Copilot [$20/seat/mo][front-pricing] (included on Enterprise) | No |
| **Zendesk** | Per agent: chat starts at Suite Team, [$55 annual / $69 monthly][zd-pricing]; Suite Professional [$115 / $149][zd-pricing] | Legacy Chat only. It shows time online, pages viewed, referrer, past visits and chats ([help][zd-visitors]). Messaging has none | [5–10 automated resolutions per agent/mo included][zd-pricing], then [$1.50 committed or $2.00 pay-as-you-go][zd-pricing]; Copilot [$50/agent/mo][zd-pricing] | No |
| **HubSpot Service Hub** | Per seat: Free [(2 users, HubSpot branding)][hub-pricing]; Starter [$7–$20/seat/mo][hub-pricing] (the page shows both figures); Pro [$90–$100/seat + $1,500 onboarding][hub-pricing] | No live list found | Customer Agent [$0.50 per resolved conversation][hub-agent] (50 credits), down from $1.00 on 14 Apr 2026 | No |
| **Tidio** (creator and e-commerce staple) | Metered by conversations: Starter [$33/mo][tidio-pricing]; Growth [from $63/mo][tidio-pricing]. AI and human replies share one conversation quota | Yes. Shows last page visited, country, browser and OS, and new or returning, with a Start Chat button ([help][tidio-visitors]) | Lyro uses up the same conversation quota, and plans with Lyro cost more than human-only ([pricing][tidio-pricing]) | No |
| **Featurebase** (newcomer) | Per seat: free [(1 seat)][fb-pricing]; Growth [$29 annual / $37 monthly][fb-pricing]; up to [$99 / $129][fb-pricing] | No (a live-presence view is an open feature request, [Oct 2025][fb-presence]) | Fibi agent [$0.49 per resolution][fb-pricing]; Copilot [$19/seat/mo][fb-pricing] | No |
| **PostHog Support** (newcomer) | [Free][ph-support]: widget, inbox, all channels, no per-seat charge and no ticket cap | No list. Instead, every conversation comes with its session replay, events, URL and identity attached ([docs][ph-support]) | AI agent [free during beta][ph-support]; a price will be set later | Not stated |

### Table stakes

What a buyer expects from any support chat in 2026, based on what the vendors above all ship:

- **One widget for both the marketing site and the app**, showing business hours or expected reply times. Intercom shows reply times during office hours ([help][ic-messenger]), Plain shows business hours and agent status ([docs][plain-chat]), and Front hides the widget outside online hours ([help][front-chat]).
- **Falling back to email when the visitor leaves, and carrying on there.** Intercom emails an unseen reply after 3 minutes, and the customer can answer by email ([help][ic-email]). Crisp offers "chat-to-email continuity" ([Crisp][crisp-livechat]). Front emails a transcript after 5 minutes of silence ([help][front-chat]). Help Scout keeps a contact form as the fallback ([docs][hs-contact]).
- **Identity for signed-in users, checked with a signed token** so that nobody can pose as another customer: Intercom uses JWT ([help][ic-messenger]), Zendesk uses JWT ([dev docs][zd-auth]), Help Scout has Secure Mode ([dev docs][hs-secure]), and Front ([dev docs][front-identify]), Plain ([docs][plain-auth]) and Chatwoot ([docs][cw-hmac]) all use HMAC. Signed-in users also expect to see their past conversations on any device ([Help Scout][hs-secure]; [Zendesk "persistent"][zd-caps]).
- **A shared inbox** with assignment, including automatic and round-robin; statuses; labels and priority; collision detection; and teams ([Chatwoot features][cw-features]; [Intercom round robin on Advanced][ic-pricing]).
- **Private notes and @mentions**, or a "whisper" to a teammate ([Chatwoot][cw-features]; [tawk.to][tawk-features]).
- **Saved replies**, also called canned responses, shortcuts or macros ([Chatwoot][cw-features]; [tawk.to][tawk-features]). Even Help Scout's free plan includes 10 ([pricing][hs-pricing]).
- **Typing indicators and read receipts in both directions** ([Zendesk capabilities][zd-caps]; [Intercom "Seen" states, which can't be turned off][ic-rtm]; [Chatwoot][cw-features]; [tawk.to][tawk-features]). Crisp and tawk.to also show agents what a visitor is typing before they send it ([Crisp][crisp-livechat]; [tawk.to][tawk-features]).
- **File and image attachments** in both directions ([Crisp][crisp-livechat]; [Zendesk][zd-caps]; [Plain][plain-chat]).
- **Help articles suggested inside the widget** before a human is needed ([Intercom Help space][ic-messenger]; [Crisp][crisp-livechat]; Help Scout suggests up to 10 articles per call ([dev docs][hs-beacon-api]); [Front][front-chat]; [Chatwoot knowledge base][cw-features]).
- **A satisfaction rating (CSAT) when a conversation closes**, with reports ([Crisp "Ratings"][crisp-livechat]; [Chatwoot CSAT reports][cw-features]; [Front Smart CSAT][front-pricing]).
- **Mobile apps and push notifications for agents** ([Crisp iOS/Android][crisp-livechat]; [tawk.to iOS, Android, macOS, Windows plus push][tawk-features]).
- **AI as standard, priced separately**: an answer bot that works from the help articles and hands over to a human, plus drafting and summaries for agents. Every paid vendor above bills for it apart from the seats (see the table).
- **Starting chats proactively** from a list of who is on the site. This is expected by people on SMB chat tools ([tawk.to][tawk-visitors]; [Tidio][tidio-visitors]; [Crisp][crisp-pricing]), but not in Fin, Help Scout, Plain, Front or Zendesk messaging.

### Our wedge

Where a built-in support chat that the buyer owns can beat them:

- **Customer context with no setup.** The conversation sits in the same Postgres as the buyer's plan, Stripe orders, course progress, community activity and first-party analytics (pages viewed this session). The hosted tools only see what you push to them with identify calls or custom attributes (for example Help Scout's Beacon `identify` call: [dev docs][hs-beacon-api]). Inside the app, identity comes from the existing Better Auth session, so the buyer never sets up JWT or HMAC.
- **No per-seat or per-resolution meter.** Seats run [$19–$132/mo][ic-pricing] at Fin and [$25–$75][hs-pricing] at Help Scout. AI resolutions cost [$0.49][fb-pricing], [$0.50][hub-agent], [$0.75][hs-pricing], [$0.99][ic-pricing] and [$1.50–$2.00][zd-pricing] (all as of Dec 2026). A founder with two or three people, plus a VA, pays nothing extra to add a teammate or answer more conversations.
- **The buyer's own agent drafts replies, with access to the whole business.** It works through our MCP tools and the buyer's own Claude subscription, so there's no AI fee from us. Intercom once declined requests for bring-your-own-key and for a spend cap ([community thread, 2023–24][ic-fin-thread]).
- **A live visitor view built on analytics we already collect.** Fin has no anonymous-visitor list ([help][ic-online]), Zendesk dropped it from messaging ([help][zd-visitors]), and Chatwoot and Featurebase don't have one ([features][cw-features]; [request][fb-presence]). Today only the SMB chat tools (tawk.to, Crisp, Tidio) offer it.
- **Resolved conversations become public answers.** We already have the page editor and community, so an agent can turn a resolved thread into a help article or community post on the buyer's own domain, with no separate help-centre tier to buy.
- **The data is theirs and leaving costs nothing.** Leaving Fin, by contrast, means a CSV with no message content and API exports capped at 90 days per request ([Intercom help][ic-export]), and Crisp has no dashboard export for conversations ([Crisp help][crisp-export]).

Where we'd be weaker (be honest about this in copy):

- **No AI that answers on its own, 24/7.** Our server holds no model key, so instant automatic answers (Fin, Hugo, Envoy, Fibi) are not on offer. Until a human or the buyer's agent replies, the visitor gets article suggestions and an email fallback.
- **MCP alone is no longer a differentiator.** Intercom ships an MCP server with 16 tools that can add notes and edit articles, though it "cannot send customer-visible replies" ([Intercom dev docs][ic-mcp]). Crisp's MCP server can take actions on the inbox ([Crisp docs][crisp-mcp]). Help Scout documents MCP access too ([Help Scout docs][hs-mcp]), and PostHog lets you reply from an MCP client ([PostHog][ph-support]). Our edge is the whole-business context in one database, not the protocol.
- **PostHog Support is free and already attaches session replay and events to conversations** ([PostHog][ph-support]). Our pitch has to rest on everything else in the starter (orders, courses, community) and on not needing another vendor.
- **No native mobile apps, no omnichannel** (WhatsApp, Instagram, SMS, voice) and no enterprise reporting (SLAs, QA) at launch. Crisp, tawk.to, Chatwoot and Zendesk have these.
- **The buyer runs it.** That means real-time connections, email deliverability for the fallback, and uptime. Self-hosted Chatwoot users report disconnects and delayed notifications under load ([AWS Marketplace reviews][cw-aws-reviews]).

### Switching

What it takes for someone on Intercom/Fin or Crisp to move:

- **Past conversations.** Intercom's report CSV holds metadata only. Message content has to come through the Conversations API (90-day window per export request), an S3/GCS JSON export, or bulk PDF/text exports of 200–300 at a time ([Intercom help][ic-export]). Crisp exports contacts as CSV on Essentials and up (up to 500,000 per export), but conversations only through its REST API or a third-party migration service ([Crisp help][crisp-export]). So we need API importers that land old threads as resolved history, the way Chatwoot's one-time Intercom importer does ([Chatwoot guide][cw-intercom-import]).
- **Contacts.** Match to existing users by email. Anonymous visitor history won't carry over.
- **Saved replies.** We found no official macro export from Intercom, so expect to rebuild them by hand or through the API. We should accept a CSV import of saved replies.
- **Email continuity.** Intercom customers who answered a notification email have moved their conversation onto email ([Intercom help][ic-email]), and replies to old threads will keep going to the old vendor. The buyer needs to point `support@` forwarding at our inbound address and keep the old account open for a grace period. This is our inference, not something a vendor documents.
- **Identity and widget swap.** Remove the vendor's script, along with its JWT/HMAC or token code. Signed-in users are identified automatically through Better Auth. Proactive messages, triggers and office hours have to be set up again.
- **Help articles and AI knowledge.** Help-centre content that Fin, Hugo or Envoy answer from has to move into our pages (we didn't check each vendor's article export).
- **Timing the contract.** Fin's seat prices are quoted annually ([pricing][ic-pricing]), and reviewers of both Intercom and Crisp report trouble cancelling or getting refunds ([Trustpilot: Intercom][tp-intercom]; [Crisp][tp-crisp]). Switch at renewal.

### Common complaints in reviews

Short paraphrases. Trustpilot scores are self-selected and lean negative, so read them as themes rather than verdicts.

1. **AI bills that grow with volume.** Fin's per-outcome charge rises as usage grows. One team reported its bill roughly tripling over 14 months ([Macha's review of 24 Reddit threads, Nov 2026; Macha sells a rival product][macha-reddit]). Fin users had already asked for a spend cap and bring-your-own-key ([Intercom community][ic-fin-thread]).
2. **Vendor support that is hard to reach or run by bots.** Zendesk scores 1.7/5 from 751 reviews ([Trustpilot][tp-zendesk]), tawk.to 2.0/5 from 110 ([Trustpilot][tp-tawk]) and Crisp 1.9/5 from 56 ([Trustpilot][tp-crisp]). All three draw complaints about slow or automated replies.
3. **Suspended accounts and trouble cancelling.** Crisp reviewers describe suspensions soon after setup and refused refunds ([Trustpilot][tp-crisp]). An Intercom reviewer says they were still charged after deleting their account ([Trustpilot][tp-intercom]).
4. **AI changing under them.** Crisp users report AI workflows switched off without notice and inaccurate AI answers ([Trustpilot][tp-crisp]).
5. **Interfaces that are clunky or slow.** Zendesk reviewers describe a confusing, laggy interface ([Trustpilot][tp-zendesk]). tawk.to reviewers report a buggy macOS app, duplicate messages and being unable to message offline visitors ([Trustpilot][tp-tawk]).
6. **Self-hosting reliability.** Chatwoot reviewers mention the portal disconnecting and notifications arriving late during spikes ([AWS Marketplace][cw-aws-reviews]).

[sf-fin]: https://investor.salesforce.com/news/news-details/2026/Salesforce-Completes-Acquisition-of-Fin/default.aspx
[ic-pricing]: https://www.intercom.com/pricing
[ic-online]: https://www.intercom.com/help/en/articles/214-get-valuable-user-insight-from-day-one
[ic-visitors-idea]: https://community.intercom.com/ideas/make-visitors-visible-in-the-contacts-section-7938
[ic-messenger]: https://www.intercom.com/help/en/articles/6612589-set-up-and-install-the-messenger
[ic-rtm]: https://www.intercom.com/help/en/articles/258-real-time-messaging-explained
[ic-email]: https://www.intercom.com/help/en/articles/250-push-email-chat-and-post-notifications-for-customers
[ic-export]: https://www.intercom.com/help/en/articles/2046229-export-your-conversations-data
[ic-mcp]: https://developers.intercom.com/docs/guides/mcp
[ic-fin-thread]: https://community.intercom.com/ask-the-intercom-team-about-fin-54/thoughts-on-fin-pricing-4479
[crisp-pricing]: https://crisp.chat/en/pricing/
[crisp-hugo]: https://help.crisp.chat/en/article/hugo-pricing-billing-explained-h78hkv/
[crisp-livechat]: https://crisp.chat/livechat/
[crisp-magicbrowse]: https://help.crisp.chat/en/article/magicbrowse-is-not-working-1e1pzcc/
[crisp-export]: https://help.crisp.chat/en/article/how-to-export-user-data-g1h8jm/
[crisp-mcp]: https://docs.crisp.chat/guides/mcp-server/
[tawk-pricing]: https://www.tawk.to/pricing/
[tawk-ai]: https://www.tawk.to/ai-assist/
[tawk-features]: https://www.tawk.to/features/
[tawk-visitors]: https://help.tawk.to/article/understanding-visitor-monitoring-and-chat-sessions
[cw-pricing]: https://www.chatwoot.com/pricing
[cw-selfhost]: https://www.chatwoot.com/pricing/self-hosted-plans/
[cw-features]: https://www.chatwoot.com/features
[cw-hmac]: https://www.chatwoot.com/docs/website-sdk/identity-validation
[cw-licence]: https://github.com/chatwoot/chatwoot/blob/develop/LICENSE
[cw-intercom-import]: https://www.chatwoot.com/hc/user-guide/articles/1696162098-how-to-migrate-from-intercom-to-chatwoot
[cw-aws-reviews]: https://aws.amazon.com/marketplace/reviews/reviews-list/B09RQBNR3S?page=2
[hs-pricing]: https://www.helpscout.com/pricing/
[hs-contact]: https://docs.helpscout.com/article/1233-manage-contact-settings
[hs-secure]: https://developer.helpscout.com/beacon-2/web/secure-mode
[hs-beacon-api]: https://developer.helpscout.com/beacon-2/web/javascript-api/
[hs-beacon-blog]: https://articles.helpscout.com/blog/docs-meets-beacon/
[hs-mcp]: https://docs.helpscout.com/article/1779-connect-your-ai-agent-with-help-scout-to-search-conversations-and-pull-reports
[plain-pricing]: https://www.plain.com/pricing
[plain-chat]: https://www.plain.com/docs/product/channels/chat
[plain-auth]: https://plain.com/docs/chat/authentication
[front-pricing]: https://front.com/pricing
[front-chat]: https://help.front.com/en/articles/2062
[front-identify]: https://dev.frontapp.com/docs/identify-users
[zd-pricing]: https://www.zendesk.com/pricing/
[zd-visitors]: https://support.zendesk.com/hc/en-us/articles/4408821265178
[zd-visitors-request]: https://community.zendesk.com/fid-0/tid-93
[zd-caps]: https://developer.zendesk.com/documentation/zendesk-web-widget-sdks/capabilities/
[zd-auth]: https://developer.zendesk.com/documentation/zendesk-web-widget-sdks/sdks/web/enabling_auth_visitors/
[hub-pricing]: https://www.hubspot.com/pricing/service
[hub-agent]: https://www.hubspot.com/company-news/hubspots-customer-agent-and-prospecting-agent-now-you-pay-when-the-task-is-complete
[tidio-pricing]: https://www.tidio.com/pricing/
[tidio-visitors]: https://help.tidio.com/hc/en-us/articles/5445057900188-The-Visitors-List
[fb-pricing]: https://www.featurebase.app/pricing
[fb-presence]: https://feedback.featurebase.app/p/real-time-user-presence-overview
[ph-support]: https://posthog.com/docs/support
[tp-intercom]: https://www.trustpilot.com/review/www.intercom.com
[tp-crisp]: https://www.trustpilot.com/review/crisp.chat
[tp-tawk]: https://www.trustpilot.com/review/tawk.to
[tp-zendesk]: https://www.trustpilot.com/review/zendesk.com
[macha-reddit]: https://www.getmacha.com/blog/intercom-reddit-opinions

## Events and ticketing (scanned 2026-12-09, planned as PRD 147)

| Tool | What an organiser pays on a paid ticket | Money | Known for |
|---|---|---|---|
| Ticket Tailor | £0.60 a ticket, or from £0.22 prepaid, + VAT; free tickets free up to a yearly limit ([pricing][tt-pricing]) | the organiser's own Stripe, PayPal or Square | a flat fee; G2 4.8, Capterra 4.9; complaints: unclear fees, no switching ticket type after booking |
| Eventbrite | 3.7% + $1.79 service fee + 2.9% processing (US), buyer pays by default ([pricing][eb-pricing]) | Eventbrite holds it; paid 3 days after the event, or early with a 20% reserve ([payouts][eb-payouts]) | discovery; complaints: fees, support, weak branding; Bending Spoons took over 10 March 2026 ([10-K][eb-10k]) |
| Luma | 5% on the free plan + Stripe; 0% on Plus at $59/mo ([pricing][luma-pricing]) | Stripe | handsome pages, subscribable calendars, approval tickets, paid waitlists that charge on approval ([tickets][luma-tickets]); embeds can't be restyled ([embed][luma-embed]) |
| Tito | 3%, capped at €25 ([pricing][tito-pricing]) | the organiser's own Stripe or PayPal | developer conferences; pass-on and batch coupon codes ([coupons][tito-coupons]) |
| Humanitix | 5% + $1.29 with processing (US) ([help][hx-fees]) | Humanitix's gateway, payout within 7 days | profits to charity; fee modes: pass on, absorb, split, tip ([fees][hx-who]) |
| pretix | 2.5%, capped at €15; self-hosted edition free under AGPLv3 ([pricing][pretix-pricing]) | Stripe, PayPal, Mollie and others | depth and EU VAT invoices; buy-X-get-Y discounts ([discounts][pretix-discounts]) |

Community platforms: Kajabi registers event buyers through an offer with no product and an
automation; Circle gates spaces with Stripe paywalls and markets ticketed events; Skool has no
paid tickets.

**Table stakes.** Several ticket types, each with a capacity and sale dates (early bird); hidden
tickets behind a code; promo codes by percent or amount with limits, dates and which tickets
they apply to; a branded event page and buying without an account; per-attendee questions; a QR
ticket email and a Wallet pass; a waitlist; attendee export, messages and reminders; scanning
that copes with no signal; refunds and refund everyone on cancellation; free events at no cost.

**Our wedge.** On a $50 ticket the buyer pays about $5.09 in fees on Eventbrite, $3.79 on
Humanitix and $4.25 on Luma's free plan; on the site's own checkout, only Stripe's $1.75, and the
money lands at purchase. The event is on the organiser's domain in their design. Every buyer
lands in the newsletter, automations and community; members get their own tiers; the live room
is the online venue; one checkout sells the ticket, the course and the merch with the same
discount codes; affiliates earn real commissions. Eventbrite's new owner and Tito's relaunch give
organisers a reason to look.

**To switch to us.** Per-attendee questions, offline scanning, Wallet passes, the waitlist,
transfers and VAT invoices; leave seating for later (Ticket Tailor charges double for seated
tickets, pretix sells seating as a paid plugin).

[tt-pricing]: https://www.tickettailor.com/pricing
[eb-pricing]: https://www.eventbrite.com/organizer/pricing/
[eb-payouts]: https://www.eventbrite.com/help/en-us/articles/115913/how-to-request-scheduled-payouts-for-your-events/
[eb-10k]: https://www.sec.gov/Archives/edgar/data/1475115/000147511526000005/eb-20251231.htm
[luma-pricing]: https://luma.com/pricing
[luma-tickets]: https://help.luma.com/p/setting-up-ticket-types
[luma-embed]: https://help.luma.com/p/embed-luma-on-your-website
[tito-pricing]: https://ti.to/pricing
[tito-coupons]: https://go.tito.io/docs/events/coupons
[hx-fees]: https://help.humanitix.com/en/articles/9760527-how-much-does-humanitix-cost
[hx-who]: https://help.humanitix.com/en/articles/8896961-choose-who-pays-the-fees-for-your-event
[pretix-pricing]: https://pretix.eu/about/en/pricing
[pretix-discounts]: https://docs.pretix.eu/guides/products/discounts/

## Short links and QR codes (scanned 2026-12-09, planned as PRD 148)

| Tool | Free | First paid tier that fits a small business | Codes after you stop paying | Known for |
|---|---|---|---|---|
| Dub | 25 links/mo, 1K tracked events, 30-day data | Pro $30/mo; conversion tracking and A/B only on Business $90/mo ([pricing][dub-pricing]) | links keep working; analytics lock past the event cap ([help][dub-limits]) | click → lead → sale attribution through a first-party cookie, 90 days ([docs][dub-attr]); open source (AGPLv3) |
| Bitly | 5 links, 2 QR codes a month; free links show an ad page ([help][bitly-ads]) | Growth $29/mo: 500 links, 10 QR, 120 days; edits capped 5–110 a month by plan ([pricing][bitly-pricing]) | — | the brand; Trustpilot 1.8 ([reviews][bitly-tp]); owns QR Code Generator since 2021 |
| Short.io | 1,000 links in total, 50K clicks/mo | Pro $18/mo: unlimited links and clicks ([pricing][shortio-pricing]) | — | the most generous limits |
| Rebrandly | 10 links/mo, no edits | Professional $22/mo annual: 50 edits, 25K tracked clicks, conversions ([pricing][rebrandly-pricing]) | keep working after a downgrade | routing by date, country, device; broken-link monitoring ([help][rebrandly-health]) |
| Uniqode | none (14-day trial) | Core $49/mo: 250 dynamic codes ([pricing][uniqode-pricing]) | stop when the account is cancelled or the trial ends ([docs][uniqode-expire]) | QR design: eyes, dots, frames with a call to action |
| QR Code Generator Pro | trial | Advanced €180/yr: 50 codes ([pricing][qrcg-pricing]) | point to a service page until you pay ([support][qrcg-dead]) | search traffic; Trustpilot 1.3 from 9,357 reviews, mostly dead printed codes ([reviews][qrcg-tp]) |

Linktree has a free shortener on its own domain only; Kajabi tells users to use Bitly; Shopify
makes product QR codes with Shopcodes.

**Table stakes.** Custom back-halves and a custom domain; editable destinations; a UTM builder,
tags, CSV import and an API; device targeting and expiry; a QR code per link with colours, a logo
and SVG/PNG; clicks over time, referrers, countries, devices, bots left out, scans apart from
clicks.

**Our wedge.** Codes that never stop working: the buyer owns the domain and the database, so no
bill can switch a printed code off. No meters on edits, clicks, codes or retention. Attribution
from a link or a scan to a signup, order, ticket or enrolment and its refund, natively, with no
pixel or SDK (Dub needs its $90 plan and a Stripe connection for the same). For 500 links, 50
dynamic codes, a domain and conversions, the closest plans cost $216 (Short.io) to $2,388
(Bitly) a year.

**To switch to us.** Import from Bitly, Rebrandly, Short.io and Dub (links on the buyer's own
domain keep working; `bit.ly` links can't move); scheduled swaps, link health checks, QR frames
and A/B tests won by revenue.

[dub-pricing]: https://dub.co/pricing
[dub-limits]: https://dub.co/help/article/dub-analytics-limits
[dub-attr]: https://dub.co/docs/concepts/attribution
[bitly-pricing]: https://bitly.com/pages/pricing
[bitly-ads]: https://support.bitly.com/hc/en-us/articles/32874287800333
[bitly-tp]: https://www.trustpilot.com/review/bitly.com
[shortio-pricing]: https://short.io/pricing
[rebrandly-pricing]: https://www.rebrandly.com/pricing
[rebrandly-health]: https://support.rebrandly.com/en/articles/469614
[uniqode-pricing]: https://www.uniqode.com/pricing
[uniqode-expire]: https://docs.uniqode.com/en/articles/7435358-when-will-my-qr-codes-expire
[qrcg-pricing]: https://www.qr-code-generator.com/pricing/
[qrcg-dead]: https://support.qr-code-generator.com/hc/en-us/articles/7665046137613
[qrcg-tp]: https://uk.trustpilot.com/review/www.qr-code-generator.com

## Sources (read 2026-11-29)

- GrowthBook releases: https://www.growthbook.io/blog
- PostHog changelog: https://posthog.com/changelog/2026
- Statsig and Amplitude: https://statsig.com/blog/statsig-amplitude-phase-1
- Wingify launch: https://www.cmswire.com/the-wire/ab-tasty-and-vwo-unite-under-wingify-launching-a-unified-platform-new-brand-identity-and-a-w/
- Framer updates: https://www.framer.com/updates
- Framer form webhooks: https://www.framer.com/help/articles/framer-form-webhook-setup/
- Framer forms overview: https://www.framer.com/help/articles/how-can-i-add-a-contact-form-to-my-framer-website/
- Native form limits (vendor claims): https://tally.so/help/file-upload-forms-in-framer, https://forminit.com/blog/framer-multi-step-form-file-upload/
- Webflow AI translation: https://webflow.com/updates/ai-translation-that-handles-formatted-content-naturally
- SaaS Pegasus release notes: https://docs.saaspegasus.com/release-notes
- Makerkit blog: https://makerkit.dev/blog
- Supastarter changelog: https://supastarter.dev/changelog
