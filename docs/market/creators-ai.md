# Ledger: creator platforms and AI builders for "The starter vs <platform>" pages

Read 2026-12-03. Every claim has its link beside it. Prices are USD. Vendor pages come first, then third parties, and those are labelled. **(unconfirmed)** means one secondary source, or no source at all. Quotes are under 15 words. Everything else is paraphrased.

One finding cuts across all six platforms. Kajabi, Circle, Lovable and (in beta) Ghost now ship their own MCP servers, so "agent tools over MCP" can't be the starter's headline difference any more. The difference is what the agent can reach: the starter's agent works on code and data the buyer owns, not on a rented account with limits on what it may touch (see each platform's section 5).

---

## Part A: Kajabi, Skool, Substack and Circle, checked again

### A0. What changed since 2026-12-01

| Platform | Figure in MARKET.md (2026-12-01) | Today (2026-12-03) | Change |
| --- | --- | --- | --- |
| Kajabi | $143 / $199 / $399 a month on annual billing | Same. Monthly billing is $179 / $249 / $499 ([pricing](https://kajabi.com/pricing)) | No change. Monthly prices added |
| Kajabi | "0% fee" | The page says "0% revenue share", but there is an **outside-processor fee** of 2% (Basic), 1% (Growth) or 0.5% (Pro) if you take payments through Stripe directly instead of Kajabi Payments. PayPal is exempt ([pricing](https://kajabi.com/pricing); matches [Checkout Page](https://checkoutpage.com/blog/kajabi-pricing) and [Ruzuku](https://ruzuku.com/compare/kajabi-pricing), both third parties) | **Correction.** The 12-01 row left this fee out |
| Kajabi | cards 2.9–2.7% + 30¢, +0.7% on subscriptions | Same, plus **+1.5% on cards issued outside your country**. The 0.7% applies to every payment in a series, the first one included ([help, dated Oct 20 2026](https://help.kajabi.com/en/articles/17174624-kajabi-payments-fees-united-states)) | Detail added (international surcharge) |
| Kajabi | Trustpilot 3.3 from 2,349 | **3.2 from 2,352** ([Trustpilot](https://www.trustpilot.com/review/kajabi.com)) | Down 0.1 |
| Kajabi | (not in MARKET.md) | AI credits: 0 / 500 / 1,000 a month by plan. Kajabi Cofounder and Kajabi MCP on every plan. "Expert Agents" marked coming soon ([pricing](https://kajabi.com/pricing)) | New |
| Skool | $9 (10% + 30¢) / $99 (2.9% + 30¢; 3.9% above $899) | Same. Hobby is 10% + 30¢. Pro is 2.9% + 30¢ up to $899 and 3.9% + 30¢ above $900. USD only, $100k cap per charge, FAQ updated Nov 4 2026 ([FAQ](https://help.skool.com/article/86-payments-faq), [pricing](https://www.skool.com/pricing)) | No change |
| Skool | Trustpilot 1.5 from 61 | **1.5 from 62** ([Trustpilot](https://www.trustpilot.com/review/skool.com)) | +1 review |
| Substack | free; 10% + Stripe; custom domain $50 | Same. 10% platform fee ([FAQ](https://faq.substack.com/p/how-do-paid-subscriptions-on-substack)). The $50 domain fee is one-off, per publication ([Substack](https://on.substack.com/p/new-add-a-custom-domain-to-your-substack)) | No change. Substack's FAQ still quotes Stripe's recurring fee as 0.5% (2022 text), while Stripe Billing is 0.7% ([Stripe](https://stripe.com/billing/pricing)) |
| Substack | iOS in-app purchase is mandatory | Confirmed, FAQ updated Aug 2026. Substack raises the iOS price to cover Apple's 30% / 15% by default (creators can turn this off) and takes its 10% on the web price ([IAP FAQ](https://on.substack.com/p/in-app-payments-iap-faq)) | No change. Detail added |
| Substack | export: "subscribers with Stripe IDs" | Ghost's guide says to export posts plus free and paid subscriber CSVs, and to connect **the same Stripe account**. It doesn't say the CSVs carry Stripe IDs ([Ghost docs](https://docs.ghost.org/migration/substack/)). Substack's own export help lists posts, subscribers and stats only ([Substack support](https://support.substack.com/hc/en-us/articles/360037466012-Getting-started-as-a-Substack-writer)) | "With Stripe IDs" is now **(unconfirmed)** |
| Substack | Trustpilot 1.4 from 191 | **1.4 from 191** ([Trustpilot](https://www.trustpilot.com/review/substack.com)) | No change |
| Circle | $89 (2%) / $199 (1%) / $419 (1%) / Plus custom (0.5%); Email Hub from $19 | Same. Email Hub costs $0 up to 100 contacts, $19 for 101–1,000 and $439 at 100k. It's included at 10k contacts on Plus ([pricing](https://circle.so/_llms/pricing.md)) | No change. Free email tier added |
| Circle | "whether the creator owns the Stripe account is unconfirmed" | You create the Stripe account with your own details and bank. **To disconnect it you must first cancel every active member subscription**, and only support can do the disconnect ([help](https://help.circle.so/p/payments/paywall-setup/connect-a-stripe-account-for-paywalls)). The account type (Standard or Express) is still **(unconfirmed)** | Partly answered |
| Circle | "posts unconfirmed" (export) | A competitor's migration guide says Circle exports members, spaces, posts and comments as CSV ([Heartbeat](https://help.heartbeat.chat/hc/en-us/articles/48990863547537-How-to-import-your-community-from-Circle)). Circle's own docs don't confirm it | Still **(unconfirmed)** from Circle |
| Circle | Trustpilot 4.2 from 154 | **4.2 from 155** ([Trustpilot](https://www.trustpilot.com/review/circle.so)) | +1 review |
| Circle | (not in MARKET.md) | Circle MCP on Business and above. AI agents on Business and above. AI credits 2,500 / 2,500 / 5,000 a month, extras $10 per 1,000 ([pricing](https://circle.so/_llms/pricing.md)) | New |

### A1. Kajabi: new rows

**Where Kajabi genuinely wins**

| Row | Fact |
| --- | --- |
| Nothing to deploy or maintain | Website, unlimited landing pages, unlimited funnels and unlimited marketing emails are all in the plan. 14-day trial, 30-day money-back guarantee ([pricing](https://kajabi.com/pricing)) |
| Members get a phone app on every plan | The Kajabi customer app (iPhone and Android) comes with every plan. A branded App Store app comes with Pro ([pricing](https://kajabi.com/pricing)) |
| Video transcripts and translations included | Every video on every plan gets them ([pricing](https://kajabi.com/pricing)) |
| AI assistant and MCP built in | Cofounder interviews you, builds a 3–6 step plan and drafts outlines, emails and sales pages ([help](https://help.kajabi.com/articles/cofounder/cofounder-overview)). Kajabi MCP comes with every plan ([help](https://help.kajabi.com/articles/api-integrations/connect-kajabi-to-claude-or-chatgpt)) |
| Coaching and direct contact | Coaching products, plus Backstage (voice notes, direct messages, custom learning paths) on all plans ([pricing](https://kajabi.com/pricing)) |

**If you leave Kajabi**
- **Content:** your sites go offline and customers lose access to courses, the app included. Custom domains are removed within 7 days. If Kajabi ran your nameservers, it deletes all DNS records, MX included, which can break your email ([help](https://help.kajabi.com/articles/account-settings/billing/cancel-your-kajabi-account)). After 90 days a reactivated account doesn't get its sites back (same page). Courses only move to another Kajabi site ([Ruzuku](https://www.ruzuku.com/learn/articles/switching-from-kajabi), third party).
- **Members:** contacts export as a CSV, capped at your plan's contact limit ([help](https://help.kajabi.com/articles/contacts/manage-your-contacts/how-to-export-your-contacts)). Subscriptions export through support (same search result).
- **Payments:** cancelling **doesn't cancel customer subscriptions or payment plans**. You must cancel them yourself or customers keep paying for content they can't open ([help](https://help.kajabi.com/articles/account-settings/billing/cancel-your-kajabi-account)). Kajabi documents moving Stripe subscriptions *into* Kajabi Payments (1–3 weeks) ([help](https://help.kajabi.com/en/articles/17174633-migrate-stripe-subscriptions-payment-plans-to-kajabi-payments)), but nothing for moving them out. Whether Kajabi releases card data is **(unconfirmed)**.

**AI and agent features shipped**
- **Kajabi MCP**, server at mcp.kajabi.com/mcp. It lists, drafts and edits courses, offers, pages, posts, broadcasts, sequences and themes, and drafts automations without publishing them. It won't act for customers, take payments, send email blasts or change account settings. Included on all plans "currently" ([help](https://help.kajabi.com/articles/api-integrations/connect-kajabi-to-claude-or-chatgpt)). Announced with Cofounder, Expert Agents, Amplify and Backstage, in an article dated **June 1 2026** ([NetInfluencer](https://www.netinfluencer.com/?p=47314)).
- **Cofounder:** an AI business assistant that drafts plans, courses and copy. It can't make images or publish pages, offers or automations ([help](https://help.kajabi.com/articles/cofounder/cofounder-overview)).
- **Expert Agents:** "coming soon" ([pricing](https://kajabi.com/pricing)).

**Recent complaints** (Trustpilot 3.2 from 2,352): charges after cancelling (Sep 23 to Dec 1 2026), lockouts and slow support (Oct 3 to Dec 1 2026), and a "complicated, buggy, slow" platform (Sep 2 2026) ([Trustpilot](https://www.trustpilot.com/review/kajabi.com)).

### A2. Skool: new rows

**Where Skool genuinely wins**

| Row | Fact |
| --- | --- |
| A built-in audience | Discovery lists groups that pass member, post and activity thresholds and ranks them by growth, engagement and retention. A human reviews the rankings. Taking payments off Skool is penalised ([help, Jun 23 2026](https://help.skool.com/article/153-discovery-faqs)) |
| Tax handled for you | Skool is merchant of record and collects and remits VAT and sales tax ([FAQ, Nov 4 2026](https://help.skool.com/article/86-payments-faq)) |
| Live calls with no extra tool | Admins go live in the app or browser and record calls. Recordings must be downloaded within 14 days ([help, Nov 11 2026](https://help.skool.com/article/210-how-to-go-live-on-skool)) |
| One flat price | $99 covers unlimited members, courses, videos and live calls, plus custom URL and affiliates ([pricing](https://www.skool.com/pricing)) |
| Fixed, simple gamification | Points and levels are built in and owners can't change them ([help](https://help.skool.com/article/31-points-and-leveling), already in MARKET.md) |

**If you leave Skool**
- **Members:** the Members → Export file may hold only answers to membership questions, not emails, so check it or ask support ([Ruzuku, updated Nov 2026](https://www.ruzuku.com/learn/articles/how-to-cancel-skool), third party).
- **Content:** after the paid period the group is archived and stays read-only. Skool documents no export for posts, comments or uploaded videos (same source).
- **Payments:** Skool holds the billing on its own Stripe, so creators can't bring their own account ([FAQ](https://help.skool.com/article/86-payments-faq)). Cancelling the group isn't documented to cancel member subscriptions. Archived groups get no payout, so collect it first ([Ruzuku](https://www.ruzuku.com/learn/articles/how-to-cancel-skool)).

**AI and agent features shipped:** we found nothing from Skool itself **(unconfirmed)**. A member-run news group reports a new Discovery search and keywords in May 2026 ([Skool News, unofficial](https://www.skool.com/explore-3828/skool-news-broadcast-notes-5-may-2026)).

**Recent complaints** (Trustpilot 1.5 from 62): cancelling is hard (Apr 11, Apr 16 and Oct 26 2026), refunds and emails go unanswered (Aug 25, Sep 16 and Oct 29 2026), and reviewers call it a scam (Apr 28 to Nov 19 2026) ([Trustpilot](https://www.trustpilot.com/review/skool.com)).

### A3. Substack: new rows

**Where Substack genuinely wins**

| Row | Fact |
| --- | --- |
| Free until you earn | No monthly fee. The 10% applies only to paid subscriptions ([FAQ](https://faq.substack.com/p/how-do-paid-subscriptions-on-substack)) |
| The network brings readers | Substack says it added about 32 million free and nearly 500,000 paid subscriptions in the three months before an Oct 2025 event, mostly through Notes and the app. These are company figures ([Blog Herald, May 27 2026](https://blogherald.com/blog-platforms-tools/n-substack-reported-32-million-new-subscribers-from-inside-the-app-in-three-months-most-bloggers-are-missing-what-that-means/)) |
| Inbox placement | 93.1% of tracked Substack mail landed in Gmail Primary and 0.3% in spam ([EmailToolTester, Aug 26 2026](https://www.emailtooltester.com/en/blog/substack-email-deliverability/)) |
| In-app purchase on iOS | Readers can subscribe inside the iOS app. Substack raises the price to cover Apple's fee, so the writer's payout stays about the same ([IAP FAQ](https://on.substack.com/p/in-app-payments-iap-faq)) |
| Social features built in | Notes, chat, live video, recommendations, referrals and segments (already in MARKET.md, [AlternativeTo, Aug 2026](https://alternativeto.net/news/2026/8/substack-unveils-creator-match-audience-specific-content-global-reply-rules-and-more/)) |

**If you leave Substack**
- **Content:** Settings → Exports gives you posts, the subscriber list and stats ([Substack support](https://support.substack.com/hc/en-us/articles/360037466012-Getting-started-as-a-Substack-writer)). Followers, Notes and comments aren't documented as exportable **(unconfirmed)**.
- **Members and payments:** web subscriptions move with their billing. iOS subscribers move as email addresses only, because Apple doesn't transfer billing, so they have to resubscribe ([IAP FAQ](https://on.substack.com/p/in-app-payments-iap-faq)).
- **The fee follows you:** Ghost's guide warns that Substack **keeps taking its 10% on existing paid subscriptions** after you move, and sends writers to Ghost's concierge to get it removed ([Ghost docs](https://docs.ghost.org/migration/substack/)). Mail goes out from substack.com even with a custom domain, so the sender reputation stays with Substack ([EmailToolTester](https://www.emailtooltester.com/en/blog/substack-email-deliverability/)).

**AI and agent features shipped**
- **AI detection** with Pangram (July 2026). Readers can scan posts, notes and comments. Writers can scan drafts and add a voluntary AI note ([Axios, Jul 23 2026](https://www.axios.com/2026/07/23/substack-subscribers-ai-generated-content-pangram); [NPR, Aug 12 2026](https://www.npr.org/2026/08/12/nx-s1-5919251/substacks-new-ai-detection-feature-has-divided-its-community)).
- No MCP server or writing agent found **(unconfirmed)**.

**Recent complaints** (Trustpilot 1.4 from 191): renewals and charges after cancelling (Jan 10, Aug 19 and Sep 5 2026), a chatbot with no human behind it (Jan 11, Sep 7 and Oct 26 2026), and harassment and unwanted email (Jan 27 to Sep 17 2026) ([Trustpilot](https://www.trustpilot.com/review/substack.com)).

### A4. Circle: new rows

**Where Circle genuinely wins**

| Row | Fact |
| --- | --- |
| Live events | Breakout rooms of up to 10 groups (rolled out from late Sep 2026), live reactions, a redesigned mobile live room ([Sep release](https://circle.so/product-updates/september-2026-release)), plus searchable transcripts and recurring-event RSVPs ([Aug release, Aug 20 2026](https://circle.so/product-updates/august-2026-release)) |
| AI throughout the product | Circle AI drafts a community from a description and sends daily briefs. The AI page builder is free for all customers ([Eclipse](https://circle.so/eclipse-release); [Aug release](https://circle.so/product-updates/august-2026-release)). AI agents trained on your content answer members on Business and above ([pricing](https://circle.so/_llms/pricing.md)) |
| A marketplace that sends members | Discover 2.0 matches members to communities by their stated goals, behind one opt-in switch ([Eclipse](https://circle.so/eclipse-release)) |
| Apps on every plan | iOS, Android and desktop apps from Professional up. Branded iOS and Android apps on Plus ([pricing](https://circle.so/_llms/pricing.md)) |
| Revenue measurement | GA4 and Meta purchase events since Oct 22 2026 ([release](https://circle.so/product-updates/october-2026-release), already in MARKET.md). Redesigned paywall revenue analytics with more accurate MRR and ARR ([Sep release](https://circle.so/product-updates/september-2026-release)) |
| Done-for-you option | Circle Studios: Circle's own team designs, builds and runs programmes for large creators ([Eclipse](https://circle.so/eclipse-release)) |

**If you leave Circle**
- **Payments:** Circle connects to a Stripe account you create. Before you disconnect it you must cancel all active member subscriptions and payment plans, and support does the disconnect ([help](https://help.circle.so/p/payments/paywall-setup/connect-a-stripe-account-for-paywalls)). A third-party review says cancelling your Circle plan doesn't cancel member subscriptions either ([CartMango](https://cartmango.com/circle-so-review/), third party).
- **Members and content:** a members CSV (MARKET.md). Posts, spaces and comments as CSV per a competitor's guide ([Heartbeat](https://help.heartbeat.chat/hc/en-us/articles/48990863547537-How-to-import-your-community-from-Circle)). Circle's own docs don't confirm this **(unconfirmed)**. The Admin and Data APIs exist ([api.circle.so](https://api.circle.so/)).

**AI and agent features shipped**
- **Circle MCP**, **Apr 16 2026**. Admins query live data and act (invite members, create spaces) from Claude, ChatGPT or Gemini. Business plans and above. Free until Apr 30, then each call counts against Admin API limits from May 1 ([April release](https://circle.so/product-updates/april-2026-release)). Expanded in Sept 2026 ([Sep release](https://circle.so/product-updates/september-2026-release)).
- **AI agents with member context** and an agents analytics dashboard, on Plus (April 2026, same release).
- **Circle Eclipse**, rollout from **Jun 16 2026**: Circle AI, Inbox, a new course builder, Discover 2.0 and Studios ([Eclipse](https://circle.so/eclipse-release)). The default for all customers from Oct 1 2026 ([Sep release](https://circle.so/product-updates/september-2026-release)).
- **AI website builder**, **Aug 20 2026**, all customers ([Aug release](https://circle.so/product-updates/august-2026-release)).

---

## Part B: new research

### B1. Ghost

#### 1. Pricing

Ghost(Pro) prices come from the price table in Ghost's own pricing script ([ghost.org/js/pricing.min.js](https://ghost.org/js/pricing.min.js), loaded by [ghost.org/pricing](https://ghost.org/pricing/)). Monthly figures on yearly billing are the yearly price divided by 12.

| Members up to | Starter | Publisher (yearly / monthly) | Business (yearly / monthly) |
| --- | --- | --- | --- |
| 1,000 | $15 / $18 (no paid subscriptions) | $29 / $35 | $199 / $239 |
| 2,500 | not available | $46 / $55 | $199 / $239 |
| 5,000 | not available | $63 / $75 | $199 / $239 |
| 10,000 | not available | $88 / $105 | $199 / $239 |
| 25,000 | not available | $141 / $169 | $266 / $319 |
| 50,000 | not available | $208 / $249 | $333 / $399 |
| 100,000 | not available | $274 / $329 | $399 / $479 |
| over 100,000 | Custom, through Ghost's team | | |

- **Fees:** Ghost takes **0%** of revenue, and you pay only Stripe's fees ([help](https://ghost.org/help/are-there-really-no-transaction-fees)).
- **Plan limits** ([pricing](https://ghost.org/pricing/)): staff users 1 / 3 / 15; newsletters 1 / 3 / 10; premium tiers 0 / 3 / 10; Admin API, webhooks and Zapier on Publisher and up; custom SSL +$50/mo on Business only.
- **Members** are any free or paid accounts, and Ghost asks you to upgrade as the count grows ([pricing](https://ghost.org/pricing/)).
- **Newsletters:** unlimited sends on every plan ([pricing](https://ghost.org/pricing/)).
- **Domain:** every Ghost(Pro) site gets a free .link domain for the first year ([pricing](https://ghost.org/pricing/)).
- **Self-hosting:** free software. Ghost puts the base hosting cost at about $10/mo plus your own email delivery from $15/mo ([docs](https://docs.ghost.org/hosting)).
- **Display glitch:** the HTML served before the script runs shows Starter at "$18 billed yearly". The script corrects it to $15 yearly or $18 monthly, which matches [Orb's Sep 18 2026 capture](https://www.withorb.com/pricing-atlas/ghost).

#### 2. What you own vs rent

| You own | You rent (on Ghost(Pro)) |
| --- | --- |
| The code: Ghost is MIT-licensed and on GitHub ([GitHub API](https://api.github.com/repos/TryGhost/Ghost)) | Hosting, CDN, backups, updates and newsletter delivery ([docs](https://docs.ghost.org/hosting)) |
| Payments: your site connects to **your own Stripe account** ([help](https://ghost.org/help/are-there-really-no-transaction-fees)), and billing data lives there ([docs](https://docs.ghost.org/members)) | The social web service: free for self-hosters up to 2,000 followers, 2,000 following and 100 interactions a day. Above that you self-host it with Docker Compose ([docs](https://docs.ghost.org/hosting)) |
| Members: the CSV export includes `stripe_customer_id`. The content JSON covers posts, pages, tags, tiers and settings ([help](https://ghost.org/help/exports)) | On Ghost(Pro) there's no SSH, database access or core changes. Those need self-hosting ([docs](https://docs.ghost.org/hosting)) |
| The company can't be sold: Ghost is a non-profit foundation ([about](https://ghost.org/about/)) | |

#### 3. Roadmap and lock-in facts, last two years

| Date | Fact |
| --- | --- |
| 2025-07-29 | New Ghost(Pro) prices: Starter $15 (one user says it was $9 before), Publisher $29, Business $199. Starter lost paid tiers and went from 3 newsletters to 1. Staff say existing customers are grandfathered ([forum](https://forum.ghost.org/t/updated-ghost-pro-pricing-july-2025-15-mo-starter-29-mo-publisher-199-mo-business/59090)) |
| 2025-07-15 | A forum thread calls Ghost a "lock-in" platform. One reply says Stripe is the only payment option ([forum](https://forum.ghost.org/t/ghost-cms-a-big-time-nasty-lock-in-publishing-platform/58705)) |
| 2025-08-04/05 | Ghost 6.0: social web (follow and reply from Bluesky, Threads, Mastodon, Flipboard and others) and native analytics ([announcement](https://announcements.ghost.org/ghost-6-0/); [TechCrunch, Aug 5 2025](https://techcrunch.com/2025/08/05/substack-rival-ghost-connects-to-the-open-social-web-with-its-latest-public-release)). Ghost says its publishers have earned over $100M ([announcement](https://announcements.ghost.org/ghost-6-0/)) |
| 2026-03 | A forum thread says Mailgun being the only newsletter option is "a major hurdle" for self-hosters ([forum](https://forum.ghost.org/t/having-only-mailgun-integration-for-newsletter-is-a-major-hurdle-for-self-hosting/62170/15)). Ghost's docs confirm that Mailgun is the only supported bulk provider ([docs](https://docs.ghost.org/faq/mailgun-newsletters)) |
| 2026-03-19 | Developer beta of `ghst`, Ghost's CLI ([forum](https://forum.ghost.org/t/developer-beta-ghst-cli/62228)) |
| 2026-08-07 to 2026-12-01 | Newsletter and member features shipped: email-sequence analytics (Aug 7), gift subscriptions (Aug 27), automation analytics (Oct 7), welcome sequences per tier (Oct 15), Stripe Checkout branding (Oct 21), lifecycle triggers (Nov 4), custom fields (Nov 10), shipping addresses for paid tiers (Nov 17), comment analytics (Dec 1) ([changelog](https://ghost.org/changelog/); [shipping addresses](https://ghost.org/changelog/shipping-addresses/)) |
| today | Business: 30,086 active customers and an annual run rate of $11.1M, as published by Ghost ([about](https://ghost.org/about/)) |

#### 4. Where Ghost genuinely wins

| Row | Fact |
| --- | --- |
| Newsletter delivery handled | Ghost(Pro) includes unlimited newsletter sends on every plan ([pricing](https://ghost.org/pricing/)). On the starter the buyer brings an email provider ("plus hosting and email", MARKET.md pricing table) |
| Social web reach | Readers on Bluesky, Threads, Mastodon and Flipboard can follow and reply, on all plans and self-hosted installs alike ([announcement](https://announcements.ghost.org/ghost-6-0/); [TechCrunch](https://techcrunch.com/2025/08/05/substack-rival-ghost-connects-to-the-open-social-web-with-its-latest-public-release)) |
| Cheapest managed 0% option at small scale | $29/mo on yearly billing for 1,000 members, with paid tiers, managed hosting, a CDN, backups and 24/7 on-call ([pricing script](https://ghost.org/js/pricing.min.js); [docs](https://docs.ghost.org/hosting)) |
| Migration path from Substack and others | A built-in Substack importer that reattaches paid subscribers through the same Stripe account ([docs](https://docs.ghost.org/migration/substack/)). Guides for beehiiv, Buttondown, Gumroad and more ([docs](https://docs.ghost.org/migration/beehiiv)) |
| Trust that it lasts | A non-profit founded in 2013 that "can never be bought or sold" ([about](https://ghost.org/about/)). MIT-licensed code ([GitHub API](https://api.github.com/repos/TryGhost/Ghost)) |
| Mature membership tooling | Tiers, offers, gift subscriptions, welcome sequences per tier, lifecycle automations and native analytics ([changelog](https://ghost.org/changelog/); [pricing](https://ghost.org/pricing/)) |

**What Ghost lacks (for the starter's rows)**
- **One-off sales and courses:** "not natively supported". Ghost points to Gumroad or Shopify ([help](https://ghost.org/help/selling-courses/)).
- **Payment choice:** Stripe only ([pricing](https://ghost.org/pricing/) lists only Stripe; forum reply in [lock-in thread](https://forum.ghost.org/t/ghost-cms-a-big-time-nasty-lock-in-publishing-platform/58705)).
- **Community beyond comments:** the feature table lists post comments and no forum or chat space **(unconfirmed that none is planned)** ([pricing](https://ghost.org/pricing/)).
- **Design changes:** reviewers say themes and advanced features need code ([Capterra](https://www.capterra.com/p/151947/Ghost/reviews/)).
- **Self-hosted email:** Mailgun is the only bulk provider ([docs](https://docs.ghost.org/faq/mailgun-newsletters)).
- **A/B tests, affiliates, a store:** we found none in Ghost's feature table or changelog **(unconfirmed)**.

#### 5. AI and agent features
- **`ghst` CLI with an MCP mode** (`ghst mcp stdio` or `http`). Its tools cover posts, pages, tags, members, comments, settings, the social web and stats. The README warns it is pre-1.0 and "not yet stable" ([GitHub](https://github.com/tryghost/ghst)). Developer beta dated Mar 19 2026 ([forum](https://forum.ghost.org/t/developer-beta-ghst-cli/62228)).
- **No MCP endpoint in Ghost core:** a first-party one has been proposed but not shipped ([forum proposal](https://forum.ghost.org/t/proposal-first-party-mcp-model-context-protocol-server-for-the-admin-api/62774)). Several community MCP servers wrap the Admin API ([mcpservers.org](https://mcpservers.org/ja/servers/MFYDev/ghost-mcp)).
- No AI writing or AI support features appear in the 2026 changelog entries we read ([changelog](https://ghost.org/changelog/)) **(unconfirmed for earlier pages)**.

#### 6. Reputation
- **Trustpilot: 2.2 from 18 reviews**, read 2026-12-03. The sample is too small to weigh much ([Trustpilot](https://www.trustpilot.com/review/ghost.org)).
- **Recurring complaints:**
  1. Support feels canned or absent (Jan 20 and Apr 20 2026) ([Trustpilot](https://www.trustpilot.com/review/ghost.org)).
  2. Price rises and features moved to higher plans: Starter went from $9 to $15 and lost paid tiers, which one user called a 40% rise (Jul 29 to Nov 15 2025) ([forum](https://forum.ghost.org/t/updated-ghost-pro-pricing-july-2025-15-mo-starter-29-mo-publisher-199-mo-business/59090)). Billing and refund disputes (Jan 1 and Oct 11 2026) ([Trustpilot](https://www.trustpilot.com/review/ghost.org)).
  3. Self-hosting friction: newsletters need Mailgun ([forum, Mar 2026](https://forum.ghost.org/t/having-only-mailgun-integration-for-newsletter-is-a-major-hurdle-for-self-hosting/62170/15)), and the full social web needs the Docker preview install ([docs](https://docs.ghost.org/hosting)).
- **Review sites:** 40 reviews on G2 and 53 on Capterra, per a search summary; scores weren't read today **(unconfirmed)** ([Capterra](https://www.capterra.com/p/151947/Ghost/reviews/)).

#### 7. Switching from Ghost to a code-first platform
- **Members:** the CSV has email, name, labels, complimentary plan and `stripe_customer_id` ([help](https://ghost.org/help/exports)). Because the Stripe account is yours, paid members keep their subscriptions in the same account. The new platform has to adopt those subscriptions rather than rebill them.
- **Content:** a JSON export of posts, pages, tags, tiers and settings. It leaves out email analytics, engagement data and comments ([help](https://ghost.org/help/exports)).
- **Social web followers:** whether they move to a new domain is **(unconfirmed)**.
- **What the starter has to beat:** Ghost's bundled newsletter sending and its social web reach. What it can offer that Ghost doesn't: one-off products, courses, community, A/B tests and affiliates in one codebase, on payments the buyer already owns.

---

### B2. Lovable

#### 1. Pricing

The plans and credit tiers below are from the docs ([subscription plans](https://docs.lovable.dev/introduction/subscription-plans)). Annual billing gives two months free.

| Credits a month | Pro, monthly / annual per month | Business, monthly / annual per month |
| --- | --- | --- |
| 100 | $25 / $21 | $50 / $42 |
| 200 | $50 / $42 | $100 / $84 |
| 400 | $100 / $84 | $200 / $167 |
| 800 | $200 / $167 | $400 / $334 |
| 2,000 | $480 / $400 | $960 / $800 |
| 5,000 | $1,125 / $938 | $2,250 / $1,875 |
| 10,000 | $2,250 / $1,875 | $4,300 / $3,584 |

- **Free:** 5 build credits a day, capped at 30 a month. Every plan gets monthly grants of 20 Cloud, 4 AI and 1 connector credits, and Lovable calls these grants temporary ([plans and credits](https://docs.lovable.dev/introduction/plans-and-credits)).
- **One credit balance since Jun 18 2026:** building, Cloud hosting and running, and AI features inside your app all draw from it ([changelog](https://docs.lovable.dev/changelog)). Old dollar balances converted at $0.25 a credit on Pro and $0.50 on Business ([plans and credits](https://docs.lovable.dev/introduction/plans-and-credits)).
- **Example costs:** a Plan-mode message is 1 credit. A colour change is about 0.5, adding auth about 1.2, and a landing page with images 1.7–2.0 ([pricing FAQ](https://lovable.dev/pricing); [credits and usage](https://docs.lovable.dev/introduction/credits-and-usage)).
- **Expiry:** monthly credits expire 2 months after issue. Top-ups last 12 months. Credits aren't refundable ([pricing FAQ](https://lovable.dev/pricing)).
- **When credits run out:** building stops, AI features in live apps stop, and **apps on Lovable Cloud pause** ([credits and usage](https://docs.lovable.dev/introduction/credits-and-usage)).
- **Hosting** a published app is free. Cloud database, compute and storage are charged by usage ([credits and usage](https://docs.lovable.dev/introduction/credits-and-usage)).

#### 2. What you own vs rent

| You own | You rent |
| --- | --- |
| Code and output: the Terms say you own your Customer Data, code included, and the AI output generated for you ([Terms, updated Aug 28 2026](https://lovable.dev/terms)) | Lovable keeps a worldwide, perpetual, royalty-free licence to use your Customer Data for its business, and may train on it unless you opt out ([Terms](https://lovable.dev/terms)). Business and Enterprise are excluded from training by default ([plans](https://docs.lovable.dev/introduction/subscription-plans)) |
| The repo: Git sync on every plan (GitHub, GitLab, Bitbucket). The repo is created in your account, private by default, and two-way synced on one branch ([plans](https://docs.lovable.dev/introduction/subscription-plans); [GitHub docs](https://docs.lovable.dev/integrations/github)) | Editing and downloading code need Pro or above ([plans](https://docs.lovable.dev/introduction/subscription-plans)) |
| A Stripe account you can "claim" when Lovable created it for you ([payments](https://docs.lovable.dev/features/payments)) | Backend: Lovable Cloud runs on Supabase underneath, managed by Lovable ([Cloud docs](https://docs.lovable.dev/features/cloud); [Supabase blog](https://supabase.com/blog/lovable-cloud-launch)). Hosting is on lovable.app, and custom domains need Pro ([plans](https://docs.lovable.dev/introduction/subscription-plans)) |
| | Built-in payments: Lovable "creates and manages" the Paddle or Stripe account. Paddle is always merchant of record, at 5% + 50¢ (a flat 10% under $10) ([payments](https://docs.lovable.dev/features/payments)) |

#### 3. Roadmap and lock-in facts, last two years

| Date | Fact |
| --- | --- |
| 2025-03-20 → 2025-05-29 | Researchers find missing or loose row-level security in generated apps: 303 endpoints across 170 of 1,645 projects. Filed as CVE-2025-48757, CVSS 9.3 ([NVD](https://nvd.nist.gov/vuln/detail/CVE-2025-48757); [Superblocks](https://www.superblocks.com/blog/lovable-rls-breach); [Cybersecurity News, Jun 10 2025](https://cybersecuritynews.com/lovable-security-vulnerability/)) |
| 2025-04-25 | Lovable 2.0 ([changelog](https://docs.lovable.dev/changelog)) |
| 2025-08-11 | Agent Mode becomes the default. Business plan launched ([changelog](https://docs.lovable.dev/changelog)) |
| 2025-09-29 | Lovable Cloud and Lovable AI launch ([blog](https://lovable.dev/blog/introducing-lovable-cloud-and-ai)). Moving from your own Supabase *into* Cloud isn't supported ([Cloud docs](https://docs.lovable.dev/features/cloud)) |
| 2025-11-05 | Shopify integration ([changelog](https://docs.lovable.dev/changelog)) |
| 2025-12 | $330M Series B at a $6.6B valuation ([TechRepublic](https://www.techrepublic.com/article/news-lovable-400m-funding-13-3b-valuation/)) |
| 2026-04-24 | Built-in payments (Paddle or Stripe, with Lovable creating the accounts). Paid plans only ([changelog](https://docs.lovable.dev/changelog)) |
| 2026-05-18 / 06-03 | Lovable MCP server: research preview on Pro and Business, then **all plans** ([changelog](https://docs.lovable.dev/changelog)) |
| 2026-06-18 | One credit balance: Cloud and AI usage now consume credits ([changelog](https://docs.lovable.dev/changelog)) |
| 2026-07-03 | Export a Cloud database as an SQL dump (up to 5 GB, once a day per project; storage files downloaded separately) ([changelog](https://docs.lovable.dev/changelog)) |
| 2026-08-12 | $400M Series C at $13.3B ([Sifted](https://sifted.eu/articles/lovable-raises-e400m-series-c/)). Run-rate revenue about $600M by Sep 2026, per estimates ([Sacra](https://www.sacra.com/c/lovable)) |
| 2026-11 | More payment connectors: Mollie, PayPal, Paystack, Square, Asaas. A free first-year domain on upgrade (not .com). A check-in before credits run out (Dec 2) ([changelog](https://docs.lovable.dev/changelog)) |

#### 4. Where Lovable genuinely wins

| Row | Fact |
| --- | --- |
| Idea to running app with no setup | Describe the app in chat and Lovable builds the frontend, backend, auth and storage, then hosts it free ([Cloud docs](https://docs.lovable.dev/features/cloud); [credits and usage](https://docs.lovable.dev/introduction/credits-and-usage)) |
| Low entry price | $25/mo for 100 credits. Free plan with 5 credits a day ([plans](https://docs.lovable.dev/introduction/subscription-plans)) |
| Payments without a Stripe setup | Lovable creates the Paddle or Stripe account and wires up webhooks and subscription data. Paddle handles tax as merchant of record ([payments](https://docs.lovable.dev/features/payments); [changelog Apr 24 2026](https://docs.lovable.dev/changelog)) |
| Security tooling built in | Security view with checks before publishing, fixing from chat, dependency review, an SBOM, and Aikido pen testing on all plans ([changelog](https://docs.lovable.dev/changelog)) |
| Huge connector catalogue | Google Workspace, Microsoft 365, HubSpot, Shopify, Snowflake, Resend and many more, plus custom MCP servers on all plans ([changelog](https://docs.lovable.dev/changelog)) |
| Enterprise controls | SSO, groups and SCIM, audit logs, EU inference ([plans](https://docs.lovable.dev/introduction/subscription-plans); [changelog](https://docs.lovable.dev/changelog)) |

**Weak spots for a running business**
- **Payments admin:** the Payments view is read-only. Refunds, cancellations and webhooks happen in the Stripe or Paddle dashboard. Disconnecting doesn't cancel subscriptions ([Stripe docs](https://docs.lovable.dev/integrations/stripe); [payments](https://docs.lovable.dev/features/payments)). Switching provider doesn't move products, prices or subscriptions ([payments](https://docs.lovable.dev/features/payments)).
- **Admin panel:** none ships ready-made. You prompt one into existence **(unconfirmed: no vendor page says either way)**.
- **Editing by non-developers:** inline text edits are free up to 100 per account plus a workspace limit. Other visual changes cost credits like any build message ([design docs](https://docs.lovable.dev/features/design)). Testing payments in preview with a live key charges real money ([Stripe docs](https://docs.lovable.dev/integrations/stripe)).
- **Reliability as projects grow:** reviewers report regressions as the app gets more connected and the model loses sight of the whole codebase ([Brilworks](https://www.brilworks.com/blog/lovable-dev-limitations/); [Low/Code](https://www.lowcode.agency/blog/lovable-limitations); [Azumo](https://azumo.com/artificial-intelligence/ai-insights/lovable-ai-limitations-benefits)), all third parties.
- **Hosting tied to the credit balance:** Cloud apps pause when credits run out ([credits and usage](https://docs.lovable.dev/introduction/credits-and-usage)).
- **Takedowns:** reviewers report sites taken offline without warning (Oct 31, Nov 7 and Nov 12 2026) ([Trustpilot 1★](https://www.trustpilot.com/review/lovable.dev?stars=1)).

#### 5. AI and agent features
- Lovable is itself an AI agent. Agent Mode has been the default since Aug 11 2025 ([changelog](https://docs.lovable.dev/changelog)). Current models include Claude Opus 4.7 (Apr 2026) ([changelog](https://docs.lovable.dev/changelog)).
- **Lovable MCP server** at mcp.lovable.dev, on **all plans since Jun 3 2026**. External agents (Claude Code, ChatGPT, Cursor) can create and deploy projects, prompt the Lovable agent, read files and diffs, query the database and read analytics ([MCP docs](https://docs.lovable.dev/integrations/lovable-mcp-server); [changelog](https://docs.lovable.dev/changelog)).
- **Custom MCP servers as chat connectors** on all plans since May 25 2026 ([changelog](https://docs.lovable.dev/changelog)).
- Workspace skills, a mobile app (May 2026) and a desktop app with local MCP (Apr 2026) ([changelog](https://docs.lovable.dev/changelog)).
- **Lovable AI** for features inside your app, billed by tokens per model ([credits and usage](https://docs.lovable.dev/introduction/credits-and-usage)).

#### 6. Reputation
- **Trustpilot: 4.2 from 2,040 reviews**, read 2026-12-03 ([Trustpilot](https://www.trustpilot.com/review/lovable.dev)).
- **Recurring complaints:**
  1. Unclear credit use, and credits spent on fixing the AI's own mistakes (Oct 10, Nov 19, Nov 24 and Nov 29 2026) ([Trustpilot](https://www.trustpilot.com/review/lovable.dev); [1★ reviews](https://www.trustpilot.com/review/lovable.dev?stars=1)).
  2. Support that starts with a bot and replies slowly (Oct 27, Oct 30 and Nov 12 2026) ([1★ reviews](https://www.trustpilot.com/review/lovable.dev?stars=1)).
  3. Sites taken down and lost access, plus refunds refused (Oct 31 to Nov 7 2026) ([1★ reviews](https://www.trustpilot.com/review/lovable.dev?stars=1)).
- **Security history:** the 2025 row-level-security CVE (section 3). Lovable published no full post-mortem, per [Superblocks](https://www.superblocks.com/blog/lovable-rls-breach) (third party).

#### 7. Switching from Lovable to a code-first platform
- **Code:** already in your Git repo through two-way sync. Disconnecting leaves the repo with full history ([GitHub docs](https://docs.lovable.dev/integrations/github)). Projects are React + Vite or TanStack Start ([changelog](https://docs.lovable.dev/changelog)), so the frontend is portable. The starter also uses TanStack Router (AGENTS.md).
- **Data:** SQL dump of the Cloud database (up to 5 GB, once a day), with storage files downloaded separately ([changelog Jul 3 2026](https://docs.lovable.dev/changelog)). Auth, secrets and external services have to be set up again on the new host ([Cloud docs](https://docs.lovable.dev/features/cloud)). Whether auth users' password hashes come across in the dump is **(unconfirmed)**.
- **Payments:**
  - **Stripe:** claim the account and keep the subscriptions in it ([payments](https://docs.lovable.dev/features/payments)).
  - **Your own Stripe key:** nothing to move. Delete `STRIPE_SECRET_KEY` from the old functions so they stop charging ([Stripe docs](https://docs.lovable.dev/integrations/stripe)).
  - **Paddle:** subscriptions sit with Paddle as merchant of record and don't migrate when you switch provider ([payments](https://docs.lovable.dev/features/payments)).
- **Pitch angle:** a Lovable user has already accepted code they don't read. The starter gives them the business parts Lovable leaves to prompting: admin, newsletter, store, courses, community, A/B tests and affiliates, on their own Stripe and Railway.

---

## Couldn't confirm
- **Kajabi:** whether Kajabi Payments releases card data or subscriptions to an outside Stripe account. The exact launch date of Kajabi MCP (only a Jun 1 2026 article).
- **Skool:** whether member export includes emails today, and whether cancelling a group cancels member subscriptions. Any Skool AI feature.
- **Substack:** whether exports include Stripe customer IDs, followers or Notes. Any Substack MCP.
- **Circle:** the Stripe account type (Standard or Express). A native post and comment export from Circle's own docs.
- **Ghost:** forum or chat features beyond comments. A/B tests, affiliates or a store. Whether social web followers move. G2 and Capterra scores today.
- **Lovable:** an admin panel out of the box. Whether password hashes come across in the export.

## Sources (read 2026-12-03)

**Kajabi**
- https://kajabi.com/pricing
- https://help.kajabi.com/en/articles/17174624-kajabi-payments-fees-united-states
- https://help.kajabi.com/articles/api-integrations/connect-kajabi-to-claude-or-chatgpt
- https://help.kajabi.com/articles/cofounder/cofounder-overview
- https://help.kajabi.com/articles/account-settings/billing/cancel-your-kajabi-account
- https://help.kajabi.com/articles/contacts/manage-your-contacts/how-to-export-your-contacts
- https://help.kajabi.com/en/articles/17174633-migrate-stripe-subscriptions-payment-plans-to-kajabi-payments
- https://www.netinfluencer.com/?p=47314
- https://checkoutpage.com/blog/kajabi-pricing
- https://ruzuku.com/compare/kajabi-pricing
- https://www.trustpilot.com/review/kajabi.com

**Skool**
- https://www.skool.com/pricing
- https://help.skool.com/article/86-payments-faq
- https://help.skool.com/article/153-discovery-faqs
- https://help.skool.com/article/210-how-to-go-live-on-skool
- https://www.ruzuku.com/learn/articles/how-to-cancel-skool
- https://www.skool.com/explore-3828/skool-news-broadcast-notes-5-may-2026
- https://www.trustpilot.com/review/skool.com
- https://help.skool.com/article/31-points-and-leveling

**Substack**
- https://faq.substack.com/p/how-do-paid-subscriptions-on-substack
- https://on.substack.com/p/in-app-payments-iap-faq
- https://on.substack.com/p/new-add-a-custom-domain-to-your-substack
- https://support.substack.com/hc/en-us/articles/360037466012-Getting-started-as-a-Substack-writer
- https://blogherald.com/blog-platforms-tools/n-substack-reported-32-million-new-subscribers-from-inside-the-app-in-three-months-most-bloggers-are-missing-what-that-means/
- https://www.emailtooltester.com/en/blog/substack-email-deliverability/
- https://www.axios.com/2026/07/23/substack-subscribers-ai-generated-content-pangram
- https://www.npr.org/2026/08/12/nx-s1-5919251/substacks-new-ai-detection-feature-has-divided-its-community
- https://www.trustpilot.com/review/substack.com

**Circle**
- https://circle.so/_llms/pricing.md
- https://circle.so/_llms/help.md
- https://help.circle.so/p/payments/paywall-setup/connect-a-stripe-account-for-paywalls
- https://circle.so/product-updates/april-2026-release
- https://circle.so/product-updates/august-2026-release
- https://circle.so/product-updates/september-2026-release
- https://circle.so/eclipse-release
- https://help.heartbeat.chat/hc/en-us/articles/48990863547537-How-to-import-your-community-from-Circle
- https://cartmango.com/circle-so-review/
- https://www.trustpilot.com/review/circle.so

**Ghost**
- https://ghost.org/pricing/
- https://ghost.org/js/pricing.min.js
- https://ghost.org/help/are-there-really-no-transaction-fees
- https://ghost.org/help/exports
- https://ghost.org/help/selling-courses/
- https://ghost.org/changelog/
- https://ghost.org/changelog/shipping-addresses/
- https://ghost.org/about/
- https://docs.ghost.org/hosting
- https://docs.ghost.org/members
- https://docs.ghost.org/migration/substack/
- https://docs.ghost.org/faq/mailgun-newsletters
- https://announcements.ghost.org/ghost-6-0/
- https://techcrunch.com/2025/08/05/substack-rival-ghost-connects-to-the-open-social-web-with-its-latest-public-release
- https://github.com/tryghost/ghst
- https://api.github.com/repos/TryGhost/Ghost
- https://forum.ghost.org/t/developer-beta-ghst-cli/62228
- https://forum.ghost.org/t/updated-ghost-pro-pricing-july-2025-15-mo-starter-29-mo-publisher-199-mo-business/59090
- https://forum.ghost.org/t/ghost-cms-a-big-time-nasty-lock-in-publishing-platform/58705
- https://forum.ghost.org/t/having-only-mailgun-integration-for-newsletter-is-a-major-hurdle-for-self-hosting/62170/15
- https://forum.ghost.org/t/proposal-first-party-mcp-model-context-protocol-server-for-the-admin-api/62774
- https://www.withorb.com/pricing-atlas/ghost
- https://www.capterra.com/p/151947/Ghost/reviews/
- https://www.trustpilot.com/review/ghost.org
- https://docs.ghost.org/migration/beehiiv
- https://mcpservers.org/ja/servers/MFYDev/ghost-mcp

**Lovable**
- https://lovable.dev/pricing
- https://lovable.dev/terms
- https://lovable.dev/blog/introducing-lovable-cloud-and-ai
- https://docs.lovable.dev/introduction/subscription-plans
- https://docs.lovable.dev/introduction/plans-and-credits
- https://docs.lovable.dev/introduction/credits-and-usage
- https://docs.lovable.dev/features/cloud
- https://docs.lovable.dev/features/payments
- https://docs.lovable.dev/features/design
- https://docs.lovable.dev/integrations/stripe
- https://docs.lovable.dev/integrations/github
- https://docs.lovable.dev/integrations/lovable-mcp-server
- https://docs.lovable.dev/changelog
- https://supabase.com/blog/lovable-cloud-launch
- https://nvd.nist.gov/vuln/detail/CVE-2025-48757
- https://www.superblocks.com/blog/lovable-rls-breach
- https://cybersecuritynews.com/lovable-security-vulnerability/
- https://sifted.eu/articles/lovable-raises-e400m-series-c/
- https://www.techrepublic.com/article/news-lovable-400m-funding-13-3b-valuation/
- https://www.sacra.com/c/lovable
- https://www.brilworks.com/blog/lovable-dev-limitations/
- https://www.lowcode.agency/blog/lovable-limitations
- https://azumo.com/artificial-intelligence/ai-insights/lovable-ai-limitations-benefits
- https://www.trustpilot.com/review/lovable.dev
- https://www.trustpilot.com/review/lovable.dev?stars=1

**Other**
- https://stripe.com/billing/pricing
