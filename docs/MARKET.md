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

Every claim on a comparison page traces to one of them or to this file. Anything they mark
unconfirmed stays off the pages, and `checkCompetitors` refuses an entry without dated sources or
without three rows the platform wins.

**Correction to "Creator platforms" above:** Kajabi's "0% revenue share" holds only on Kajabi
Payments. Taking payments through an outside processor, such as your own Stripe account, costs
2% on Basic, 1% on Growth or 0.5% on Pro; PayPal is exempt ([kajabi.com/pricing](https://kajabi.com/pricing),
read 2026-12-03; [creators-ai.md](market/creators-ai.md), line 16).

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
