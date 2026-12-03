# Ledger: site builders and commerce platforms vs the starter

All pages read 2026-12-03 unless a different date is given. Vendor pages first, then third parties. Claims I could not confirm on a vendor page are marked **(unconfirmed)**. Figures I worked out myself are marked **(calculation)**.

**Region warning.** Shopify's and Stripe's pricing pages served Czech prices (CZK/EUR) to my fetcher, and the US URL variants either 404'd or redirected. So Shopify's USD prices come from dated third-party write-ups. Shopify's own CZK page does confirm the plan structure and the third-party gateway fee percentages ([shopify.com/pricing](https://www.shopify.com/pricing)).

---

## Webflow

### 1. Pricing

The plans changed on **13 May 2026** (see section 3). All prices are USD per site per month ([webflow.com/pricing](https://webflow.com/pricing)):

| Site plan | Yearly billing | Monthly billing | Key limits |
|---|---|---|---|
| Starter | $0 | $0 | webflow.io domain, 2 static pages, 50 CMS items, 1 GB bandwidth, 50 form submissions |
| Basic | $15 | $25 | Custom domain, 300 static pages, **no CMS**, 10 GB bandwidth |
| Premium | $25 | $39 | 20,000 CMS items, 40 collections, 50 GB bandwidth (can be raised to 2.5 TB), code components, site search |
| Team (platform plan) | $2,500 | annual contract only | 5 full seats and 5 limited seats, Localize with 2 locales, AEO agents, publishing workflows, activity log and API |
| Enterprise | Custom | Custom | EU hosting, SLAs, custom roles |

Source for all rows: [webflow.com/pricing](https://webflow.com/pricing). The monthly-billing prices come from the page's monthly toggle values.

**Ecommerce plans** ([webflow.com/pricing](https://webflow.com/pricing)):

| Plan | Yearly | Monthly | Items | Webflow transaction fee |
|---|---|---|---|---|
| Standard | $29 | $42 | 500 | **2%**, on top of Stripe or PayPal fees |
| Plus | $74 | $84 | 5,000 | 0% |
| Advanced | $212 | $235 | 15,000 | 0% |

- **Card processing:** Webflow is not the processor. Stores connect their own Stripe and/or PayPal account ([Webflow help: connect a payment provider](https://help.webflow.com/hc/en-us/articles/33961361368979), through a search snippet because the help centre blocks fetchers; [webflow.com/pricing](https://webflow.com/pricing)).
- **Workspace plans** (yearly/monthly): Starter free; Core $19/$28, which includes **code export**; Growth $49/$60; Freelancer $16/$24; Agency $35/$42 ([webflow.com/pricing](https://webflow.com/pricing)).
- **Seats** (yearly/monthly): Full seat $39/$45; Limited seat $15/$19; Free seats for reviewers ([webflow.com/pricing](https://webflow.com/pricing)).
- **Add-ons:**
  - Localize Essential from $9/mo (1–3 locales, 10k words a month); Localize Advanced from $29/mo (up to 10 locales, 50k words a month).
  - Analyze from $9/mo (2,000 sessions).
  - Optimize (A/B testing): contact sales.
  - AI credits: 2,000 credits a month for $20/mo yearly.
  - Premium bandwidth: +50 GB for $20/mo yearly ($30 monthly), up to +2.45 TB for $974/mo yearly.
  - Webflow Cloud app requests: $2 per million. ([webflow.com/pricing](https://webflow.com/pricing))
- **Automatic upgrades:** Going over the bandwidth limit two months in a row triggers an automatic plan upgrade ([webflow.com/pricing](https://webflow.com/pricing), "Surge protection" row).
- **Memberships:** There is no native option any more. Webflow points users to partners such as Memberstack, which costs $25–$399/mo yearly with a 4% / 2% / 0.9% / 0% transaction fee by plan ([memberstack.com/pricing](https://www.memberstack.com/pricing)), and Outseta, which costs $37–$697/mo yearly with a 2% / 1% / 1% / 0% fee ([outseta.com/pricing](https://www.outseta.com/pricing)).

### 2. What you own vs rent

- **Code export:** Needs a paid Workspace plan (Core or above). It produces HTML and CSS, but dynamic CMS pages are not exported, CMS content has to be exported one collection at a time, and forms stop working. Exported code cannot be imported back into Webflow ([webflow.com/pricing FAQ](https://webflow.com/pricing)).
- **Ecommerce export:** Webflow's export copy doesn't mention ecommerce. Checkout, cart and order logic run on Webflow and are not in the HTML export **(unconfirmed: no vendor page lists exactly what ecommerce leaves out of the export)**.
- **Content data:** CMS data is exportable as CSV per collection ([webflow.com/pricing FAQ](https://webflow.com/pricing)). Before User Accounts shut down, Webflow told customers to export that data as CSV because it would not move to the CMS ([Webflow: User Accounts sunset](https://help.webflow.com/hc/en-us/articles/36046006227731), through a search snippet).
- **Money:** It goes to the merchant's own Stripe or PayPal account ([Webflow help](https://help.webflow.com/hc/en-us/articles/33961361368979), snippet).
- **Self-hosting:** Only for the static export. There is no self-hosted Webflow runtime ([webflow.com/pricing FAQ](https://webflow.com/pricing)).
- **API:** REST Data API for CMS content, limited to 60 requests a minute on Starter and 120 on Premium. The Team plan's limits are 5x self-serve ([webflow.com/pricing](https://webflow.com/pricing); [Webflow blog, 13 May 2026](https://webflow.com/blog/simplified-plans-and-updated-pricing-2026)).
- **If you stop paying:** Cancelling a Site plan removes the custom domains and unpublishes the site at the end of the billing period. The site stays in the dashboard with Starter limits ([Webflow help: downgrade or cancel your Site plan](https://help.webflow.com/hc/en-us/articles/33961220482707), snippet; [reconnect a custom domain](https://help.webflow.com/hc/en-us/articles/34249834880787-Reconnect-a-custom-domain-if-your-Site-plan-is-canceled), snippet). Cancelled plans still bill to the end of the term ([webflow.com/pricing FAQ](https://webflow.com/pricing)).

### 3. Roadmap and lock-in facts (last two years)

- **11 Dec 2024:** Webflow moved to seat-based Workspace pricing (rolled out 29 Jan–28 Feb 2025) and announced the end of **Logic** and **User Accounts (memberships)**. New activations were allowed until 31 Jan 2025 ([Webflow blog](https://webflow.com/blog/pricing-and-product-updates-wxp-2024)).
- **27 Jun 2025:** Logic switched off ([Webflow blog](https://webflow.com/blog/pricing-and-product-updates-wxp-2024); [Logic sunset help](https://help.webflow.com/hc/en-us/articles/36045959707667)).
- **29 Jan 2026:** User Accounts disabled on all sites, and their APIs and webhooks removed ([Webflow developer changelog](https://developers.webflow.com/data/changelog/2026/1/29)).
- **13 May 2026 repricing** ([Webflow blog](https://webflow.com/blog/simplified-plans-and-updated-pricing-2026)):
  - The CMS plan ($23) and Business plan ($39) merged into Premium at $25 yearly / $39 monthly ([third-party before/after: pricingsaas](https://pricingsaas.com/companies/webflow/diffs/2026Q2)).
  - Basic went to $15 yearly / $25 monthly.
  - Former Business customers lose half their included bandwidth (100 GB down to 50 GB) and get lower Webflow Cloud limits.
  - Team plan launched at $2,500/mo.
  - AI credits added, enforced from 29 Jun 2026.
  - The new prices apply to existing sites at renewal on or after 29 Jun 2026, or 16 Nov 2026 for sites in Freelancer/Agency workspaces.
- **AEO agents and publishing workflows** are only on Team and above, not on self-serve plans ([Webflow blog, 13 May 2026](https://webflow.com/blog/simplified-plans-and-updated-pricing-2026)).

### 4. Where Webflow genuinely wins

| Row | Fact |
|---|---|
| Visual CSS and design control without code | Class-based visual styling, custom code embeds and code components on the canvas ([webflow.com/pricing feature table](https://webflow.com/pricing)) |
| Animation | Webflow bought GSAP in Oct 2024 ([Axios, 15 Oct 2024](https://www.axios.com/pro/media-deals/2024/10/15/webflow-gsap-animation-websites)), made it free for everyone in Apr 2025, including the former Club plugins ([Webflow](https://webflow.com/blog/gsap-becomes-free)), and its Interactions now run on GSAP ([Webflow update](https://webflow.com/updates/introducing-webflow-interactions-powered-by-gsap)) |
| Managed hosting at scale | Cloudflare CDN, automatic scaling, surge protection, unlimited backups ([webflow.com/pricing FAQ](https://webflow.com/pricing)) |
| Enterprise governance | Team plan has publishing workflows, page branching, activity log, custom SSL and security headers ([Webflow blog](https://webflow.com/blog/simplified-plans-and-updated-pricing-2026)); Releases (whole-site branching) is announced for beta ([Conf 2026](https://webflow.com/blog/webflow-conf-2026-announcements)) |
| Localization with AI translation | Localize Essential/Advanced with CMS, static page and style localization ([webflow.com/pricing](https://webflow.com/pricing)) |
| Marketing team tooling | Analyze, Optimize (AI-suggested A/B tests), and Campaigns, which is in beta and starts at $2k/mo ([webflow.com/pricing](https://webflow.com/pricing); [Conf 2026](https://webflow.com/blog/webflow-conf-2026-announcements)) |

### 5. AI and agent features (with dates)

- **8 Apr 2025:** Official MCP server and llms.txt support ([Webflow developer changelog](https://developers.webflow.com/data/changelog/04082025-mcp-server)).
- **4 Sep 2025:** The MCP server can drive the Designer canvas ([changelog](https://developers.webflow.com/home/changelog/2025/9/4)).
- **17 Sep 2025 (Webflow Conf 2025):** "Webflow AI", pitched as prompt to production: AI code generation for React components and apps, plus AI SEO/AEO ([Webflow Conf 2025 recap](https://webflow.com/blog/webflow-conf-2025-keynote-recap); [Gazette, 17 Sep 2025](https://gazette.com/2025/09/17/webflow-unveils-ai-prompt-to-production-a-new-way-to-build-with-ai/)). The pricing page lists "Build a site" from a prompt ([webflow.com/pricing](https://webflow.com/pricing)).
- **13 May 2026:** AI credits included in every workspace ([Webflow blog](https://webflow.com/blog/simplified-plans-and-updated-pricing-2026)).
- **Summer 2026:** MCP 2.0, giving agents in Claude, ChatGPT and Slack access to design systems and analytics.
- **2 Sep 2026 (Conf 2026):**
  - MCP 2.1 (GSAP interactions, better CMS querying, Webflow Cloud deploy logs).
  - Webflow AEO content agents.
  - Agent Instructions generation and Agent Presence.
  - "Source by Webflow", a code-plus-visual platform, in limited research preview.
  - Source for all of the above: [Webflow Conf 2026](https://webflow.com/blog/webflow-conf-2026-announcements).

### 6. Reputation

- **Trustpilot:** 1.4/5 from 247 reviews ([trustpilot.com/review/webflow.com](https://www.trustpilot.com/review/webflow.com)).
- **Recurring complaints:**
  1. Charged after cancelling, auto-renewals and refusals to refund annual plans ([Trustpilot](https://www.trustpilot.com/review/webflow.com)).
  2. Price rises and the new AI-credit costs ([Trustpilot](https://www.trustpilot.com/review/webflow.com); coverage of the May 2026 backlash: [nocode.tech](https://www.nocode.tech/article/webflows-new-pricing-just-went-live-and-reddit-is-in-meltdown-heres-what-youll-actually-pay)).
  3. Removed features forcing migrations, e.g. users asking for more time to move off User Accounts ([Webflow forum](https://discourse.webflow.com/t/need-more-time-to-migrate-user-accounts-before-being-sunsetted/298973)).
  4. Slow support that is hard to reach ([Trustpilot](https://www.trustpilot.com/review/webflow.com)).

### 7. Switching to a code-first platform

- **Pages:** Static HTML, CSS and JS through code export, which needs the Core workspace or above ([webflow.com/pricing](https://webflow.com/pricing)).
- **Content:** CMS collections export as CSV one at a time ([webflow.com/pricing FAQ](https://webflow.com/pricing)). The CMS REST API can pull items programmatically ([webflow.com/pricing](https://webflow.com/pricing)).
- **Rebuild needed:** Forms (they stop working), CMS templates, ecommerce cart and checkout, and memberships (already gone).
- **What stays with the merchant:** The Stripe account. The Stripe customer and subscription objects remain in the merchant's own account (inferred from [Webflow help: connect a payment provider](https://help.webflow.com/hc/en-us/articles/33961361368979), snippet).

---

## Framer

### 1. Pricing

USD per site per month ([framer.com/pricing](https://www.framer.com/pricing)):

| Plan | Yearly billing | Monthly billing | Limits |
|---|---|---|---|
| Free | $0 | $0 | Framer domain, 500 AI credits, 5 GB bandwidth, non-commercial use |
| Basic | $10 | $15 **(third-party: [allaboutcookies, 30 Oct 2026](https://allaboutcookies.org/framer-pricing); vendor page shows yearly only)** | 30 pages, 2 CMS collections, 1,000 CMS items, 50 GB, 1,000 credits/mo, 20 CDN locations, 30 days of analytics |
| Pro | $30 | $45 **(same third-party source)** | 150 pages, 10 collections, 2,500 CMS items, 100 GB, 3,000 credits/mo, 300+ CDN locations, staging, branching, redirects, 90 days of analytics |
| Enterprise | Custom | Custom | SSO, SCIM, uptime guarantee |

- **Extra editors:** $20/mo each; viewers are free ([framer.com/pricing](https://www.framer.com/pricing)).
- **Add-ons:**
  - Locales (AI translation): $20 per locale, up to 20.
  - Convert (A/B tests, funnels): $50 per 500,000 events, up to 5 A/B tests, Pro only.
  - Advanced hosting: $200/mo (6 rewrites, firewall rules, custom headers).
  - Bandwidth: $50 per 100 GB, or $6 per 10 GB overage.
  - CMS items: $20 per 10,000.
  - Pages: $20 per 100. ([framer.com/pricing](https://www.framer.com/pricing))
- **Transaction fees and processing:** None, because Framer has no native store or checkout. Commerce comes from marketplace plugins (Stripe Payment Links, Stripe Shop, StripeKit, Framer Commerce connected to Shopify, Foxy) ([Stripe Shop for Framer](https://www.framer.com/marketplace/plugins/stripe-shop-for-framer/); [cartmango: "no checkout built in"](https://cartmango.com/framer-ecommerce/); [goodspeed.studio](https://goodspeed.studio/framer-ecommerce-2026/)).
- **Memberships:** None native. Third-party options are the same as for Webflow (Outseta, Memberstack) **(unconfirmed for Framer specifically)**.

### 2. What you own vs rent

- **Code export: Framer's help centre contradicts itself.** Both pages below show "updated 15 Sep 2026".
  - [Can I export my website to HTML and self-host it?](https://www.framer.com/help/articles/can-i-export-my-website-to-html-and-self-host-it/) says Framer offers no HTML export or static bundle for self-hosting, because sites depend on its pre-rendering, image optimisation and SSR.
  - [Porting your data from Framer](https://www.framer.com/help/articles/porting-your-data-from-framer/) says sites are published as standard HTML/CSS/JS that "can download these files at any time".
  - Treat a supported, self-hostable export as **(unconfirmed)**. Third-party scrapers exist (a "Framer to Code" plugin, paid export tools), but their output still depends on Framer scripts and forms unless those are replaced ([search summary and IndieHackers post](https://www.indiehackers.com/post/framer-locks-you-into-their-hosting-so-i-built-a-framer-export-tool-d6320cb0e5)).
- **Content data:** CMS exports to CSV through the official CMS Export plugin ([Framer marketplace](https://www.framer.com/marketplace/plugins/cms-export/); [porting article](https://www.framer.com/help/articles/porting-your-data-from-framer/)).
- **Customer and payment data:** Framer holds none, because commerce runs through Stripe or Shopify accounts owned by the merchant ([cartmango](https://cartmango.com/framer-ecommerce/)).
- **Self-hosting:** No ([Framer help](https://www.framer.com/help/articles/can-i-export-my-website-to-html-and-self-host-it/)).
- **API:** Server API in open beta, free during the beta, with the same powers as the Plugin API. Framer's changelog entry is dated 12 Feb 2026 ([framer.com/updates/server-api](https://www.framer.com/updates/server-api); [docs](https://framer.com/developers/server-api-introduction)). The MCP server is also available (section 5).
- **If you stop paying:** Plan benefits run to the end of the billing cycle ([Framer help: cancel](https://framer.com/help/articles/cancel-your-framer-plan)). The free plan can't use a custom domain ([framer.com/pricing FAQ](https://www.framer.com/pricing)), so a lapsed site loses its domain. Third-party guides say the "Made in Framer" banner comes back ([recurdash](https://recurdash.com/guides/how-to-cancel-framer)). Exactly what happens to the domain and banner is **(unconfirmed)**: HostSmith found no official statement on 17 Nov 2026 ([hostsmith.net](https://hostsmith.net/blog/cancel-framer-subscription/)).

### 3. Roadmap and lock-in facts

- **Oct 2025:** Five plans cut to three; Basic dropped from $15 to $10, Mini was removed and Scale set at $100 ([siter.io, figures read 3 Sep 2026](https://siter.io/framer-pricing)) **(third-party)**.
- **16 Jun 2026 (Framer 3.0):**
  - Scale plan retired.
  - Editor seats cut from $40 to $20.
  - Basic raised from 1 to 2 CMS collections and from 10 GB to 50 GB.
  - AI credits introduced on every plan.
  - $10 Content Editor seats are no longer offered on new plans.
  - Existing paid site plans stay as they are unless the customer switches.
  - Sources: [Framer blog](https://www.framer.com/blog/ai-credits-simpler-plans-and-lower-prices/); [Framer 3.0](https://framer.com/blog/framer-3/).
- **AI credits as a cost line:** When credits run out, agent features stop until the next billing date ([siter.io](https://siter.io/framer-pricing)), and reviewers complain that credits run out fast ([Trustpilot](https://www.trustpilot.com/review/framer.com)).
- **Mostly price cuts:** Unlike Webflow, Framer's recent changes cut prices; they did not raise them ([Framer blog](https://www.framer.com/blog/ai-credits-simpler-plans-and-lower-prices/)).

### 4. Where Framer genuinely wins

| Row | Fact |
|---|---|
| Design canvas | Freeform canvas with auto-layout stacks and grids; changes made by agents stay hand-editable ([framer.com/design](https://www.framer.com/design/)) |
| Animation and effects | Framer markets its web animations as "best-in-class", performant by default; scroll effects and interactions are built in ([framer.com/design](https://www.framer.com/design/)) |
| Price of entry for a polished marketing site | $10/mo yearly for a custom-domain site with CMS ([framer.com/pricing](https://www.framer.com/pricing)) |
| Built-in A/B testing, funnels, analytics | Convert add-on at $50 per 500k events; built-in analytics history of 30–90 days ([framer.com/pricing](https://www.framer.com/pricing)) |
| AI translation | $20 per locale, up to 20 locales ([framer.com/pricing](https://www.framer.com/pricing)) |
| Team workflow | Branching with previews, a staging environment and live collaboration on Pro ([framer.com/pricing](https://www.framer.com/pricing); [Framer 3.0](https://framer.com/blog/framer-3/)) |
| Templates and community | Marketplace, Gallery and Awards relaunched with 3.0 ([Framer 3.0](https://framer.com/blog/framer-3/)) |

### 5. AI and agent features (with dates)

- **May 2025:** Wireframer (prompt to responsive layout) and Workshop (AI components). Product Hunt dates are 26 and 23 May 2025; the Business Wire release is dated 21 May 2025 ([Business Wire](https://www.businesswire.com/news/home/20250521574932/en); [Product Hunt](https://www.producthunt.com/products/wireframer-2/launches)).
- **12 Feb 2026:** Server API open beta ([framer.com/updates/server-api](https://www.framer.com/updates/server-api)).
- **16 Jun 2026 (Framer 3.0):**
  - Agents that edit the canvas, CMS, styles, SEO and publishing.
  - Branching.
  - External Agents, connecting Claude Code, Cursor and Codex.
  - AI credits.
  - Sources: [Framer 3.0](https://framer.com/blog/framer-3/); [Framer blog](https://www.framer.com/blog/ai-credits-simpler-plans-and-lower-prices/).
- **22 Oct 2026:** Remote MCP server for ChatGPT, Claude, Codex, Cursor and Grok, which can edit the canvas, components and CMS. Changes stay unpublished until someone publishes them ([Dealroom news](https://dealroom.co/news/165153-framer-opens-its-website-builder-to-outside-ai-agents-with-a-new-mcp-ser/)). The pricing page marks MCP as "Preview, free during preview" ([framer.com/pricing](https://www.framer.com/pricing)).
- **Also listed in Framer's nav:** Automations (3 on Basic, 10 on Pro), Connectors and a Slack Agent ([framer.com/pricing](https://www.framer.com/pricing)).

### 6. Reputation

- **Trustpilot:** 1.6/5 from 157 reviews ([trustpilot.com/review/framer.com](https://www.trustpilot.com/review/framer.com)).
- **Recurring complaints:**
  1. Support is stuck behind AI bots ([Trustpilot](https://www.trustpilot.com/review/framer.com)).
  2. High or confusing costs, AI credits running out fast, refunds refused ([Trustpilot](https://www.trustpilot.com/review/framer.com)).
  3. Lock-in: no export, and sites going offline after a plan lapses ([Trustpilot](https://www.trustpilot.com/review/framer.com); [IndieHackers: "Framer locks you into their hosting"](https://www.indiehackers.com/post/framer-locks-you-into-their-hosting-so-i-built-a-framer-export-tool-d6320cb0e5)).

### 7. Switching to a code-first platform

- **CMS:** Export to CSV with the official CMS Export plugin ([marketplace](https://www.framer.com/marketplace/plugins/cms-export/)), or pull it through the Server API ([docs](https://framer.com/developers/server-api-introduction)).
- **Design:** Rebuild it. There is no supported code export (see section 2). Scraped static copies work as a visual reference only.
- **Payments:** Commerce was already in the merchant's own Stripe or Shopify, so it moves with them.

---

## WordPress (WordPress.com, and self-hosted WordPress with WooCommerce and membership/LMS plugins)

### 1. Pricing

**WordPress.com** ([wordpress.com/pricing](https://wordpress.com/pricing/)):

| Plan | Yearly billing (per month) | Monthly billing | WordPress.com fee on payments | Plugins | Storage |
|---|---|---|---|---|---|
| Free | $0 | $0 | 10% | No | 1 GB |
| Personal | $4 | $9 | 8% | Yes | 6 GB |
| Premium | $8 | $18 | 4% | Yes | 13 GB |
| Business | $25 | $40 | 2% | Yes | 50 GB |
| Commerce | $45 | $70 | 0% | Yes, plus store themes | 50 GB |
| VIP (enterprise) | not listed | not listed | n/a | n/a | n/a |

- **Fee scope:** The fee applies to paid subscriptions and payment features, and the processor's fee (e.g. Stripe) is charged on top ([wordpress.com/pricing](https://wordpress.com/pricing/)). Automattic's affiliate docs say Business is 0% on WooCommerce payment features, so the 2% applies only to WordPress.com's own payment blocks ([Automattic affiliates help](https://affiliateshelp.automattic.com/knowledge-base/wordpress-com-business-plan-vs-commerce-plan)). The two framings differ, so the WooCommerce-on-Business fee is **(unconfirmed)**.
- **"Full WooCommerce":** WordPress.com positions Commerce as the plan for the full WooCommerce experience ([wordpress.com/pricing](https://wordpress.com/pricing/)).

**Self-hosted typical stack:**

- **WordPress core:** Free, GPL ([wordpress.org](https://wordpress.org/about/)).
- **Managed hosting, Kinsta example:** Single site $30/mo yearly ($35 monthly) for 35k visits or 20 GB bandwidth; 65k visits costs $42/$50 ([kinsta.com/pricing](https://kinsta.com/pricing/)).
- **WooCommerce core:** Free.
- **WooCommerce extensions:**
  - Subscriptions: $279/yr ([woocommerce.com](https://woocommerce.com/products/woocommerce-subscriptions/)).
  - Memberships: $199/yr ([woocommerce.com](https://woocommerce.com/products/woocommerce-memberships/)).
- **WooPayments (US cards):** 2.9% + $0.30; +1.5% for international cards; +1% currency conversion; $15 per dispute; no monthly fee ([WooPayments fees](https://woocommerce.com/document/woopayments/fees-and-debits/fees/)).
- **MemberPress** ([memberpress.com/pricing](https://www.memberpress.com/pricing/)):
  - Launch: $199.50 in year 1, then **$399/yr, plus a 4.9% fee on each successful payment**.
  - Growth: $279.60 in year 1, then $699/yr, 0% fee.
  - Scale: $349.65 in year 1, then $999/yr.
  - All plans cover one site; renewals are at full price.
  - The page's own structured data lists different year-1 prices ($349.50 / $499.50), matching [cartmango, 26 Aug 2026](https://cartmango.com/memberpress-pricing/).
- **LearnDash:** Now sold inside the Nexcess plugin stack (Kadence, LearnDash, Give, The Events Calendar) at $350/yr for 1 site, up to $999/yr for 100 sites ([liquidweb.com/software/learndash](https://www.liquidweb.com/software/learndash/)). The old $199 single-site price is gone ([cartmango](https://cartmango.com/learndash-pricing/)).
- **Example monthly stack (calculation), yearly prices spread per month:**
  - Kinsta $30 + Woo Subscriptions $23.25 + LearnDash stack $29.17 ≈ **$82/mo**.
  - That excludes premium theme, backups and security plugins, and payment fees.
  - Swapping in MemberPress Growth ($58.25/mo at renewal) brings it to about $117/mo.

### 2. What you own vs rent

- **Self-hosted:** You own everything: GPL code, database and files. It runs on any PHP/MySQL host, and the Stripe/WooPayments account is the merchant's ([wordpress.org/about](https://wordpress.org/about/)).
- **WordPress.com exports:**
  - A WXR XML export of posts, pages and comments works on any plan, with media downloaded separately.
  - Full-site backup download needs Business or Commerce.
  - Themes and plugins need a migration plugin ([WordPress.com support: export](https://wordpress.com/support/export/)).
- **API:** The core REST API on both. WordPress.com also has an MCP server (section 5).
- **If you stop paying on WordPress.com:**
  - Content stays, but the site reverts to a free site with ads on its .wordpress.com address.
  - Plugins and third-party themes are deleted and the site becomes private, returning to how it was before plugins were added ([WordPress.com support: cancel a purchase](https://wordpress.com/support/manage-purchases/cancel-a-purchase/)).
  - What happens to the custom domain is not stated on that page **(unconfirmed)**.
- **If you stop paying for plugin licences (self-hosted):** The plugins keep running under the GPL, but updates and support stop **(unconfirmed for each vendor)**.

### 3. Roadmap and lock-in facts

- **Sep–Dec 2024: Automattic vs WP Engine.**
  - WordPress.org blocked WP Engine.
  - On 12 Oct 2024 WordPress.org took over WP Engine's ACF plugin listing and forked it as Secure Custom Fields.
  - On 10 Dec 2024 a federal judge granted WP Engine a preliminary injunction ordering access restored ([TechCrunch, 10 Dec 2024](https://techcrunch.com/2024/12/10/court-orders-mullenweg-and-automattic-to-restore-wp-engines-access-to-wordpress-org/); [The Register](https://www.theregister.com/2024/12/11/wp_engine_wins_injunction_against/)).
- **Jan 2025:** Automattic reportedly cut its core contributions from about 2,560 to 45 hours a week ([Techzine](https://www.techzine.eu/news/infrastructure/130237/automattic-lays-off-16-percent-of-its-workforce-after-a-turbulent-year)) **(unconfirmed at the primary source)**.
- **2 Apr 2025:** Automattic laid off 16% of staff ([TechCrunch](https://techcrunch.com/2025/04/02/wordpress-maker-automattic-lays-off-16-of-staff)).
- **Aug 2025:** WordPress.com briefly opened plugins to Personal and Premium plans as a promotion ([WordPress.com post via Goodreads mirror](https://www.goodreads.com/author_blog_posts/25991723-for-a-limited-time-unlock-plugin-power-on-personal-premium-plans)).
- **Apr 2026:** Plugins opened on all paid plans; the date is given as 2 Apr 2026 by [theguidex](https://theguidex.com/insights/wordpress-com-plugins-personal-plan) **(exact date unconfirmed at vendor)**.
- **Sep–Oct 2026:**
  - Automattic's board failed to remove CEO Matt Mullenweg; the board was replaced, and the CFO, interim CFO and chief legal officer left.
  - Layoffs began by 21 Oct 2026 across WordPress.com and VIP teams ([TechCrunch, 21 Oct 2026](https://techcrunch.com/2026/10/21/automattic-begins-layoffs-following-board-upheaval-and-executive-departures/)).
- **LearnDash moved to bundle-only pricing** at $350/yr minimum ([Liquid Web](https://www.liquidweb.com/software/learndash/); [cartmango, Nov 2026](https://cartmango.com/learndash-pricing/)).
- **MemberPress's entry plan now takes 4.9%** of every payment ([memberpress.com/pricing](https://www.memberpress.com/pricing/)).

### 4. Where WordPress genuinely wins

| Row | Fact |
|---|---|
| Plugin ecosystem | The WordPress.org plugins API reports **77,364** plugins and 8,959 themes ([api.wordpress.org query](https://api.wordpress.org/plugins/info/1.2/?action=query_plugins&request%5Bper_page%5D=1)) |
| Market share and talent pool | Used by **38.2% of all websites**, a 57.2% share of sites with a known CMS ([W3Techs, dated 3 Dec 2026](https://w3techs.com/technologies/details/cm-wordpress)) |
| Hosting choice and true ownership | GPL software you can run on any host or move between hosts ([wordpress.org/about](https://wordpress.org/about/); [WordPress.com export](https://wordpress.com/support/export/)) |
| Cheapest managed entry | WordPress.com Personal is $4/mo yearly, with plugins on paid plans ([wordpress.com/pricing](https://wordpress.com/pricing/)) |
| Commerce extension depth | Woo Subscriptions, Memberships and WooPayments with in-person card readers ([woocommerce.com](https://woocommerce.com/products/woocommerce-subscriptions/); [WooPayments fees](https://woocommerce.com/document/woopayments/fees-and-debits/fees/)) |
| AI plumbing in core | WordPress 7.0 ships a provider-neutral AI Client and Connectors screen ([WordPress 7.0 Field Guide](https://make.wordpress.org/core/2026/05/14/wordpress-7-0-field-guide/)) |

### 5. AI and agent features (with dates)

- **17 Jul 2025:** MCP Adapter announced by the WordPress AI team ([make.wordpress.org/ai](https://make.wordpress.org/ai/2025/07/17/mcp-adapter/)). It exposes Abilities API abilities as MCP tools.
- **Fall 2025:** WordPress.com MCP, read-only at first ([alternativeto, Oct 2025](https://alternativeto.net/news/2025/10/wordpress-com-integrates-mcp-enabling-ai-assistants-to-access-site-data-securely)).
- **Dec 2025:** WordPress 6.9 shipped the Abilities API on the PHP side ([make.wordpress.org/ai, 3 Dec 2025](https://make.wordpress.org/ai/2025/12/03/six-months-of-core-ai/)).
- **20 Mar 2026:** WordPress.com MCP gained write access: agents can draft, edit and publish posts and pages and manage comments and tags, with user approval for each step ([TechCrunch](https://www.techcrunch.com/2026/03/20/wordpress-com-now-lets-ai-agents-write-and-publish-posts-and-more/)).
- **20 May 2026:** WordPress 7.0 shipped with the AI Client, the Connectors screen (Anthropic, Google and OpenAI as default providers) and the client-side Abilities API ([Field Guide](https://make.wordpress.org/core/2026/05/14/wordpress-7-0-field-guide/); release date per [Search Engine Journal](https://www.searchenginejournal.com/wordpress-7-0-launches-with-native-ai-integration/) and [InfoQ](https://infoq.com/news/2026/07/wordpress-7-ai)).
- **WordPress.com AI website builder** (prompt to site): it exists, but I could not find a launch date **(unconfirmed)** ([Notebookcheck](https://www.notebookcheck.net/WordPress-com-users-can-talk-to-their-AI-to-create-websites.1255732.0.html)).

### 6. Reputation

- **WordPress.com:** 3.8/5 from 4,231 reviews on Trustpilot ([trustpilot.com/review/wordpress.com](https://www.trustpilot.com/review/wordpress.com)).
- **WooCommerce:** 2.1/5 from 144 reviews ([trustpilot.com/review/woocommerce.com](https://www.trustpilot.com/review/woocommerce.com)).
- **Self-hosted WordPress:** No single Trustpilot entity.
- **Recurring complaints:**
  1. Support that is hard to reach and bot-driven ([WordPress.com Trustpilot](https://www.trustpilot.com/review/wordpress.com)).
  2. Account, billing and domain lockouts ([WordPress.com Trustpilot](https://www.trustpilot.com/review/wordpress.com)).
  3. Plugin updates breaking sites, and payment connection problems ([WooCommerce Trustpilot](https://www.trustpilot.com/review/woocommerce.com)).
  4. Governance turmoil around the project ([TechCrunch, Oct 2026](https://techcrunch.com/2026/10/21/automattic-begins-layoffs-following-board-upheaval-and-executive-departures/)).

### 7. Switching to a code-first platform

- **Content:** WXR XML export of posts, pages, comments and taxonomies; media exported separately ([WordPress.com export](https://wordpress.com/support/export/)). Self-hosted sites can also dump the database directly or use the REST API.
- **Commerce data:** WooCommerce products, orders and customers can be exported to CSV or pulled through the REST API **(unconfirmed: vendor doc not read)**.
- **Payments:** Stripe customers and subscriptions stay in the merchant's own Stripe account. WooCommerce Subscriptions renewal tokens live in the merchant's own gateway **(unconfirmed)**.
- **Rebuild needed:** Themes and plugin behaviour (forms, memberships, LMS progress). LMS progress data needs a custom migration **(unconfirmed)**.

---

## Shopify

### 1. Pricing

USD prices come from third parties because Shopify served CZK to my fetcher ([sherocommerce, updated 2 Dec 2026](https://sherocommerce.com/shopify-pricing/); [websitebuilderexpert, updated 11 May 2026](https://www.websitebuilderexpert.com/shopify-pricing)). The structure and the third-party fee percentages match Shopify's own CZK page ([shopify.com/pricing](https://www.shopify.com/pricing)).

| Plan | Yearly billing | Monthly billing | Shopify Payments online | In person | Fee when not using Shopify Payments |
|---|---|---|---|---|---|
| Basic | $29 | $39 | 2.9% + 30¢ | 2.6% + 10¢ | **2%** |
| Grow | $79 | $105 | 2.7% + 30¢ | 2.5% + 10¢ | **1%** |
| Advanced | $299 | $399 | 2.5% + 30¢ | 2.4% + 10¢ | **0.6%** |
| Plus | from $2,300 (3-year term), $2,500 (1-year term) | contract | 2.25% + 30¢ | 2.3% + 10¢ | **0.2%** |

- **Plus sources:** Pricing from [Globe and Mail, 9 Feb 2024](https://www.theglobeandmail.com/business/article-shopify-hikes-plus-plan-subscription-by-25-raises-credit-card-fees/) and [sherocommerce](https://sherocommerce.com/shopify-pricing/). The fee waiver when Shopify Payments is the only provider is from sherocommerce.
- **Starter ($5):** No longer listed on the pricing page ([sherocommerce](https://sherocommerce.com/shopify-pricing/)).
- **Agentic plan:** $0 subscription, for sellers who don't run their store on Shopify. Products sell through Shopify Catalog and AI channels; the online store can't be published and no store checkout is available. Payment and app fees still apply ([Shopify help: Agentic plan](https://help.shopify.com/en/manual/intro-to-shopify/pricing-plans/plans-features/shopify-agentic-plan)).
- **Other fees:**
  - POS Pro: $89 per location per month in the US ([sherocommerce](https://sherocommerce.com/shopify-pricing/)).
  - Tax calculation fee after the intro discount: 0.25% on Basic, Grow and Advanced; 0.15% on Plus.
  - Marketplace synced orders: 50 a month free, then 1% up to $99/mo on Basic.
  - Source for the tax and marketplace fees: [shopify.com/pricing (CZ)](https://www.shopify.com/pricing).
- **Apps typically needed:**
  - Shopify Subscriptions is free, made by Shopify, rated 3.8 from 935 reviews; reviewers call it basic ([apps.shopify.com](https://apps.shopify.com/shopify-subscriptions)).
  - Recharge Starter costs $149/mo + 1.5% + 20¢ per transaction; Scale costs $499/mo + 1.25% + 20¢ ([getrecharge.com/pricing](https://getrecharge.com/pricing/)).
  - Courses and communities: Tevello at $29/mo ([apps.shopify.com/courses-app](https://apps.shopify.com/courses-app)).
- **Example (calculation):** Basic $29 + Tevello $29 + Shopify Subscriptions $0 = **$58/mo**, plus 2.9% + 30¢ per card payment. With Recharge Starter instead it is **$207/mo**, plus 1.5% + 20¢ on subscription transactions on top of processing.

### 2. What you own vs rent

- **Theme:** Downloadable as a .zip. The download leaves out products, collections, menus, pages, blog posts, images and files ([Shopify help: download theme](https://help.shopify.com/en/manual/online-store/themes/managing-themes/downloading-themes)). Checkout is Shopify's and can't be exported.
- **Data:** Orders export as CSV, the only file format Shopify supports ([Shopify help: export orders](https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders)). Products and customers also export as CSV ([Shopify help: migrating](https://help.shopify.com/en/manual/migrating-to-shopify/transfer-data-from-shopify)). Blogs, pages and gift cards need apps or the API (same source).
- **Money:** With Shopify Payments, Shopify is the processor. It can put a reserve on part or all of the payouts, e.g. holding $1,000 or 10% for 120 days, and reviews the reserve before it expires ([Shopify help: reserves](https://help.shopify.com/en/manual/payments/shopify-payments/payouts/reserves)). For fairness: Stripe can also hold reserves on a merchant's own account **(unconfirmed: Stripe doc not read)**.
- **Saved card data:** Whether you can export saved cards from Shopify Payments to another processor is **(unconfirmed)**. A Shopify Community thread reports that support said no such export exists ([community.shopify.com](https://community.shopify.com/t/major-issues-transferring-customer-payment-data-off-shopify-payments/132975)). Stripe, by contrast, documents exporting card data to another PCI DSS Level 1 processor ([docs.stripe.com](https://docs.stripe.com/get-started/data-migrations/pan-export)).
- **Self-hosting:** No. Headless storefronts are possible, but checkout stays on Shopify **(unconfirmed: Hydrogen doc not read)**.
- **API:** Admin and Storefront APIs ([Shopify help: migrating](https://help.shopify.com/en/manual/migrating-to-shopify/transfer-data-from-shopify) mentions the APIs).
- **If you stop paying or pause:**
  - Pause and Build keeps admin access, but checkout is turned off on every channel and apps keep billing ([Shopify help: pause or close](https://help.shopify.com/en/manual/your-account/pause-close-store)).
  - The help page doesn't give the Pause and Build price.
  - After deactivation, store information is kept for 2 years (same source).

### 3. Roadmap and lock-in facts

- **9 Feb 2024:** Plus went from $2,000 to $2,500/mo ($2,300 on a 3-year term), and US online card rates rose from 2.15% to 2.25% for consumer cards and 2.95% for business cards ([Globe and Mail](https://www.theglobeandmail.com/business/article-shopify-hikes-plus-plan-subscription-by-25-raises-credit-card-fees/)).
- **13 Aug 2024 / 28 Aug 2025:** checkout.liquid was retired in stages for Plus stores ([cartcoders](https://cartcoders.com/blog/shopify-development/checkout-liquid-sunset/)) **(third-party; exact dates unconfirmed at vendor)**.
- **15 Apr 2026:** Shopify Scripts could no longer be edited or published. **30 Jun 2026:** all Scripts stopped running; Shopify Functions replaces them ([shopify.dev changelog, 9 Apr 2026](https://shopify.dev/changelog/shopify-scripts-will-be-deprecated-on-june-30-2026)).
- **Starter plan removed** from the pricing page ([sherocommerce](https://sherocommerce.com/shopify-pricing/)).

### 4. Where Shopify genuinely wins

| Row | Fact |
|---|---|
| Checkout conversion | Shopify claims its checkout converts 15% better on average, and up to 36% better, than competitors (study completed Apr 2023 with an unnamed "Big Three" consulting firm). It also claims Shop Pay lifts conversion by up to 50% versus guest checkout ([shopify.com/checkout](https://www.shopify.com/checkout)) |
| Shop Pay network | 100M+ Shop Pay users claimed ([shopify.com/checkout](https://www.shopify.com/checkout)) |
| App ecosystem | "Over 16,000 apps" ([apps.shopify.com](https://apps.shopify.com/)) |
| POS and omnichannel | In-person rates from 2.4% + 10¢, POS Pro add-on, up to 200 locations on Plus ([sherocommerce](https://sherocommerce.com/shopify-pricing/); [shopify.com/pricing](https://www.shopify.com/pricing)) |
| Agentic commerce reach | Products appear in ChatGPT, Perplexity and Copilot through Agentic Storefronts ([Winter '26 Edition](https://www.shopify.com/news/winter-26-edition-merchant)), the UCP open standard co-developed with Google ([Spring '26 Edition](https://www.shopify.com/news/spring-26-edition-merchant)) and Shop Pay inside personal agents ([Fall '26 Edition](https://www.shopify.com/news/fall-26-edition-merchant)) |
| Fraud and fulfilment programmes | Shopify Protect at no extra cost with Shopify Payments; Shop Promise free for eligible US stores ([Fall '26 Edition](https://www.shopify.com/news/fall-26-edition-merchant)) |

### 5. AI and agent features (with dates)

- **10 Dec 2025 (Winter '26):**
  - Proactive Sidekick, Sidekick Pulse and a Sidekick app builder (custom admin apps from prompts).
  - Theme editing and Flow automations built from plain language.
  - Agentic Storefronts.
  - SimGym (AI shoppers to test changes on).
  - Source: [shopify.com/news](https://www.shopify.com/news/winter-26-edition-merchant). The developer edition added Dev MCP and the Catalog API ([Winter '26 dev](https://www.shopify.com/news/winter-26-edition-dev)).
- **17 Jun 2026 (Spring '26):** UCP (Universal Commerce Protocol, with Google), Shopify Catalog syndication to AI channels, and Sidekick app extensions ([shopify.com/news](https://www.shopify.com/news/spring-26-edition-merchant)).
- **28 Oct 2026 (Fall '26):**
  - Shop.md, a shopping skill for any agent.
  - Shop Pay checkout inside personal agents.
  - Connectors to manage the store from nine AI agents, including ChatGPT and Claude.
  - Canvas (redesign the whole store with Sidekick, early access).
  - Rebuilt Sidekick and an agent knowledge base.
  - Source: [shopify.com/news](https://www.shopify.com/news/fall-26-edition-merchant).
- **Agentic plan ($0 subscription):** See section 1 ([Shopify help](https://help.shopify.com/en/manual/intro-to-shopify/pricing-plans/plans-features/shopify-agentic-plan)).

### 6. Reputation

- **Trustpilot:** 1.2/5 from 5,390 reviews ([trustpilot.com/review/shopify.com](https://www.trustpilot.com/review/shopify.com)).
- **Recurring complaints:**
  1. Support that is hard to reach and automated ([Trustpilot](https://www.trustpilot.com/review/shopify.com)).
  2. Unexpected charges, including app subscriptions and charges after cancelling ([Trustpilot](https://www.trustpilot.com/review/shopify.com)).
  3. Shopify Payments payout holds and delays ([Trustpilot](https://www.trustpilot.com/review/shopify.com); the mechanism is described in [Shopify help: reserves](https://help.shopify.com/en/manual/payments/shopify-payments/payouts/reserves)).
  4. Difficulty moving saved payment data off Shopify Payments ([community.shopify.com](https://community.shopify.com/t/major-issues-transferring-customer-payment-data-off-shopify-payments/132975)).

### 7. Switching to a code-first platform

- **Data:** Products, customers and orders export as CSV ([orders](https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders); [migration guide](https://help.shopify.com/en/manual/migrating-to-shopify/transfer-data-from-shopify)). Pages, blogs and gift cards come out through the Admin API or apps.
- **Theme:** The Liquid theme .zip is a design reference only ([Shopify help](https://help.shopify.com/en/manual/online-store/themes/managing-themes/downloading-themes)).
- **Subscriptions:** The hard part. Saved cards on Shopify Payments may not be exportable **(unconfirmed)**, so subscribers may have to re-enter their card on the new Stripe checkout.

---

## Railway (the starter's own hosting line)

### Pricing ([railway.com/pricing](https://railway.com/pricing); [docs.railway.com plans](https://docs.railway.com/reference/pricing/plans))

| Plan | Fee | Included usage | Per-service ceiling | Max volume |
|---|---|---|---|---|
| Free Trial | $0 | $5 once, for 30 days | 2 vCPU / 1 GB | 0.5 GB |
| Free | $0 | $5/mo | 1 vCPU / 0.5 GB, 1 replica | 0.5 GB |
| **Hobby** | **$5/mo** | **$5/mo** | 48 vCPU / 48 GB, 6 replicas | 5 GB |
| **Pro** | **$20/mo per workspace** | **$20/mo** | 1,000 vCPU / 1 TB, 42 replicas | 1,000 GB |
| Enterprise | Custom | Custom | Custom | Custom |

- **Usage rates** (billed per second; monthly equivalents): vCPU about $20/vCPU, RAM about $10/GB, volume $0.15/GB, egress $0.05/GB, object storage $0.015/GB-month with free egress. Builds are free ([railway.com/pricing](https://railway.com/pricing); [docs](https://docs.railway.com/reference/pricing/plans)).
- **Billing rules:** You pay the plan fee or your usage, whichever is higher. Included usage does not roll over. Prepaying with credits has been replaced by post-paid card billing ([docs](https://docs.railway.com/reference/pricing/plans)).
- **Credits running out:** If an account paying with credits hits zero, the subscription is cancelled and workloads stop (same source).

### What a small production app with Postgres costs a month

**Lean (calculation):**

| Item | Resources | Cost |
|---|---|---|
| App | 0.05 vCPU, 0.25 GB | $1.00 + $2.50 |
| Postgres | 0.02 vCPU, 0.25 GB, 1 GB volume | $0.40 + $2.50 + $0.15 |
| Egress | 5 GB | $0.25 |
| **Total usage** | | **≈ $6.80/mo**, so a Hobby bill of about $6.80 |

**Typical always-on (calculation):**

| Item | Resources | Cost |
|---|---|---|
| App | 0.25 vCPU, 0.5 GB | $5 + $5 |
| Postgres | 0.1 vCPU, 0.5 GB, 5 GB volume | $2 + $5 + $0.75 |
| Egress | 20 GB | $1 |
| **Total usage** | | **≈ $18.75/mo** on Hobby, or the $20 minimum on Pro |

**Third-party worked examples:**

- [leanopstech, 7 Nov 2026](https://leanopstech.com/blog/railway-pricing-explained/): side project on Hobby **$5.70**; small SaaS with web, worker, Postgres and Redis on Pro **$42.05**; busy API **$160.50**.
- [servercompass, 6 Mar 2026](https://servercompass.app/blog/railway-pricing-what-youll-actually-pay): Express API plus Postgres **$22.47**. It uses older egress and storage rates than today's page.
- **Fair range: about $7–$25/mo** for one app plus Postgres, and around $40+ once a worker and Redis are added. RAM is the biggest cost.

### Honest caveats for our own line

- **Security incident, 20–22 Oct 2026:**
  - An attacker pulled encrypted environment variables and decrypted some of them.
  - Up to 1.85% of workspaces were possibly affected.
  - New builds were paused, but running deployments stayed online. All tiers were restored by 22:49 UTC on 22 Oct.
  - Customers were told to rotate secrets and remove public network access to databases.
  - Sources: [Railway preliminary report, 22 Oct 2026](https://blog.railway.com/p/preliminary-report-oc); [Railway disclosure](https://blog.railway.com/p/security-disclosure-wednesday-october-21st); [BleepingComputer](https://www.bleepingcomputer.com/news/security/railway-warns-devs-to-rotate-secrets-after-potential-breach/).
- **Trustpilot:** 1.9/5 from 123 reviews. Complaints are outages and failed deploys, fallout from the incident, and refunds refused ([trustpilot.com/review/railway.com](https://www.trustpilot.com/review/railway.com)).
- **No spend cap:** Usage is uncapped by default ([third-party: thesoftwarescout and others summarised in search](https://thesoftwarescout.com/railway-pricing-2026-plans-costs-is-it-worth-it/)) **(unconfirmed at vendor: usage limits settings not read)**.
- **Portability:** Railway runs standard containers and standard Postgres, so the buyer can move hosts. This is general knowledge **(unconfirmed: Railway build docs not read this session)**.

---

## Cross-platform notes for the comparison pages

- **Stripe costs on the starter:** Stripe Billing on pay-as-you-go is 0.7% of billing volume ([stripe.com pricing, CZ page](https://stripe.com/us/pricing)). Include it when comparing the starter's subscription cost with platforms' transaction fees.
- **US card rate:** Standard US card rates of 2.9% + 30¢ are cited by WooPayments ([fees](https://woocommerce.com/document/woopayments/fees-and-debits/fees/)) and Outseta's FAQ ([outseta.com/pricing](https://www.outseta.com/pricing)). Stripe's US page could not be read from this region **(unconfirmed at Stripe)**.

---

## Sources (read 2026-12-03)

**Webflow**
- https://webflow.com/pricing (fetched with curl; WebFetch failed with a header overflow)
- https://webflow.com/blog/simplified-plans-and-updated-pricing-2026
- https://webflow.com/blog/pricing-and-product-updates-wxp-2024
- https://webflow.com/blog/webflow-conf-2026-announcements
- https://webflow.com/blog/webflow-conf-2025-keynote-recap
- https://webflow.com/blog/gsap-becomes-free
- https://webflow.com/updates/introducing-webflow-interactions-powered-by-gsap
- https://developers.webflow.com/data/changelog/04082025-mcp-server
- https://developers.webflow.com/home/changelog/2025/9/4
- https://developers.webflow.com/data/changelog/2026/1/29
- https://help.webflow.com/hc/en-us/articles/33961220482707 (search snippet; help centre returns 403 to fetchers)
- https://help.webflow.com/hc/en-us/articles/34249834880787-Reconnect-a-custom-domain-if-your-Site-plan-is-canceled (snippet)
- https://help.webflow.com/hc/en-us/articles/33961361368979 (snippet)
- https://help.webflow.com/hc/en-us/articles/36046006227731 (snippet)
- https://help.webflow.com/hc/en-us/articles/36045959707667 (snippet)
- https://discourse.webflow.com/t/need-more-time-to-migrate-user-accounts-before-being-sunsetted/298973
- https://pricingsaas.com/companies/webflow/diffs/2026Q2
- https://www.nocode.tech/article/webflows-new-pricing-just-went-live-and-reddit-is-in-meltdown-heres-what-youll-actually-pay
- https://www.axios.com/pro/media-deals/2024/10/15/webflow-gsap-animation-websites
- https://gazette.com/2025/09/17/webflow-unveils-ai-prompt-to-production-a-new-way-to-build-with-ai/
- https://www.trustpilot.com/review/webflow.com
- https://www.memberstack.com/pricing
- https://www.outseta.com/pricing

**Framer**
- https://www.framer.com/pricing
- https://www.framer.com/blog/ai-credits-simpler-plans-and-lower-prices/
- https://framer.com/blog/framer-3/
- https://www.framer.com/help/articles/can-i-export-my-website-to-html-and-self-host-it/
- https://www.framer.com/help/articles/porting-your-data-from-framer/
- https://framer.com/help/articles/cancel-your-framer-plan
- https://www.framer.com/design/
- https://www.framer.com/updates/server-api
- https://framer.com/developers/server-api-introduction
- https://www.framer.com/marketplace/plugins/cms-export/
- https://www.framer.com/marketplace/plugins/stripe-shop-for-framer/
- https://dealroom.co/news/165153-framer-opens-its-website-builder-to-outside-ai-agents-with-a-new-mcp-ser/
- https://www.businesswire.com/news/home/20250521574932/en
- https://www.producthunt.com/products/wireframer-2/launches
- https://allaboutcookies.org/framer-pricing
- https://siter.io/framer-pricing
- https://hostsmith.net/blog/cancel-framer-subscription/
- https://recurdash.com/guides/how-to-cancel-framer
- https://cartmango.com/framer-ecommerce/
- https://goodspeed.studio/framer-ecommerce-2026/
- https://www.indiehackers.com/post/framer-locks-you-into-their-hosting-so-i-built-a-framer-export-tool-d6320cb0e5
- https://www.trustpilot.com/review/framer.com

**WordPress**
- https://wordpress.com/pricing/
- https://wordpress.com/support/export/
- https://wordpress.com/support/manage-purchases/cancel-a-purchase/
- https://wordpress.org/about/
- https://api.wordpress.org/plugins/info/1.2/?action=query_plugins&request%5Bper_page%5D=1
- https://w3techs.com/technologies/details/cm-wordpress
- https://affiliateshelp.automattic.com/knowledge-base/wordpress-com-business-plan-vs-commerce-plan
- https://kinsta.com/pricing/
- https://woocommerce.com/products/woocommerce-subscriptions/
- https://woocommerce.com/products/woocommerce-memberships/
- https://woocommerce.com/document/woopayments/fees-and-debits/fees/
- https://www.memberpress.com/pricing/
- https://cartmango.com/memberpress-pricing/
- https://www.liquidweb.com/software/learndash/
- https://cartmango.com/learndash-pricing/
- https://make.wordpress.org/core/2026/05/14/wordpress-7-0-field-guide/
- https://make.wordpress.org/ai/2025/07/17/mcp-adapter/
- https://make.wordpress.org/ai/2025/12/03/six-months-of-core-ai/
- https://www.searchenginejournal.com/wordpress-7-0-launches-with-native-ai-integration/
- https://infoq.com/news/2026/07/wordpress-7-ai
- https://www.techcrunch.com/2026/03/20/wordpress-com-now-lets-ai-agents-write-and-publish-posts-and-more/
- https://alternativeto.net/news/2025/10/wordpress-com-integrates-mcp-enabling-ai-assistants-to-access-site-data-securely
- https://www.notebookcheck.net/WordPress-com-users-can-talk-to-their-AI-to-create-websites.1255732.0.html
- https://techcrunch.com/2024/12/10/court-orders-mullenweg-and-automattic-to-restore-wp-engines-access-to-wordpress-org/
- https://www.theregister.com/2024/12/11/wp_engine_wins_injunction_against/
- https://www.techzine.eu/news/infrastructure/130237/automattic-lays-off-16-percent-of-its-workforce-after-a-turbulent-year
- https://techcrunch.com/2025/04/02/wordpress-maker-automattic-lays-off-16-of-staff
- https://techcrunch.com/2026/10/21/automattic-begins-layoffs-following-board-upheaval-and-executive-departures/
- https://www.goodreads.com/author_blog_posts/25991723-for-a-limited-time-unlock-plugin-power-on-personal-premium-plans
- https://theguidex.com/insights/wordpress-com-plugins-personal-plan
- https://www.trustpilot.com/review/wordpress.com
- https://www.trustpilot.com/review/woocommerce.com

**Shopify**
- https://www.shopify.com/pricing (served in CZK)
- https://www.shopify.com/plus/pricing (served in EUR/CZK)
- https://www.shopify.com/checkout
- https://apps.shopify.com/
- https://apps.shopify.com/shopify-subscriptions
- https://apps.shopify.com/courses-app
- https://getrecharge.com/pricing/
- https://help.shopify.com/en/manual/intro-to-shopify/pricing-plans/plans-features/shopify-agentic-plan
- https://help.shopify.com/en/manual/your-account/pause-close-store
- https://help.shopify.com/en/manual/migrating-to-shopify/transfer-data-from-shopify
- https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders
- https://help.shopify.com/en/manual/online-store/themes/managing-themes/downloading-themes
- https://help.shopify.com/en/manual/payments/shopify-payments/payouts/reserves
- https://shopify.dev/changelog/shopify-scripts-will-be-deprecated-on-june-30-2026
- https://www.shopify.com/news/winter-26-edition-merchant
- https://www.shopify.com/news/winter-26-edition-dev
- https://www.shopify.com/news/spring-26-edition-merchant
- https://www.shopify.com/news/fall-26-edition-merchant
- https://sherocommerce.com/shopify-pricing/
- https://www.websitebuilderexpert.com/shopify-pricing
- https://www.theglobeandmail.com/business/article-shopify-hikes-plus-plan-subscription-by-25-raises-credit-card-fees/
- https://cartcoders.com/blog/shopify-development/checkout-liquid-sunset/
- https://community.shopify.com/t/major-issues-transferring-customer-payment-data-off-shopify-payments/132975
- https://docs.stripe.com/get-started/data-migrations/pan-export
- https://www.trustpilot.com/review/shopify.com

**Railway and Stripe**
- https://railway.com/pricing
- https://docs.railway.com/reference/pricing/plans
- https://blog.railway.com/p/preliminary-report-oc
- https://blog.railway.com/p/security-disclosure-wednesday-october-21st
- https://www.bleepingcomputer.com/news/security/railway-warns-devs-to-rotate-secrets-after-potential-breach/
- https://leanopstech.com/blog/railway-pricing-explained/
- https://servercompass.app/blog/railway-pricing-what-youll-actually-pay
- https://thesoftwarescout.com/railway-pricing-2026-plans-costs-is-it-worth-it/
- https://www.trustpilot.com/review/railway.com
- https://stripe.com/us/pricing (served the Czech page)
