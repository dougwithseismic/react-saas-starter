# Ledger: PRD 115 part B, seventeen more platforms against WithSeismic Starter

Read on the live web on 2026-12-09, unless a line gives another date. The owner approved naming competitors on 2026-12-09. Every claim has its link beside it, and prices are USD. Vendor pages come first; third-party pages are labelled as such. **(unconfirmed)** means one secondary source or none, and nothing marked that way is on a page. **(calculation)** marks a figure worked out here, using the cost formula in `packages/contracts/src/site-template/versus/pages.ts`: plan a month (billed yearly) + percent × sales + (sales ÷ $10) × per-order fee. Ours is $20 + 3.6% + 30¢.

The pages are built from `packages/contracts/src/site-template/versus/<key>.ts`, one file per platform. Every source a page cites is in that file, with the date it was read.

What changed the pages' message:

- **Some platforms cost less than us at some sales levels, and their pages say so, with no savings stat in the hero:**
  - Kit's free plan;
  - Squarespace Advanced, above about $7,182 a month in sales;
  - Wix Business Elite, above about $19,857;
  - Teachable Builder, above about $7,000;
  - Podia Shaker, above about $9,143.
- **Name and prices:** Mighty Networks now trades as Mighty, at onmighty.com. Thinkific and Podia raised prices in 2026, and beehiiv repriced on 1 October 2026.
- **Teachable** has no course export, and from 3 September 2026 it charges $0.50 a month for each student who didn't buy at checkout, above 100.
- **Lemon Squeezy** stops taking new stores on 16 November 2026. This matters to the starter kits that bill through it.

## Contents

1. Course platforms: Teachable, Thinkific, Podia
2. Community and commerce: Mighty, Patreon, Gumroad
3. Newsletters: beehiiv, Kit
4. Site builders: Squarespace, Wix
5. AI and no-code builders: Bubble, Bolt, v0
6. Starter kits: ShipFast, MakerKit, supastarter, Open SaaS


---

# 1. Course platforms: Teachable, Thinkific and Podia

All pages read 2026-12-09 unless a different date is given. Vendor pages first, then third parties, labelled as such. Claims I could not confirm on a vendor page are marked **(unconfirmed)**. Figures I worked out myself are marked **(calculation)**. Prices are USD.

**Region warning.** Thinkific's pricing page served euro prices to my browser, even with `?country=US` ([thinkific.com/pricing](https://www.thinkific.com/pricing/)). Its USD prices for Start and Grow come from Thinkific's own help article on the 2026 price update, read today ([Thinkific: 2026 plan pricing update](https://support.thinkific.com/hc/en-us/articles/41582716364567)). The full USD plan grid, Expand included, comes from the Wayback Machine's copy of the same pricing page, crawled from the US on 8 Dec 2026 ([web.archive.org copy, 2026-12-08](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/)).

**Help-centre note.** Teachable's help centre (support.teachable.com) asks for a sign-in. I did not sign in. Its articles also load at the public mirror intercom.help/teachableknowledgebase, which I used. Claims seen only in a search snippet say so.

**How the cost chart counts.** Ours = $20 + 3.6% × sales + (sales ÷ 10) × $0.30, from Railway Pro's minimum and Stripe's 2.9% + 30¢ plus Stripe Billing's 0.7% (`ourCost` in `packages/contracts/src/site-template/versus/pages.ts`; [stripe.com/pricing](https://stripe.com/pricing); [stripe.com/billing/pricing](https://stripe.com/billing/pricing)). Theirs = plan a month (billed yearly) + percent × sales + (sales ÷ 10) × per-order fee, with $10 memberships and US cards. Each side is rounded to whole dollars before comparing.

---

### Teachable

#### 1. Pricing

All prices from [teachable.com/pricing](https://teachable.com/pricing). Yearly billing saves 22% ("22% OFF" on the toggle). Every plan has a 7-day free trial and a 30-day guarantee. There is no free plan ([teachable.com/pricing](https://teachable.com/pricing); [Teachable help: cancel your paid school plan](https://intercom.help/teachableknowledgebase/en/articles/11682421-cancel-your-paid-school-plan), updated 29 Jun 2026).

| Plan | Yearly billing (a month) | Monthly billing | Teachable's transaction fee | Products | Admins |
|---|---|---|---|---|---|
| Starter | $29 | $39 | **7.5%** | 5 | 1 |
| Builder | $69 | $89 | 0% | 10 | 1 |
| Growth | $139 | $189 | 0% | 50 | 5 |
| Custom | Contact sales | Contact sales | 0% | n/a | n/a |

- **The 0% needs Teachable Payments.** The pricing FAQ says the 0% fee on Builder and above applies when you use Teachable Payments ([teachable.com/pricing](https://teachable.com/pricing)).
- **What counts as a product:** memberships, bundles and drafts don't count towards the product limit ([teachable.com/pricing](https://teachable.com/pricing)).
- **Processing fees (Teachable Payments / teachable:pay, Teachable is the processor)** ([teachable.com/pricing](https://teachable.com/pricing)):
  - US cards: 2.9% + 30¢.
  - International cards: 3.9% + 30¢.
  - PayPal: 3.49% + 49¢ (US), 4.99% + 49¢ (international).
  - Chargebacks: $15 each.
  - No extra percentage on subscriptions is listed.
  - Optional BackOffice: 2–2.8%, for PayPal, buy now pay later, affiliate and author payouts and tax forms.
- **Payouts:** daily on Teachable Payments; monthly on the Monthly Payment Gateway ([teachable.com/pricing](https://teachable.com/pricing)).
- **A negotiated card rate:** the payments page offers a rate quote from an estimated 2.5% + 30¢, set by country and revenue. Its example is US 2.6% + 30¢ against Stripe's 2.9% ([teachable.com/teachable-payments](https://teachable.com/teachable-payments)). This is a sales offer, so the chart uses the published 2.9%.
- **Tax:** every plan lists "U.S. sales tax, global VAT, and GST handling". The tooltip says Teachable calculates and remits US sales tax, EU VAT and Canadian GST on teachable:pay ([teachable.com/pricing](https://teachable.com/pricing), feature grid).
- **Features by plan** (Starter / Builder / Growth / Custom) ([teachable.com/pricing](https://teachable.com/pricing), feature grid):
  - On every plan: Teachable Payments, memberships, drip, auto-graded quizzes, iOS and Android student apps, and "Create with AI".
  - From Builder: built-in email marketing, the affiliate programme, a custom domain and custom CSS.
  - From Growth: certificates, bulk student imports, removing Teachable branding, the API, webhooks and Zapier.
  - Third-party integrations: 1 / 3 / 5 / unlimited.
- **Students who didn't buy cost extra** ([teachable.com/legal/usage-fees](https://teachable.com/legal/usage-fees), updated 28 Sep 2026; [teachable.com/pricing](https://teachable.com/pricing), tooltip):
  - Students who join through a paid checkout (over $0) are free and unlimited.
  - Imports, API enrolments, manual enrolments, $0 checkouts and 100% coupons count. Each plan includes 100 of these, then $0.50 per student per month.
  - This applies to schools created on or after 3 Sep 2026.
  - Older schools move to it at their first renewal on or after 30 Apr 2027.
  - Until then, older schools pay legacy imported-student fees: Starter $1.50, Builder $1.00, Growth $0.75, Advanced $0.50.
  - Video: 1 TB included, then $15 per TB.
- **Your own Stripe:** a help-centre search snippet says a custom payment gateway is on every plan, Teachable doesn't handle tax on it, and US schools pay a 2% integration fee **(unconfirmed: search snippet only, page needs sign-in)**.

**Cost working (calculation).** A $10 membership, yearly billing, US cards, Teachable Payments.

- Starter: $29 + (7.5% + 2.9%) = **$29, 10.4%, $0.30 an order** (calculation).
- Builder: **$69, 2.9%, $0.30 an order** (calculation).
- Starter against Builder: 29 + 0.104S = 69 + 0.029S, so S = 40 ÷ 0.075 = **$533 a month in sales**. Above that, Builder costs less, so both go in the chart (calculation).
- At $10,000 a month in sales (1,000 orders):
  - Ours: 20 + 360 + 300 = **$680** (calculation).
  - Starter: 29 + 1,040 + 300 = **$1,369** (calculation).
  - Builder: 69 + 290 + 300 = **$659** (calculation).
- Builder is $21 a month cheaper than us at $10,000, or $252 a year (calculation). Ours against Builder: 20 + 0.036S = 69 + 0.029S, so S = 49 ÷ 0.007 = **$7,000 a month**. Below that WithSeismic Starter costs less, above it Builder does (calculation).
- So there is **no yearly-saving hero stat** for Teachable. The hero uses other ledger facts instead.
- Not counted in the chart: the $0.50 a month for each student above 100 who didn't buy at checkout. Members who buy at checkout are free.

#### 2. What you own vs rent

- **Code:** Teachable's hosted platform. The API, webhooks and Zapier start on Growth ([teachable.com/pricing](https://teachable.com/pricing)).
- **Student data:** school owners can export users as a CSV from the Users page. The file is emailed and must be downloaded within 24 minutes ([Teachable help: Users](https://intercom.help/teachableknowledgebase/en/articles/11682398-users)). Columns:
  - user ID, name, email and phone;
  - last login, sign-up date and sign-in count;
  - number of enrolled courses, sign-up source, country and marketing opt-out;
  - affiliate code, billing address and tags.
- **Course content:** there is no native way to export a course as one unit, and support can't do one for you. Bulk downloads aren't supported. Videos, PDFs and audio download one at a time from the curriculum editor. Lesson text is copied into a word processor. User and transaction data export as CSV ([Teachable help: how to export school content and data](https://intercom.help/teachableknowledgebase/en/articles/12053250), updated 10 Oct 2026).
- **Payments:** Teachable Payments is Teachable's own processing (2.9% + 30¢ US). Whether subscriptions can move to your own Stripe isn't covered in what I could read **(unconfirmed)**.
- **Domain:** a custom domain starts on Builder ([teachable.com/pricing](https://teachable.com/pricing)).
- **Design:** custom CSS starts on Builder; removing Teachable branding starts on Growth ([teachable.com/pricing](https://teachable.com/pricing)).

#### 3. Roadmap and lock-in facts (last two years)

- **15 Jun 2025:** Basic, Pro and Pro+ retired. Schools moved between 16 Jun and 15 Jul 2025, with new prices from the first renewal on or after 29 Jun 2025. Basic became Builder, Pro became Growth and Pro+ became Advanced, and Starter was new ([Teachable help: 2025 plans](https://intercom.help/teachableknowledgebase/en/articles/11682410)).
  - Old prices (yearly/monthly): Basic $39/$59 with a 5% fee; Pro $119/$159; Pro+ $199/$249 (same source).
- **June 2025:** the free plan ended. The cancel article now says Teachable no longer offers a free plan ([Teachable help: cancel your paid school plan](https://intercom.help/teachableknowledgebase/en/articles/11682421-cancel-your-paid-school-plan)). The June 2025 date comes from Ruzuku, a competitor **(unconfirmed for the date)** ([Ruzuku on Teachable](https://www.ruzuku.com/learn/articles/export-course-content-teachable)).
- **2025:** Android app with offline mode launched, and Teachable rebranded in October 2025 ([Teachable blog: 2025 Rewind](https://teachable.com/blog/2025-rewind)).
- **3 Sep 2026:** usage fees for students who didn't buy at checkout ($0.50 a month above 100), for new schools. Older schools follow from 30 Apr 2027 ([teachable.com/legal/usage-fees](https://teachable.com/legal/usage-fees)).
- **2026:** Advanced ($309/$399 in 2025) is no longer on the pricing page, which shows Custom instead ([teachable.com/pricing](https://teachable.com/pricing)). CostBench, a third party, logs the rename on 12 Jul 2026 **(unconfirmed)**.

#### 4. Where Teachable genuinely wins

| Where | Why | Source |
|---|---|---|
| Student apps in the app stores | iOS and Android apps with offline viewing and push notifications, free on all plans | [teachable.com/mobile-app](https://teachable.com/mobile-app); [teachable.com/pricing](https://teachable.com/pricing) |
| Tax handled | Teachable calculates and remits US sales tax, EU VAT and Canadian GST on teachable:pay | [teachable.com/pricing](https://teachable.com/pricing) |
| Nothing to host | A hosted platform: no server, database or deploys | [teachable.com/pricing](https://teachable.com/pricing) |
| No developer | A 7-day trial and a course built in the browser | [teachable.com/pricing](https://teachable.com/pricing) |
| AI course drafts | Course Starter drafts a curriculum, content and sales page, on any plan | [teachable.com/ai-hub](https://teachable.com/ai-hub) |
| Cheaper at higher sales | Builder ($69, no cut) costs less than our hosting plus Stripe's 3.6% above about $7,000 a month **(calculation)** | section 1 |

#### 5. AI and agent features (with dates)

- **Course Starter:** drafts a curriculum, lesson content and a sales page, on any plan. Also a Quiz Generator, and transcription and translation in 70+ languages. Teachable credits AI content with $7.7M+ in sales since April 2024 ([teachable.com/ai-hub](https://teachable.com/ai-hub)).
- **5 Nov 2025:** Teachable MCP Server and Claude Skills announced at Thrive 2025 ([Teachable blog: 2025 Rewind](https://teachable.com/blog/2025-rewind)).
- The MCP server needs Growth or above and runs locally with an API key **(unconfirmed: help-centre search snippet only)**.

#### 6. If you leave

- Cancelling takes effect at the end of the billing cycle. The school then goes offline, admin access is limited and students lose access to content on the school ([Teachable help: cancel your paid school plan](https://intercom.help/teachableknowledgebase/en/articles/11682421-cancel-your-paid-school-plan)).
- Student subscriptions are not stopped by cancelling. They "may continue for up to 30 days after your plan ends". To stop them sooner, cancel them from the Sales page (same source).
- Content and settings are kept while offline, but Teachable "cannot guarantee content accessibility indefinitely" (same source).
- Users and transactions come out as CSV. Courses don't export as a unit: files one at a time, text by copy and paste ([Teachable help: export school content and data](https://intercom.help/teachableknowledgebase/en/articles/12053250)).
- **What WithSeismic Starter reads** (repo: `docs/handbook/40-courses.md`, `packages/contracts/src/course-import.ts`, `docs/prds/99-courses.md`):
  - Admin → Courses → Import (`/admin/courses/import`) brings a course or its students from Kajabi or Teachable: a CSV up to 6 MB, or the lessons' video links pasted one per line.
  - Check is a dry run that writes nothing.
  - Columns are read by name, several names per field, so a sheet laid out by hand works too.
  - Teachable course sheet columns: Course, Section, Lecture, Lecture Text, Video URL, Duration, Free Preview. Teachable student file columns: Name, Email, Course, Enrolled At, Percent Complete, Completed At.
  - PRD 99 notes that neither platform exports a course's curriculum as a CSV, and the student columns haven't been checked against a real Teachable file yet. So the page says "a sheet" or "video links" for courses, and doesn't name Teachable's export as a file it reads directly.
  - Each student gets an account, an enrolment and the lessons they'd finished. Nobody is emailed unless "Invite them by email" is ticked.
  - YouTube, Vimeo and Loom links play in the lesson; other video links are kept as links.

---

### Thinkific

#### 1. Pricing

USD prices: Start and Grow from Thinkific's help article on the 2026 update ([Thinkific: 2026 plan pricing update](https://support.thinkific.com/hc/en-us/articles/41582716364567)); the full grid from the 8 Dec 2026 Wayback copy of [thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/) (see the region warning). Yearly billing saves 25% (help article). No free plan: a 30-day free trial instead ([thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/), FAQ).

| Plan | Yearly billing (a month) | Monthly billing | Thinkific's transaction fee (Thinkific Payments) | Notes |
|---|---|---|---|---|
| Start | $82 ($978 a year) | $109 | 0% | Unlimited courses, cohorts and coaching, quizzes and certificates, bundles, upsells, payment plans, memberships and subscriptions, custom domain, 1 community, 2 admins |
| Grow | $164 ($1,968 a year) | $219 | 0% | Adds removing branding, 3 communities, bulk enrolment and imports, B2B invoicing, API and webhooks, 6 admins |
| Expand | $374 | $499 | 0% | Adds 10 communities, 1,000 GB bandwidth, email white-labelling, 15 admins |
| Plus | Contact sales | Contact sales | 0% | Adds the AI teaching assistant, SSO and SCORM |

- **Add-on:** Branded Mobile App, $199 a month, included on select Plus plans ([thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/)).
- **Basic** ($54 monthly, $40 yearly after the 2026 update) is in the help article but not on the pricing page ([Thinkific: 2026 plan pricing update](https://support.thinkific.com/hc/en-us/articles/41582716364567)). Pricingsaas, a third party, says it was discontinued in October 2026 **(unconfirmed)**.
- **Thinkific Payments fees, United States** (processing in partnership with Stripe) ([Thinkific: Thinkific Payments fees](https://support.thinkific.com/hc/en-us/articles/1500012376321)):
  - Cards: 2.9% + $0.30. Apple Pay and Google Pay at the same rate.
  - +1.5% for international cards; +1% for currency conversion.
  - **+0.7% on subscriptions and payment plans.**
  - **Sales Tax & VAT fee: 0.5%** on every non-zero sale where the student is in the US, Canada, UK, EU or Switzerland, even at a 0% rate, charged on the total including tax.
  - Cash App, Link and Amazon Pay 3.9% + $0.30; buy now pay later 6.5% + $0.30; bank redirects 3.9% + $0.30; invoices 0.4% (max $5).
  - Payouts in 2 business days; Instant Payout 1.5%. Fees aren't returned on refunds.
- **US sales tax is mandatory.** On TCommerce (Thinkific Payments), US and Canadian sales tax is on by default and required. Thinkific calculates, collects and remits it under its own tax ID, as a marketplace facilitator. UK, EU and Swiss VAT is optional: Thinkific calculates and collects it, and the creator remits it ([Thinkific: TCommerce sales tax](https://support.thinkific.com/hc/en-us/articles/13769059862551)).
- **Your own Stripe costs extra** ([Thinkific: third-party payment gateway fee](https://support.thinkific.com/hc/en-us/articles/22383950439575)):
  - Basic 5%, Start 2%, Grow 1%, Expand 0.5%, Plus none, on the first $1M a year.
  - From 3 Jul 2024 in the US, Canada and the UK; from 6 Nov 2024 in the EU.
  - TCommerce tools work only on Thinkific Payments.

**Cost working (calculation).** A $10 membership, yearly billing, US cards, Thinkific Payments.

- Start: $82 + (2.9% + 0.7% subscriptions + 0.5% US sales tax fee) = **$82, 4.1%, $0.30 an order** (calculation). The 0.5% is charged on the total including tax, so this slightly understates it.
- Grow has the same fees at $164, so it never costs less than Start. One bar only (calculation).
- At $10,000 a month in sales (1,000 orders):
  - Ours: 20 + 360 + 300 = **$680** (calculation).
  - Start: 82 + 410 + 300 = **$792** (calculation).
  - Difference: $112 a month, × 12 = **$1,344 a year less on WithSeismic Starter** (calculation).
- WithSeismic Starter costs less at every level of sales: a lower monthly figure and a lower percentage (calculation).

#### 2. What you own vs rent

- **Code:** Thinkific's hosted platform. The API and webhooks start on Grow ([thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/)).
- **What exports** ([Thinkific: how can I export my content?](https://support.thinkific.com/hc/en-us/articles/360056548394)):
  - Users from the Users report, leads, per-course progress reports, quiz and survey results.
  - Orders, transactions, payouts and disputes.
  - Themes, affiliates' commissions and analytics tables.
- **What doesn't export:** there's no whole-site export and no way to export a course as one file. Lesson files download one by one, and text, quiz and survey lessons are copied by hand. Community posts, comments and reactions, course reviews and quiz questions can't be exported (same source).
- **Payments:** Thinkific Payments by default. Your own Stripe costs 2% more on Start ([Thinkific: third-party gateway fee](https://support.thinkific.com/hc/en-us/articles/22383950439575)). Whether Thinkific Payments subscriptions can move out isn't stated **(unconfirmed)**.
- **Domain:** a custom domain on Start; it stops working when a paid plan is cancelled ([Thinkific: cancel your subscription](https://support.thinkific.com/hc/en-us/articles/360030721453)).

#### 3. Roadmap and lock-in facts (last two years)

- **3 Jul 2024 (US, Canada, UK) and 6 Nov 2024 (EU):** the third-party gateway fee began, and the Free plan lost third-party gateways ([Thinkific: third-party gateway fee](https://support.thinkific.com/hc/en-us/articles/22383950439575)).
- **No free plan:** the pricing FAQ now offers a 30-day trial instead ([thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/)). Third parties disagree on when the free plan closed **(unconfirmed date)**.
- **13 Aug 2026:** prices rose about 10% on Basic, Start, Grow, Legacy Pro and Fixed Growth, from the first bill on or after that date. Thinkific calls it its "first subscription price increase since 2022". Expand didn't change ([Thinkific: 2026 plan pricing update](https://support.thinkific.com/hc/en-us/articles/41582716364567)).
  - Start: $99 → $109 monthly, $74 → $82 yearly.
  - Grow: $199 → $219 monthly, $149 → $164 yearly.
  - Basic: $49 → $54 monthly, $36 → $40 yearly.

#### 4. Where Thinkific genuinely wins

| Where | Why | Source |
|---|---|---|
| Students' app in the stores | The Thinkific Mobile App on iOS and Android, on Start and above, with courses, communities, DMs and live events; a branded app for $199 a month | [Thinkific: mobile app](https://support.thinkific.com/hc/en-us/articles/10664253689367); [thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/) |
| US sales tax remitted | Thinkific collects and remits US and Canadian sales tax as marketplace facilitator, for a 0.5% fee | [Thinkific: TCommerce sales tax](https://support.thinkific.com/hc/en-us/articles/13769059862551); [fees](https://support.thinkific.com/hc/en-us/articles/1500012376321) |
| Nothing to host | Hosted on Thinkific, on AWS with a replicated standby | [Thinkific: export my content](https://support.thinkific.com/hc/en-us/articles/360056548394) |
| No developer | "You don't need to be a developer", says the pricing FAQ, with a 30-day trial | [thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/) |
| Communities with events | Discussions, groups and events; one community on Start, three on Grow | [thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/) |

#### 5. AI and agent features (with dates)

- **AI at Thinkific page** (published 11 Jun 2026, modified 3 Nov 2026): Thinker, an AI teaching assistant that answers learners from your course content; a course outline generator; AI analytics summaries; AI landing pages ([thinkific.com/features/ai-at-thinkific](https://www.thinkific.com/features/ai-at-thinkific/)). The AI teaching assistant is listed under Plus ([thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/)).
- **Course Outline Generator** is named in the pricing FAQ ([thinkific.com/pricing](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/)).
- **Thinkific MCP:** Plus plans only, in beta, rolling out. It works with Claude now; ChatGPT is in closed beta. It reads courses, learners, enrolments, bundles and products, not billing. It connects with OAuth, no API key ([Thinkific: introducing the Thinkific MCP](https://support.thinkific.com/hc/en-us/articles/41120594632343)). Launch date not stated.

#### 6. If you leave

- Cancelling stops future plan payments. Paid features end at the end of the billing cycle, and add-ons stop at once. You lose the admin, products, pages and the order and user tables ([Thinkific: cancel your subscription](https://support.thinkific.com/hc/en-us/articles/360030721453)).
- Enrolled students keep access and keep being charged, but you can't edit their subscriptions, course content or communities. Thinkific tells you to cancel recurring payments before you cancel. The mobile app stops working for your students (same source).
- On Thinkific Payments, students on subscriptions keep being billed after a downgrade. On your own Stripe they keep being billed, but cancelling from their dashboard doesn't reach Stripe ([Thinkific: student subscriptions if I cancel](https://support.thinkific.com/hc/en-us/articles/360058811293)).
- Exports and gaps as in section 2. WithSeismic Starter has no Thinkific importer. Courses come over as video links or a sheet laid out with the importer's columns, and students as a sheet with those columns (see Teachable, section 6).

---

### Podia

#### 1. Pricing

All from [podia.com/pricing](https://www.podia.com/pricing). There is no free plan: a 14-day trial, no card needed. Refunds within 72 hours of a payment; no partial refunds on yearly plans.

| Plan | Yearly billing (a month) | Billed yearly | Monthly billing | Podia's transaction fee | Email subscribers included | Products | Videos | Spaces |
|---|---|---|---|---|---|---|---|---|
| Mover | $42 | $504 | $49 | **5%** | 100 | 50 | 500 | 25 |
| Shaker | $84 | $1,008 | $99 | none | 500 | 150 | 1,000 | 100 |
| Earthquaker | $150 | $1,800 | $179 | none | 1,000 | unlimited | unlimited | unlimited |

- **Mover takes a cut:** "On the Mover plan, we charge a 5% transaction fee." It's deducted from each sale before payout, on monthly and yearly Mover alike ([podia.com/pricing](https://www.podia.com/pricing); [Podia help: transaction fees](https://help.podia.com/en/articles/11371138-understanding-podia-transaction-fees)).
- **Shaker adds:** affiliate marketing, upsells, PayPal, Zapier and one assistant. Earthquaker has unlimited assistants ([podia.com/pricing](https://www.podia.com/pricing)).
- **Every plan:** community, courses (drip, quizzes, certificates), downloads, coaching, live and in-person events, website and blog, custom domain, landing pages, Podia AI tools, sales tax for 230 countries, 20+ currencies, checkout, migration help, email and chat support, unlimited customers ([podia.com/pricing](https://www.podia.com/pricing)).
- **Processing:** your own Stripe or PayPal at "2.9% + 30¢", which varies by location ([podia.com/pricing](https://www.podia.com/pricing), FAQ). Funds go to your connected Stripe account, one platform at a time ([Podia help: connect Stripe](https://help.podia.com/en/articles/11321150), 13 May 2026). Podia is not the processor.
- **Stripe Billing's 0.7%:** Podia doesn't say whether it applies to subscriptions it creates in your Stripe account **(unconfirmed)**. The chart leaves it out, as the Circle and Ghost entries do for their own-Stripe plans.
- **Tax:** Podia works out tax at checkout, through Quaderno, for places where you're registered. "Podia doesn't file or remit your sales taxes for you." It is not merchant of record ([Podia help: sales tax](https://help.podia.com/en/articles/11370382)).
- **Migration:** Podia moves up to 50 products for you on Mover, or 150 on Shaker and Earthquaker. That covers course files and text, downloads, customer emails, and free community and membership subscribers ([podia.com/pricing](https://www.podia.com/pricing), FAQ).

**Cost working (calculation).** A $10 membership, yearly billing, US cards, your own Stripe.

- Mover: $42 + (5% + 2.9%) = **$42, 7.9%, $0.30 an order** (calculation).
- Shaker: **$84, 2.9%, $0.30 an order** (calculation).
- Mover against Shaker: 42 + 0.079S = 84 + 0.029S, so S = 42 ÷ 0.05 = **$840 a month**. Above that, Shaker costs less, so both go in the chart (calculation).
- At $10,000 a month in sales (1,000 orders):
  - Ours: 20 + 360 + 300 = **$680** (calculation).
  - Mover: 42 + 790 + 300 = **$1,132** (calculation).
  - Shaker: 84 + 290 + 300 = **$674** (calculation).
- Shaker is $6 a month cheaper than us at $10,000, or $72 a year (calculation). Ours against Shaker: 20 + 0.036S = 84 + 0.029S, so S = 64 ÷ 0.007 ≈ **$9,143 a month** (calculation). If Stripe Billing's 0.7% did apply on Podia, Shaker would be 3.6% and $744 at $10,000 (calculation).
- Mover costs more than WithSeismic Starter at every level of sales (calculation).
- So there is **no yearly-saving hero stat** for Podia.

#### 2. What you own vs rent

- **Code:** Podia's hosted platform ([podia.com/pricing](https://www.podia.com/pricing)).
- **Contacts:** export the whole audience or a filtered segment from Admin → Audience as a CSV, emailed when ready. Columns: sign-up date, name, email, address, phone, start date and subscription status. No tags column ([Podia help: exporting your contacts](https://help.podia.com/en/articles/11370285-exporting-your-contacts)).
  - Each product's customers export from its menu, active enrolments only. Waitlists export too (same source).
- **Sales:** export from the invoices page ([Podia help: viewing and exporting your sales](https://help.podia.com/en/articles/11371040-viewing-and-exporting-your-sales)). Since 5 Jun 2026, by date range ([changelog.podia.com](https://changelog.podia.com/en)).
- **Payments:** your own Stripe account. If you disconnect Stripe, existing subscriptions stay tied to the old account and keep charging, but Podia can't manage them. They can't be transferred to a new Stripe account, so cancel them first ([Podia help: disconnecting Stripe](https://help.podia.com/en/articles/11370303)).
- **Domain:** custom domain on every plan ([podia.com/pricing](https://www.podia.com/pricing)).

#### 3. Roadmap and lock-in facts (last two years)

- **14 Oct 2024:** free plan removed, replaced by a trial ([Podia: why Podia is removing our free plan](https://www.podia.com/articles/why-podia-is-removing-our-free-plan)).
- **16 Mar 2026 (Wayback copy of the vendor page):** Mover was $33 yearly / $39 monthly with a 5% fee and **unlimited products**; Shaker $75 / $89; a 30-day trial ([web.archive.org copy, 2026-03-16](https://web.archive.org/web/20260316153152/https://www.podia.com/pricing)).
- **Today:** Mover is $42 / $49 with 50 products; Shaker $84 / $99; Earthquaker $150 / $179 is new; the trial is 14 days ([podia.com/pricing](https://www.podia.com/pricing)).
  - Mover's yearly price rose 27% ($33 → $42), and the monthly price 26% ($39 → $49) (calculation).
  - Pricingsaas and dupple.com, both third parties, put the change between April and June 2026 **(unconfirmed exact date)**.
- **15 Apr 2026:** early access to "the new Podia" before 2 June; then the new Podia launched with a single community feed, DMs and courses inside the community ([changelog.podia.com](https://changelog.podia.com/en)).
- **2026 changelog** ([changelog.podia.com](https://changelog.podia.com/en)):
  - Events: 27 May.
  - Shop: 5 Aug.
  - Quarterly subscriptions: 11 Sep.
  - Shopping carts: 24 Sep.
  - Affirm, Klarna and Afterpay: 30 Sep.
  - Abandoned cart recovery: 27 Oct.
  - Gift purchases: 2 Nov.
  - Certificate customisation: 23 Nov.
  - Checkout fields: 9 Dec.

#### 4. Where Podia genuinely wins

| Where | Why | Source |
|---|---|---|
| Nothing to host | Hosted platform with website, store, email and community in one plan | [podia.com/pricing](https://www.podia.com/pricing) |
| No developer | 14-day trial, no card, everything built in the browser | [podia.com/pricing](https://www.podia.com/pricing) |
| Migration done for you | Podia moves up to 50 or 150 products, customers and free subscribers | [podia.com/pricing](https://www.podia.com/pricing) |
| AI assistant in the dashboard | Podia Agent creates products and drafts lessons and campaigns | [Podia help: Podia Agent](https://help.podia.com/en/articles/17358217) |
| Cheaper at higher sales on Shaker | $84, no cut: below our cost above about $9,143 a month **(calculation)** | section 1 |

#### 5. AI and agent features (with dates)

- **28 Sep 2026:** "A new way to work in Podia: just ask your AI", the Podia MCP ([changelog.podia.com](https://changelog.podia.com/en)). It's on all plans and covers products, courses, pages, emails and sales, but not video upload ([Podia help: MCP](https://help.podia.com/en/articles/16665832), 28 Sep 2026).
- **7 Oct 2026:** "Meet Podia Agent" ([changelog.podia.com](https://changelog.podia.com/en)). It's an AI built into the admin that creates products and drafts lessons and campaigns ([Podia help: Podia Agent](https://help.podia.com/en/articles/17358217), updated 14 Oct 2026).
  - Daily messages: 3 on the trial and Mover, 15 on Shaker, 30 on Earthquaker.
  - You can bring your own API key.
- **Mobile app:** third-party reviews (Foundry, GroupApp) say Podia has no native app **(unconfirmed)**. Kept off the page.

#### 6. If you leave

- The site goes offline at once, and customers lose access to what they bought. You lose the dashboard ([Podia help: what happens when I cancel](https://help.podia.com/en/articles/11370476-what-happens-when-i-cancel-my-account)).
- Customers' subscriptions and payment plans bill until the end of your Podia billing period. Then future charges stop, if Stripe is still connected. Cancelled subscriptions can't be reinstated (same source).
- Data is kept 180 days, and returns only if you pay for a plan again. After that it's gone. Export before cancelling (same source).
- Contacts and sales export as CSV (section 2). WithSeismic Starter has no Podia importer. Courses come over as video links or a sheet laid out with the importer's columns, students as a sheet with those columns, and other lists by hand.

---

### Sources (read 2026-12-09)

**Teachable**
- [Teachable pricing](https://teachable.com/pricing)
- [Teachable usage fees](https://teachable.com/legal/usage-fees)
- [Teachable Payments](https://teachable.com/teachable-payments)
- [Teachable mobile app](https://teachable.com/mobile-app)
- [Teachable AI hub](https://teachable.com/ai-hub)
- [Teachable blog: 2025 Rewind](https://teachable.com/blog/2025-rewind)
- [Teachable help: 2025 plans](https://intercom.help/teachableknowledgebase/en/articles/11682410)
- [Teachable help: Users (export CSV)](https://intercom.help/teachableknowledgebase/en/articles/11682398-users)
- [Teachable help: how to export school content and data](https://intercom.help/teachableknowledgebase/en/articles/12053250)
- [Teachable help: cancel your paid school plan](https://intercom.help/teachableknowledgebase/en/articles/11682421-cancel-your-paid-school-plan)
- [Ruzuku on exporting from Teachable (third party, a competitor)](https://www.ruzuku.com/learn/articles/export-course-content-teachable)

**Thinkific**
- [Thinkific pricing (live, served in euros)](https://www.thinkific.com/pricing/)
- [Thinkific pricing, Wayback copy of 8 Dec 2026 (USD)](https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/)
- [Thinkific: 2026 plan pricing update](https://support.thinkific.com/hc/en-us/articles/41582716364567)
- [Thinkific: Thinkific Payments fees](https://support.thinkific.com/hc/en-us/articles/1500012376321)
- [Thinkific: TCommerce sales tax](https://support.thinkific.com/hc/en-us/articles/13769059862551)
- [Thinkific: third-party payment gateway fee](https://support.thinkific.com/hc/en-us/articles/22383950439575)
- [Thinkific: how can I export my content?](https://support.thinkific.com/hc/en-us/articles/360056548394)
- [Thinkific: cancel your Thinkific subscription](https://support.thinkific.com/hc/en-us/articles/360030721453)
- [Thinkific: student subscriptions if I cancel my plan](https://support.thinkific.com/hc/en-us/articles/360058811293)
- [Thinkific: get started with the mobile app](https://support.thinkific.com/hc/en-us/articles/10664253689367)
- [Thinkific: introducing the Thinkific MCP](https://support.thinkific.com/hc/en-us/articles/41120594632343)
- [AI at Thinkific](https://www.thinkific.com/features/ai-at-thinkific/)

**Podia**
- [Podia pricing](https://www.podia.com/pricing)
- [Podia pricing, Wayback copy of 16 Mar 2026](https://web.archive.org/web/20260316153152/https://www.podia.com/pricing)
- [Podia help: understanding transaction fees](https://help.podia.com/en/articles/11371138-understanding-podia-transaction-fees)
- [Podia help: connect Stripe](https://help.podia.com/en/articles/11321150)
- [Podia help: disconnecting Stripe](https://help.podia.com/en/articles/11370303)
- [Podia help: sales tax](https://help.podia.com/en/articles/11370382)
- [Podia help: exporting your contacts](https://help.podia.com/en/articles/11370285-exporting-your-contacts)
- [Podia help: viewing and exporting your sales](https://help.podia.com/en/articles/11371040-viewing-and-exporting-your-sales)
- [Podia help: what happens when I cancel my account](https://help.podia.com/en/articles/11370476-what-happens-when-i-cancel-my-account)
- [Podia help: Podia Agent](https://help.podia.com/en/articles/17358217)
- [Podia help: Podia MCP](https://help.podia.com/en/articles/16665832)
- [Podia changelog](https://changelog.podia.com/en)
- [Podia: why Podia is removing our free plan](https://www.podia.com/articles/why-podia-is-removing-our-free-plan)

**Ours**
- [Stripe pricing](https://stripe.com/pricing)
- [Stripe Billing pricing](https://stripe.com/billing/pricing)
- Repo: `docs/handbook/40-courses.md`, `docs/handbook/41-newsletter.md`, `docs/handbook/27-audience.md`, `packages/contracts/src/course-import.ts`, `docs/prds/99-courses.md`

---

# 2. Community and commerce: Mighty (Mighty Networks), Patreon and Gumroad

Research for PRD 115 part B. Everything below was read on the live web on **2026-12-09** unless a line says otherwise. Prices are in USD. Vendor pages come first; third-party pages are labelled. **(unconfirmed)** means only one secondary source, or none. **(calculation)** means a figure worked out here.

Cost chart formula (from the brief): ours = 20 + 3.6% × sales + (sales ÷ 10) × 0.30; theirs = monthly + percent% × sales + (sales ÷ 10) × perOrder. Each is rounded to whole dollars, and the yearly difference is (theirs − ours) × 12. At $10,000 a month, ours = 20 + 360 + 300 = **$680 a month** **(calculation)**.

---

### Mighty (formerly Mighty Networks)

**Name.** The site, the title of the llms.txt file and the og:site_name all say "Mighty" ([onmighty.com/llms.txt](https://www.onmighty.com/llms.txt); [onmighty.com/pricing](https://www.onmighty.com/pricing)). mightynetworks.com/pricing now redirects with a 301 to onmighty.com/pricing (seen when fetched on 2026-12-09). The archived pricing page still had og:site_name "Mighty Networks" on 18 Nov 2026 ([Wayback, 18 Nov 2026](https://web.archive.org/web/20261118083422/https://www.mightynetworks.com/pricing)) and had "Mighty" on 6 Dec 2026 ([Wayback, 6 Dec 2026](https://web.archive.org/web/20261206010208/https://www.onmighty.com/pricing)). So the rename happened between those two dates **(calculation, from two archived snapshots; Mighty gives no date: unconfirmed)**. The docs still use "Mighty Networks" in places, such as the Terms of Use link ([docs: member data](https://docs.onmighty.com/for-hosts/analytics-and-integrations/can-i-download-my-member-data)). The entry uses key `mighty-networks` and name "Mighty".

#### 1. Pricing

Plans and prices: [onmighty.com/pricing](https://www.onmighty.com/pricing), [onmighty.com/_llms/pricing.md](https://www.onmighty.com/_llms/pricing.md) (which says "read from Mighty's billing plans on 2026-12-09") and [onmighty.com/agents.md](https://www.onmighty.com/agents.md).

| Plan | Annual billing (a month) | Monthly billing | Mighty's cut ("revenue share") | Mighty Credits a month | Storage | Livestream hours / viewers |
|---|---|---|---|---|---|---|
| Starter | $79 ($950/year) | $95 | 2% | 2,500 | 200 GB | 20 h / 100 |
| Momentum | $209 ($2,510/year) | $251 | 1% | 5,000 | 500 GB | 30 h / 200 |
| Path to Pro | $419 ($5,030/year) | $503 | 1% | 10,000 | 1 TB | 40 h / 1,000 |
| Mighty Pro | custom | custom | 0.5% | 25,000 | 5 TB | 50 h / 3,000 |

- **Annual billing** gives "2 months free". Every plan starts with a 14-day free trial, and no card is needed ([onmighty.com/pricing FAQ](https://www.onmighty.com/pricing); [_llms/pricing.md](https://www.onmighty.com/_llms/pricing.md)).
- **Every plan** includes unlimited members and Spaces ([pricing FAQ](https://www.onmighty.com/pricing)).
- **Starter includes:** community, courses, events, livestreaming, a custom domain, a marketing website with unlimited landing pages, chat, gamification, and delivery on the Mighty web, iOS and Android apps ([pricing feature table](https://www.onmighty.com/pricing)).
- **Momentum adds:** workflows without limits, "Connect Claude and ChatGPT (via MCP)", and "Build Your Own Tools (via API)" ([pricing](https://www.onmighty.com/pricing)). The Admin REST API is on Momentum, Path to Pro and Mighty Pro ([agents.md](https://www.onmighty.com/agents.md)).
- **Path to Pro adds:** group success coaching, live onboarding, and a "Digital Twin trained on your content" ([pricing](https://www.onmighty.com/pricing)). A custom email domain needs Path to Pro or higher ([docs: own web domain](https://docs.onmighty.com/for-hosts/admin-and-moderation/can-i-use-my-own-web-domain-with-mighty-networks)).
- **Mighty Pro adds:** your own branded iOS and Android apps, presented under your own developer accounts, with weekly app builds; Mighty's team handles the Apple and Google approvals ([pricing feature table](https://www.onmighty.com/pricing)).
- **Mighty Credits:** they power Cohost, and from Momentum up also the MCP and API connections. When you run out, Cohost, the API and MCP pause until next month, or you buy more at $5 per 1,000 ([pricing FAQ](https://www.onmighty.com/pricing)).
- **Migration:** "Free Migration on Every Plan" ([pricing](https://www.onmighty.com/pricing)).
- **Transaction fee, current plans:** Starter 2%, Momentum 1%, Path to Pro 1%, Mighty Pro 0.5%. It is taken from your earnings in your connected Stripe account, not charged to members ([docs: transaction fee](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee)).
- **Transaction fee, legacy plans:** Explore 5%, Launch 2%, Scale 1%, Growth 0.5%. During a free trial it is 5% ([same page](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee)).
- **Processing:** Stripe processes all web payments, through the host's own connected Stripe account. Mighty says Stripe and card companies take "typically between 2.5% and 5%". PayPal is not supported ([docs: transaction fee](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee); [docs: connect Stripe](https://docs.onmighty.com/for-hosts/payments-and-access/how-do-i-connect-and-disconnect-stripe-to-my-mighty-network)).
- **US card rate** used for the chart: Stripe's standard 2.9% + 30¢, the same rate the brief uses for us.
- **Stripe Billing's 0.7%:** whether it applies to Mighty's subscriptions in the host's Stripe account is **(unconfirmed)**. Mighty's pages don't say. It is left out, as Circle's entry leaves it out.
- **iOS:** purchases go through Apple's in-app purchase. Apple takes 15%, and Mighty adds no transaction fee on iOS. There are no Stripe fees on those purchases, and hosts can raise the iOS price to cover Apple's cut ([docs: transaction fee](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee)).
- **Tax:** the host is responsible. Mighty integrates with Quaderno, which you buy separately. Apple handles tax on iOS purchases ([docs: taxes](https://docs.onmighty.com/for-hosts/payments-and-access/how-do-taxes-work-with-my-mighty-network)).

**Cost for the chart** (a $10 membership, annual billing, US cards) **(calculation)**:

- **Starter:** monthly 79; percent 2 + 2.9 = **4.9**; perOrder **0.3**. At $10,000 a month: 79 + 490 + 300 = **$869**. Against ours ($680), that is $189 a month, **$2,268 a year**.
- **Momentum** (second bar): monthly 209; percent 1 + 2.9 = **3.9**; perOrder **0.3**. At $10,000 a month: 209 + 390 + 300 = $899.
- **Where Momentum wins:** Momentum is cheaper than Starter when 0.01 × sales > 130, that is above **$13,000 a month** in sales (inside the chart's $1,000–$50,000 range).

#### 2. What you own vs rent

- **Code:** Mighty's hosted platform. Custom work goes through the Admin REST API and the Headless GraphQL API, on Momentum and up ([agents.md](https://www.onmighty.com/agents.md)). API and MCP calls use monthly credits and pause when the credits run out ([pricing FAQ](https://www.onmighty.com/pricing)).
- **Members:** from Starter up (Launch on legacy plans), the host can download member data as an Excel (.xlsx) file. It covers the whole community, a single Space or a paid Plan, and includes member ID, names, email, verified status, membership type and opt-outs. You have to agree not to sell or share the data ([docs: member data](https://docs.onmighty.com/for-hosts/analytics-and-integrations/can-i-download-my-member-data)).
- **Payments:**
  - The host connects their own Stripe account, and Mighty never stores card details ([docs: connect Stripe](https://docs.onmighty.com/for-hosts/payments-and-access/how-do-i-connect-and-disconnect-stripe-to-my-mighty-network)).
  - Plans must be managed only in Mighty, never in Stripe. Changing them in Stripe can lose subscribed members and delete plans (same page).
  - You can't switch Stripe accounts yourself, and existing subscribers stay on the Stripe account where they first subscribed. Switching goes through support (same page).
  - If you turn payments off and on again, you need a new Stripe account (same page).
- **Domain:** a custom domain from Starter. A custom email domain only from Path to Pro, $419 a month on annual billing ([docs: own web domain](https://docs.onmighty.com/for-hosts/admin-and-moderation/can-i-use-my-own-web-domain-with-mighty-networks); [pricing](https://www.onmighty.com/pricing)).
- **Apps:**
  - Members use the shared Mighty app from the App Store and Google Play ([docs: does Mighty have an app](https://docs.onmighty.com/for-hosts/setting-up-your-network/does-mighty-networks-have-an-app)).
  - Your own branded apps come only with Mighty Pro ([pricing](https://www.onmighty.com/pricing)).
  - On iOS, plan prices come from Apple's preset list, only monthly and annual plans are possible, and Apple reviews each plan first ([docs: iOS and Android](https://docs.onmighty.com/for-hosts/payments-and-access/why-do-the-ios-and-android-apps-work-differently-from-web)).

#### 3. Roadmap and lock-in facts

- **20 Dec 2024 (archived pricing page):** the plans were Community at $41 a month, Courses at $99 and Business at $179 (annual billing), plus Path to Pro ([Wayback, 20 Dec 2024](https://web.archive.org/web/20241220044538/https://www.mightynetworks.com/pricing)).
- **9 Feb 2026:** "Improved Plan Restrictions" started enforcing limits on hosts, moderators and Spaces by plan. Networks already over a limit can't add more until they're back within it ([changelog](https://www.onmighty.com/changelog)).
- **13 Aug, 25 Oct and 18 Nov 2026 (archived pricing pages):** the plans were Launch at $79 a month ($950 a year), Scale at $179 and Growth at $354, with transaction fees of 2%, 1% and 0.5% ([Wayback, 13 Aug 2026](https://web.archive.org/web/20260813124040/https://www.mightynetworks.com/pricing); [Wayback, 25 Oct 2026](https://web.archive.org/web/20261025060037/https://www.mightynetworks.com/pricing); [Wayback, 18 Nov 2026](https://web.archive.org/web/20261118083422/https://www.mightynetworks.com/pricing)).
- **By 6 Dec 2026:** the plans were Starter, Momentum and Path to Pro, under the name Mighty ([Wayback, 6 Dec 2026](https://web.archive.org/web/20261206010208/https://www.onmighty.com/pricing)). Mighty's docs now call Explore, Launch, Scale and Growth "legacy plans" ([docs: transaction fee](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee)).
- **What changed:**
  - **0.5% cut:** it used to come with Growth at $354 a month. On the current plans it is only on Mighty Pro, at custom pricing. Path to Pro, at $419, takes 1% ([Wayback, 18 Nov 2026](https://web.archive.org/web/20261118083422/https://www.mightynetworks.com/pricing); [docs: transaction fee](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee)).
  - **1% plan with the API and MCP:** it went from $179 (Scale) to $209 (Momentum) a month on annual billing **(calculation, comparing the archived and live pages)**.
  - **When:** the exact date of the change is **(unconfirmed)**.
- **Course videos and storage:** on every current plan, course videos count toward the community's storage limit. Older plans with unlimited course videos are not affected. The date is not given ([docs: downgrade or cancel](https://docs.onmighty.com/for-hosts/admin-and-moderation/how-do-i-downgrade-or-cancel-my-plan)).
- **20 Jul 2026:** the Scale plan's "Limited API Access" was renamed "API and MCP Access", and Mighty Pro's live chat option was removed. Source is third party: [pricingsaas](https://pricingsaas.com/news/article/mighty-networks-rebrands-scale-plan-api-access-as-mcp-support-trims-mighty-pro-s-live-chat-option) **(unconfirmed)**.
- **Moving paying members in:** Mighty says you can't transfer memberships or create accounts for paying members from another platform. It suggests a free trial longer than their remaining subscription ([docs: move paying members](https://docs.onmighty.com/for-hosts/payments-and-access/how-can-i-move-paying-members-from-another-platform-to-mighty-networks)).

#### 4. Where Mighty genuinely wins

| Row | Fact |
|---|---|
| Members' app in the stores | The Mighty app on iOS and Android is on every plan. Mighty says over 65% of engagement happens on mobile ([docs: app](https://docs.onmighty.com/for-hosts/setting-up-your-network/does-mighty-networks-have-an-app); [pricing](https://www.onmighty.com/pricing)). Mighty Pro adds branded apps under your own developer accounts, and Mighty's team handles store approvals ([pricing](https://www.onmighty.com/pricing)) |
| Livestreaming built in | 20 hours a month and 100 viewers a stream on Starter, up to 50 hours and 3,000 viewers on Mighty Pro ([pricing](https://www.onmighty.com/pricing)). We play a YouTube or Vimeo stream link in the event's room and host no video (repo: docs/handbook/45-community.md) |
| AI assistant built in | Cohost on every plan, with Mighty Credits ([agents.md](https://www.onmighty.com/agents.md); [pricing](https://www.onmighty.com/pricing)). It creates Spaces, Collections and Plans (7 May 2026), outlines courses (13 Oct 2026) and builds Workflows (16 Nov 2026) ([changelog](https://www.onmighty.com/changelog)) |
| Nothing to host | Hosted platform with web, iOS and Android apps ([pricing](https://www.onmighty.com/pricing)) |
| Set up without a developer | Free migration on every plan ([pricing](https://www.onmighty.com/pricing)). Cohost gives setup guidance ([agents.md](https://www.onmighty.com/agents.md)) |

#### 5. AI and agent features (with dates, all from the [changelog](https://www.onmighty.com/changelog) unless noted)

- **20 Mar 2026:** Cohost moved into a side panel on web.
- **7 May 2026:** Cohost can create Spaces, Collections and Plans. On **14 May** it came to mobile.
- **3 Jun 2026:** semantic search and AI search summaries.
- **6 Jul 2026:** Network MCPs connect a community to ChatGPT, Claude, Gemini and others, on the Scale plan and up.
- **27 Jul 2026:** embeds from a Lovable library match the community's theme.
- **3 Aug 2026:** Cohost approval cards.
- **17 Aug 2026:** the Headless API reached general release, on Scale and up.
- **24 Aug 2026:** 19 more Cohost actions.
- **7 Sep 2026:** better AI-generated images, and Cohost can work with uploaded images.
- **14 Sep 2026:** 22 more Cohost tools.
- **9 Oct 2026:** Brand Direction, a brief for all AI image generation; the Mighty API matches the Admin API; 17 more Cohost tools.
- **13 Oct 2026:** Instant Outline turns an idea into a course outline in Cohost.
- **19 Oct 2026:** 47 more actions through Mighty MCP, with approval controls.
- **2 Nov 2026:** Cohost groups up to 25 actions into one approval card.
- **16 Nov 2026:** Automations are now Workflows, and Cohost can build them for you to approve.
- **30 Nov 2026:** a "Year in Review" skill that uses the community's MCP.
- **Current plans** ([pricing](https://www.onmighty.com/pricing); [agents.md](https://www.onmighty.com/agents.md), last verified 2026-11-25):
  - Cohost is on every plan.
  - Claude and ChatGPT through MCP, and the API, need Momentum and up.
  - The Digital Twin needs Path to Pro and up.
  - A member community MCP is available once the host turns it on.
  - There is a public marketing MCP and a docs MCP.

#### 6. If you leave

- **Members:** download them as an .xlsx file, from Starter up ([docs: member data](https://docs.onmighty.com/for-hosts/analytics-and-integrations/can-i-download-my-member-data)).
- **Paying members:**
  - Their subscriptions live in your own connected Stripe account, and existing subscribers stay on the account they joined on ([docs: connect Stripe](https://docs.onmighty.com/for-hosts/payments-and-access/how-do-i-connect-and-disconnect-stripe-to-my-mighty-network)).
  - Mighty says to manage plans only in Mighty, never in Stripe (same page).
  - No vendor page describes moving those subscriptions to another system **(unconfirmed)**. The page tells members to join again on the new site.
- **Cancelling:** your community drops to the Free Plan ([docs: downgrade or cancel](https://docs.onmighty.com/for-hosts/admin-and-moderation/how-do-i-downgrade-or-cancel-my-plan)).
- **Deleting:** you first move to the Free Plan and deactivate every paid plan. Deletion is permanent and can't be recovered. Deactivation is a request to support (same page).
- **iOS:** members who bought through Apple's in-app purchase are billed by Apple ([docs: transaction fee](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee)).

#### Hero working (Mighty)

- $10,000 a month: ours $680 (20 + 360 + 300); Starter $869 (79 + 490 + 300); difference $189 × 12 = **$2,268** **(calculation)**.
- "0%" here against Mighty's 2% on Starter and 1% on Momentum ([pricing FAQ](https://www.onmighty.com/pricing)).
- "$209": Momentum on annual billing, the first plan with Claude and ChatGPT via MCP ([pricing](https://www.onmighty.com/pricing)).

---

### Patreon

#### 1. Pricing

- **No plans.** Patreon is free to start and takes **10%** of what you earn, plus payment processing, currency conversion, payout fees and applicable taxes ([patreon.com/pricing](https://www.patreon.com/pricing)).
- **Standard plan, 10%:** for creator pages published after **4 Aug 2025**. It includes the hosted page, monthly and annual memberships, one-time sales, video hosting (up to 100 hours a month with paying fans), chats, polls, comments and insights ([Creator fees overview, updated 2026-12-09](https://support.patreon.com/hc/en-us/articles/11111747095181-Creator-fees-overview); [standard fee for new creators](https://support.patreon.com/hc/en-us/articles/36426991446797-A-standard-platform-fee-for-new-creators-effective-after-August-4-2025)).
- **Legacy plans** for pages published on or before 4 Aug 2025 and never unpublished: Founders 5% (closed to new creators since 7 May 2019), Pro 8%, Pro + Merch 11%. Unpublishing, even briefly, moves a legacy creator to the 10% plan on republishing ([Creator fees overview](https://support.patreon.com/hc/en-us/articles/11111747095181-Creator-fees-overview)).
- **The platform fee** is worked out on the payment amount, excluding sales tax (same page).
- **Processing, standard plan, USD payouts:**
  - Card or Apple Pay: **2.9% + $0.30**.
  - PayPal or Venmo: 2.9% + $0.30 in the US, 3.9% + $0.30 outside it.
  - The rate is the same at any amount. The micropayment rate for tiers of $3 or less applies only to legacy plans ([Creator fees overview](https://support.patreon.com/hc/en-us/articles/11111747095181-Creator-fees-overview)).
  - Other payout currencies cost more, for example EUR 3.4% + €0.35 and GBP 3.4% + £0.35 (same page).
- **Currency conversion:** 2.5% on payments in a currency other than your payout currency ([standard fee page](https://support.patreon.com/hc/en-us/articles/36426991446797-A-standard-platform-fee-for-new-creators-effective-after-August-4-2025)).
- **Payouts:** a bank transfer through Stripe costs $0.25 for US creators. PayPal costs 1%, with a $0.25 minimum and a $20 cap. Payoneer costs $1 (same page).
- **One-time purchases:** the same fees as memberships, 5–12% by plan. Creators who sold before 22 May 2025 may keep 5% (same page).
- **Processor:** Patreon's own payments. "No need to set up Stripe" ([pricing](https://www.patreon.com/pricing)).
- **iOS:**
  - Apple's in-app purchase takes 30% on eligible iOS purchases. Patreon charges no processing fee on those, but the platform fee still applies ([Creator fees overview](https://support.patreon.com/hc/en-us/articles/11111747095181-Creator-fees-overview)).
  - In-app purchase for memberships began rolling out in Nov 2024. Funds from iOS purchases wait 75 days before payout ([iOS in-app purchases](https://support.patreon.com/hc/en-us/articles/31147260274957-What-to-expect-with-iOS-in-app-purchases)).
  - Fans in the US may use Patreon's mobile web checkout instead, which avoids Apple's fee (same page).
- **Sales tax:** Patreon is required to add sales tax or VAT to some payments as an online marketplace. In some jurisdictions creators keep their own obligations ([Sales tax requirements](https://support.patreon.com/hc/en-us/articles/360043054911-Patreon-s-Sales-Tax-Requirements)). The pricing page says Patreon handles "most applicable tax collections and remittance" ([pricing](https://www.patreon.com/pricing)).

**Cost for the chart** (a $10 membership, US cards, USD payouts) **(calculation)**:

- monthly **0**; percent 10 + 2.9 = **12.9**; perOrder **0.3**.
- Currency conversion and payout fees are left out.
- At $10,000 a month: 0 + 1,290 + 300 = **$1,590**. Against ours ($680), that is $910 a month, **$10,920 a year**.

#### 2. What you own vs rent

- **Code:** Patreon's platform. A custom domain works on the new creator page, "while Patreon still powers everything behind the scenes" ([custom domain](https://support.patreon.com/hc/en-us/articles/40759159136525-Connect-a-custom-domain-to-your-Patreon)).
- **Members:** in Creator studio → Audience, the Relationship manager downloads contacts as a CSV, filtered by paid or free and active or cancelled ([export emails](https://support.patreon.com/hc/en-us/articles/34784011795469-Exporting-your-audience-s-emails-from-Patreon)). The pricing page lists "Exportable email lists" ([pricing](https://www.patreon.com/pricing)). MailChimp's integration has ended ([export emails](https://support.patreon.com/hc/en-us/articles/34784011795469-Exporting-your-audience-s-emails-from-Patreon)).
- **Payments:** members pay Patreon, which pays you out ([pricing](https://www.patreon.com/pricing); [standard fee page, payouts](https://support.patreon.com/hc/en-us/articles/36426991446797-A-standard-platform-fee-for-new-creators-effective-after-August-4-2025)). No Stripe account of yours holds the subscriptions, so they can't move to another system **(calculation, from Patreon processing payments itself)**.
- **Domain:** custom domains, one at a time, on the new creator page ([custom domain](https://support.patreon.com/hc/en-us/articles/40759159136525-Connect-a-custom-domain-to-your-Patreon)).
- **Discovery:** creators can't opt out of the Explore tab ([how fans discover me](https://support.patreon.com/hc/en-us/articles/30306733879949-How-can-fans-discover-me-on-Patreon)).

#### 3. Roadmap and lock-in facts

- **Aug 2024:** Patreon told creators that Apple requires its in-app purchase system in the iOS app. The rollout for memberships started in **Nov 2024** ([iOS in-app purchases](https://support.patreon.com/hc/en-us/articles/31147260274957-What-to-expect-with-iOS-in-app-purchases)).
- **22 May 2025:** the cut-off for keeping the 5% one-time purchase fee ([standard fee page](https://support.patreon.com/hc/en-us/articles/36426991446797-A-standard-platform-fee-for-new-creators-effective-after-August-4-2025)).
- **16 Jun 2025:** Bloomberg reported the fee rise for new creators. Seen as a search result only, so third party and **(unconfirmed)**: [Bloomberg](https://www.bloomberg.com/news/articles/2025-06-16/patreon-raises-fees-for-new-creators-to-support-video-content).
- **4 Aug 2025:** the standard 10% plan began for pages published after this date. Pro (8%) and Pro + Merch (11%) closed to new creators ([Creator fees overview](https://support.patreon.com/hc/en-us/articles/11111747095181-Creator-fees-overview)).
- **1 Nov 2026:** every creator moved to subscription billing. Per-creation and first-of-the-month billing were switched over automatically (same page).
- **20 Aug 2026:** TechCrunch reported 30 new features, including Clips, revamped discovery, Niches communities and live Q&As. Single secondary source, **(unconfirmed)**: [TechCrunch](https://techcrunch.com/2026/08/20/patreon-launches-30-new-creator-features-including-short-form-clips-and-revamped-discovery/).
- **Unpublishing:** web and Android memberships pause. Memberships bought through iOS in-app purchase are **cancelled without automatic refunds** ([unpublish](https://support.patreon.com/hc/en-us/articles/115004487843-Stop-accepting-new-members-by-unpublishing-your-page); [iOS in-app purchases](https://support.patreon.com/hc/en-us/articles/31147260274957-What-to-expect-with-iOS-in-app-purchases)).

#### 4. Where Patreon genuinely wins

| Row | Fact |
|---|---|
| Fans who find you | The Explore tab is personalised for each fan. Quips and Collab posts spread in feeds ([how fans discover me](https://support.patreon.com/hc/en-us/articles/30306733879949-How-can-fans-discover-me-on-Patreon)). The app's Home tab is a discovery feed with recommendations ([Patreon's network](https://support.patreon.com/hc/en-us/articles/45256719857293-How-Patreon-s-network-works-for-members)). The pricing page lists "Creator-first discovery" ([pricing](https://www.patreon.com/pricing)) |
| Members' app in the stores | Patreon's iOS and Android apps, for creators and members ([using the Patreon app](https://support.patreon.com/hc/en-us/articles/360060129572-Using-the-Patreon-app)) |
| Sales tax handled | Patreon adds sales tax or VAT as a marketplace where required ([sales tax](https://support.patreon.com/hc/en-us/articles/360043054911-Patreon-s-Sales-Tax-Requirements)), and handles "most applicable tax collections" ([pricing](https://www.patreon.com/pricing)) |
| Free to start | No monthly fee. You pay only when you earn ([pricing](https://www.patreon.com/pricing)) |
| Nothing to host or set up | "No need to set up Stripe" ([pricing](https://www.patreon.com/pricing)). Native video and livestreaming are included (same page) |

#### 5. AI and agent features

- **No first-party AI generation or MCP server for creators** turned up on Patreon's pricing page or help centre **(unconfirmed: absence)**.
- **Zapier** offers a Patreon MCP; it is third party ([zapier.com/mcp/patreon](https://zapier.com/mcp/patreon)).
- **Anti-AI-scraping tools** were reported as on Patreon's roadmap by TechCrunch on 20 Aug 2026 **(unconfirmed)**.
- Nothing from this section is used on the page.

#### 6. If you leave

- **Contacts:** export them as a CSV ([export emails](https://support.patreon.com/hc/en-us/articles/34784011795469-Exporting-your-audience-s-emails-from-Patreon)).
- **Paying members:** their memberships stay with Patreon, so they join again on the new site **(calculation)**.
- **Before unpublishing:** Patreon advises telling fans, paying out your balance and downloading your payout history ([unpublish](https://support.patreon.com/hc/en-us/articles/115004487843-Stop-accepting-new-members-by-unpublishing-your-page)).
- **Unpublishing:** web and Android memberships pause, and iOS in-app memberships are cancelled without refunds (same page).
- **Deleting your account:** it can't be undone, takes up to 30 days, and you can stop it within 14 days ([account deletion](https://support.patreon.com/hc/en-us/articles/204605915-How-to-erase-your-Patreon-account-Account-Deletion)).

#### Hero working (Patreon)

- $10,000 a month: ours $680; Patreon $1,590 (0 + 1,290 + 300); difference $910 × 12 = **$10,920** **(calculation)**.
- "75 days": iOS in-app funds wait 75 days before payout ([iOS in-app purchases](https://support.patreon.com/hc/en-us/articles/31147260274957-What-to-expect-with-iOS-in-app-purchases)).

---

### Gumroad

#### 1. Pricing

- **No plans and no monthly fee.**
  - Direct sales (from your profile or links) cost **10% + $0.50** a sale. Sales through the Discover marketplace cost **30%** ([gumroad.com/pricing](https://gumroad.com/pricing)).
- **Card processing is extra on direct sales.**
  - The 10% + $0.50 "+ sales tax per transaction" doesn't include card processing (**2.9% + $0.30**) or PayPal fees ([Gumroad's fees](https://gumroad.com/help/article/66-gumroads-fees)).
  - The 30% Discover fee includes all processing (same page).
- **High-volume discount:**
  - Once paid sales in a calendar month reach $20,000, new direct sales that month cost 5% + $0.50.
  - It resets on the 1st, is automatic, and doesn't apply to the sales that reached $20,000. Discover stays at 30%.
  - Source: ([Gumroad's fees](https://gumroad.com/help/article/66-gumroads-fees)). When it started is **(unconfirmed)**.
- **Refunds:** Gumroad returns its own fee on the refunded part and keeps the processing part (same page).
- **Affiliate sales:** the fees are split in proportion to the affiliate's commission (same page).
- **Processor and merchant of record:**
  - "Gumroad is your merchant of record". It collects and remits sales tax worldwide ([pricing](https://gumroad.com/pricing); [sales tax](https://gumroad.com/help/article/121-sales-tax-on-gumroad)).
  - It has been merchant of record for every sale since **1 Jan 2025** ([indirect taxes via Discover](https://gumroad.com/help/article/325-indirect-taxes-on-sales-via-discover); [pricing](https://gumroad.com/pricing)).
  - One exception: physical products shipped into the EU are charged no VAT at checkout ([sales tax](https://gumroad.com/help/article/121-sales-tax-on-gumroad)).
- **Stripe Connect:**
  - Gumroad no longer supports new user-connected Stripe accounts, except in Brazil.
  - Existing connected accounts still pay 10% + $0.50 ([Stripe Connect](https://gumroad.com/help/article/330-stripe-connect)).
- **Payouts:**
  - The minimum is $100.
  - Weekly, monthly and quarterly schedules hold each sale for 7 days.
  - US creators can take instant payouts of up to $10K for a 3% fee ([getting paid](https://gumroad.com/help/article/13-getting-paid)).

**Cost for the chart** (a $10 membership, US cards), with the fee modelled as percent + perOrder exactly as published **(calculation)**:

- monthly **0**; percent 10 + 2.9 = **12.9**; perOrder 0.50 + 0.30 = **0.8**.
- At $10,000 a month: 0 + 1,290 + 800 = **$2,090**. Against ours ($680), that is $1,410 a month, **$16,920 a year**.
- The $20,000-a-month discount isn't a plan and can't be drawn as a straight line, so it is left out of the bars and said in the note. Above $20,000 a month the bar overstates Gumroad's cost a little **(calculation)**.

#### 2. What you own vs rent

- **Code:**
  - Gumroad's code is public on GitHub under the MIT licence ([github.com/antiwork/gumroad](https://github.com/antiwork/gumroad), repo created 3 Apr 2025, licence read through the GitHub API). The homepage says "Contribute or fork on GitHub" ([gumroad.com](https://gumroad.com/)).
  - A store on gumroad.com still runs Gumroad's own deployment.
- **Customers and subscribers:**
  - Sales and payout reports download as CSV ([delete account](https://gumroad.com/help/article/37-how-to-delete-your-gumroad-account)).
  - The Subscribers dashboard exports a CSV ([audience](https://gumroad.com/help/article/170-audience)).
  - Subscribe confirmation emails go out from Gumroad's sending domain (same page).
- **Payments:**
  - Gumroad is the merchant of record and pays you out ([pricing](https://gumroad.com/pricing); [getting paid](https://gumroad.com/help/article/13-getting-paid)).
  - Memberships are Gumroad's subscriptions. Deleting a membership product cancels every member's membership ([cancel memberships](https://gumroad.com/help/article/139-how-to-cancel-your-customers-subscriptions)).
- **Domain:** a custom domain for your profile or products ([custom domain](https://gumroad.com/help/article/153-setting-up-a-custom-domain)).
- **Email:** you can't send emails until you've earned $100 after fees and received a payout ([audience](https://gumroad.com/help/article/170-audience)).

#### 3. Roadmap and lock-in facts

- **Jan 2023:** the 10% fee for everyone. This is outside the two-year window; third party ([Indie Hackers](https://www.indiehackers.com/post/gumroad-is-going-to-increase-its-fees-to-10-for-everyone-jan-31st-ff59a0963e)).
- **11 Dec 2024:** Gumroad announced it was becoming a merchant of record. Third party ([Indie Hackers](https://www.indiehackers.com/post/were-becoming-a-merchant-of-record-IIgM9KJvYB8PqklM06bm)) **(unconfirmed)**.
- **1 Jan 2025:** Gumroad became merchant of record for all sales ([indirect taxes via Discover](https://gumroad.com/help/article/325-indirect-taxes-on-sales-via-discover)).
- **3 Apr 2025:** the public GitHub repo was created ([github.com/antiwork/gumroad](https://github.com/antiwork/gumroad)). Press covered the open-sourcing: third party ([Fast Company](https://www.fastcompany.com/91330297/doge-sahil-lavignia-gumroad); [Tedium, 6 Apr 2025](https://tedium.co/2025/04/06/gumroad-open-source-doge-drama)).
- **Undated:** new user-connected Stripe accounts ended, except in Brazil ([Stripe Connect](https://gumroad.com/help/article/330-stripe-connect)).
- **Undated:** the $20,000 high-volume discount ([Gumroad's fees](https://gumroad.com/help/article/66-gumroads-fees)).
- **Discover:** products on Discover are opted into Gumroad Affiliates automatically ([Discover](https://gumroad.com/help/article/79-gumroad-discover)).

#### 4. Where Gumroad genuinely wins

| Row | Fact |
|---|---|
| A marketplace that brings buyers | Discover lists eligible products. You need a $100 balance from genuine sales and a risk review, which takes 3 weeks on average. The fee is 30% ([Discover](https://gumroad.com/help/article/79-gumroad-discover); [pricing](https://gumroad.com/pricing)) |
| Merchant of record, tax handled | It collects and remits sales tax worldwide, since 1 Jan 2025 ([sales tax](https://gumroad.com/help/article/121-sales-tax-on-gumroad); [indirect taxes](https://gumroad.com/help/article/325-indirect-taxes-on-sales-via-discover)) |
| Free until you sell | "No hidden fees, no monthly charges" ([pricing](https://gumroad.com/pricing)) |
| Nothing to host | Hosted storefront, checkout and Library ([gumroad.com](https://gumroad.com/); [mobile app](https://gumroad.com/help/article/177-the-gumroad-dashboard-app)) |
| Memberships in minutes | Tiers; monthly, quarterly, every-six-months or yearly billing; free trials; fixed-length memberships ([memberships](https://gumroad.com/help/article/82-membership-products)) |

#### 5. AI and agent features

- **Official connector** for Claude (in Claude's connector directory, or as a custom connector at gumroad.com/claude/v1/mcp) and ChatGPT ([connect AI assistants](https://gumroad.com/help/article/355-connect-ai-assistants-to-gumroad)).
  - It reads products and sales.
  - It creates unpublished drafts, edits name, description, price, tags and URL, adds files from links, and publishes or unpublishes products (same page).
  - Its launch date is not stated **(unconfirmed)**.
- **No AI store generation from a prompt** turned up **(unconfirmed: absence)**.

#### 6. If you leave

- **Before deleting:** download your sales and payout CSVs and your product files ([delete account](https://gumroad.com/help/article/37-how-to-delete-your-gumroad-account)).
- **Unpaid balance:** you either give it up or wait to be paid out before deleting (same page).
- **Deleting:** it is permanent. Files on products customers already bought are kept for them (same page).
- **Members:**
  - Unpublishing a membership stops new sign-ups while existing members keep being charged.
  - Deleting the product cancels every member ([cancel memberships](https://gumroad.com/help/article/139-how-to-cancel-your-customers-subscriptions)).
  - Memberships can't move to your own Stripe, because Gumroad is the merchant **(calculation)**.

#### Hero working (Gumroad)

- $10,000 a month in $10 sales: ours $680; Gumroad $2,090 (0 + 1,290 + 800); difference $1,410 × 12 = **$16,920** **(calculation)**.
- "30%" on Discover sales; "$100" minimum payout ([pricing](https://gumroad.com/pricing); [getting paid](https://gumroad.com/help/article/13-getting-paid)).

---

#### Sources (read 2026-12-09)

**Mighty**
- [Mighty pricing](https://www.onmighty.com/pricing)
- [Mighty pricing details (markdown)](https://www.onmighty.com/_llms/pricing.md)
- [Mighty agent brief](https://www.onmighty.com/agents.md)
- [Mighty llms.txt](https://www.onmighty.com/llms.txt)
- [Mighty changelog](https://www.onmighty.com/changelog)
- [Mighty docs: transaction fee](https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee)
- [Mighty docs: connect and disconnect Stripe](https://docs.onmighty.com/for-hosts/payments-and-access/how-do-i-connect-and-disconnect-stripe-to-my-mighty-network)
- [Mighty docs: taxes](https://docs.onmighty.com/for-hosts/payments-and-access/how-do-taxes-work-with-my-mighty-network)
- [Mighty docs: iOS and Android apps](https://docs.onmighty.com/for-hosts/payments-and-access/why-do-the-ios-and-android-apps-work-differently-from-web)
- [Mighty docs: does Mighty have an app](https://docs.onmighty.com/for-hosts/setting-up-your-network/does-mighty-networks-have-an-app)
- [Mighty docs: download member data](https://docs.onmighty.com/for-hosts/analytics-and-integrations/can-i-download-my-member-data)
- [Mighty docs: move paying members](https://docs.onmighty.com/for-hosts/payments-and-access/how-can-i-move-paying-members-from-another-platform-to-mighty-networks)
- [Mighty docs: own web domain](https://docs.onmighty.com/for-hosts/admin-and-moderation/can-i-use-my-own-web-domain-with-mighty-networks)
- [Mighty docs: downgrade or cancel](https://docs.onmighty.com/for-hosts/admin-and-moderation/how-do-i-downgrade-or-cancel-my-plan)
- [Wayback: mightynetworks.com/pricing, 20 Dec 2024](https://web.archive.org/web/20241220044538/https://www.mightynetworks.com/pricing)
- [Wayback: mightynetworks.com/pricing, 13 Aug 2026](https://web.archive.org/web/20260813124040/https://www.mightynetworks.com/pricing)
- [Wayback: mightynetworks.com/pricing, 25 Oct 2026](https://web.archive.org/web/20261025060037/https://www.mightynetworks.com/pricing)
- [Wayback: mightynetworks.com/pricing, 18 Nov 2026](https://web.archive.org/web/20261118083422/https://www.mightynetworks.com/pricing)
- [Wayback: onmighty.com/pricing, 6 Dec 2026](https://web.archive.org/web/20261206010208/https://www.onmighty.com/pricing)
- [pricingsaas on Mighty's Scale plan, third party](https://pricingsaas.com/news/article/mighty-networks-rebrands-scale-plan-api-access-as-mcp-support-trims-mighty-pro-s-live-chat-option)

**Patreon**
- [Patreon pricing](https://www.patreon.com/pricing)
- [Patreon: Creator fees overview](https://support.patreon.com/hc/en-us/articles/11111747095181-Creator-fees-overview)
- [Patreon: standard platform fee for new creators](https://support.patreon.com/hc/en-us/articles/36426991446797-A-standard-platform-fee-for-new-creators-effective-after-August-4-2025)
- [Patreon: iOS in-app purchases](https://support.patreon.com/hc/en-us/articles/31147260274957-What-to-expect-with-iOS-in-app-purchases)
- [Patreon: how fans discover me](https://support.patreon.com/hc/en-us/articles/30306733879949-How-can-fans-discover-me-on-Patreon)
- [Patreon: how the network works for members](https://support.patreon.com/hc/en-us/articles/45256719857293-How-Patreon-s-network-works-for-members)
- [Patreon: using the app](https://support.patreon.com/hc/en-us/articles/360060129572-Using-the-Patreon-app)
- [Patreon: exporting your audience's emails](https://support.patreon.com/hc/en-us/articles/34784011795469-Exporting-your-audience-s-emails-from-Patreon)
- [Patreon: unpublishing your page](https://support.patreon.com/hc/en-us/articles/115004487843-Stop-accepting-new-members-by-unpublishing-your-page)
- [Patreon: sales tax requirements](https://support.patreon.com/hc/en-us/articles/360043054911-Patreon-s-Sales-Tax-Requirements)
- [Patreon: custom domain](https://support.patreon.com/hc/en-us/articles/40759159136525-Connect-a-custom-domain-to-your-Patreon)
- [Patreon: account deletion](https://support.patreon.com/hc/en-us/articles/204605915-How-to-erase-your-Patreon-account-Account-Deletion)
- [TechCrunch, 20 Aug 2026, third party](https://techcrunch.com/2026/08/20/patreon-launches-30-new-creator-features-including-short-form-clips-and-revamped-discovery/)
- [Bloomberg, 16 Jun 2025, third party, search result only](https://www.bloomberg.com/news/articles/2025-06-16/patreon-raises-fees-for-new-creators-to-support-video-content)
- [Zapier's Patreon MCP, third party](https://zapier.com/mcp/patreon)

**Gumroad**
- [Gumroad pricing](https://gumroad.com/pricing)
- [Gumroad homepage](https://gumroad.com/)
- [Gumroad: fees](https://gumroad.com/help/article/66-gumroads-fees)
- [Gumroad: sales tax](https://gumroad.com/help/article/121-sales-tax-on-gumroad)
- [Gumroad: indirect taxes on Discover sales](https://gumroad.com/help/article/325-indirect-taxes-on-sales-via-discover)
- [Gumroad: Stripe Connect](https://gumroad.com/help/article/330-stripe-connect)
- [Gumroad: getting paid](https://gumroad.com/help/article/13-getting-paid)
- [Gumroad: Discover](https://gumroad.com/help/article/79-gumroad-discover)
- [Gumroad: memberships](https://gumroad.com/help/article/82-membership-products)
- [Gumroad: cancel customer memberships](https://gumroad.com/help/article/139-how-to-cancel-your-customers-subscriptions)
- [Gumroad: audience](https://gumroad.com/help/article/170-audience)
- [Gumroad: custom domain](https://gumroad.com/help/article/153-setting-up-a-custom-domain)
- [Gumroad: mobile app](https://gumroad.com/help/article/177-the-gumroad-dashboard-app)
- [Gumroad: delete account](https://gumroad.com/help/article/37-how-to-delete-your-gumroad-account)
- [Gumroad: connect AI assistants](https://gumroad.com/help/article/355-connect-ai-assistants-to-gumroad)
- [github.com/antiwork/gumroad](https://github.com/antiwork/gumroad)
- [Indie Hackers: merchant of record announcement, third party](https://www.indiehackers.com/post/were-becoming-a-merchant-of-record-IIgM9KJvYB8PqklM06bm)
- [Indie Hackers: 10% fee for everyone, third party](https://www.indiehackers.com/post/gumroad-is-going-to-increase-its-fees-to-10-for-everyone-jan-31st-ff59a0963e)
- [Fast Company on the open-sourcing, third party](https://www.fastcompany.com/91330297/doge-sahil-lavignia-gumroad)
- [Tedium, 6 Apr 2025, third party](https://tedium.co/2025/04/06/gumroad-open-source-doge-drama)

---

# 3. Newsletters: beehiiv and Kit

### beehiiv

All read on 2026-12-09. Prices in USD.

#### 1. Pricing

beehiiv renamed and repriced its plans on **1 October 2026**: Launch became Free, Scale became Lite, Max became Pro ([beehiiv blog, 1 Oct 2026](https://www.beehiiv.com/blog/beehiiv-pricing-2026)). Every paid plan is priced by subscriber count ([beehiiv.com/pricing](https://www.beehiiv.com/pricing)):

| Subscribers | Lite, yearly billing (a month) | Lite, monthly billing | Pro, yearly billing (a month) | Pro, monthly billing |
|---|---|---|---|---|
| Up to 1,000 | $49 ($588 a year) | $59 | $95 ($1,140 a year) | $109 |
| Up to 2,500 | $69 | $79 | $129 | $149 |
| Up to 5,000 | $95 | $109 | $169 | $199 |
| Up to 10,000 | $119 | $139 | $199 | $239 |
| Up to 25,000 | $169 | $199 | $299 | $349 |
| Up to 50,000 | $249 | $299 | $399 | $469 |
| Up to 75,000 | $329 | $389 | $499 | $589 |
| Up to 100,000 | $399 | $469 | $599 | $699 |
| Up to 150,000 | not offered | not offered | $689 | $799 |
| Up to 200,000 | not offered | not offered | $779 | $899 |
| 250,000+ | not offered | not offered | $869 | $999 |

Source for all rows: [beehiiv.com/pricing](https://www.beehiiv.com/pricing).

- **Free:** $0, up to 2,500 subscribers, unlimited sends, 1 publication, website builder, read-only MCP and beehiiv Agent, free recommendations. **No paid subscriptions and no custom domain** on Free ([beehiiv.com/pricing](https://www.beehiiv.com/pricing)).
- **Lite:** paid subscriptions, custom domains, Ad Network ("not in trial; not in all regions"), paid recommendations, 10 live automations, referral programme with 3 milestones, polls and surveys, 3 digital products, 3 publications, MCP and Agent with write access ([beehiiv.com/pricing](https://www.beehiiv.com/pricing); [beehiiv blog, 1 Oct 2026](https://www.beehiiv.com/blog/beehiiv-pricing-2026)).
- **Pro:** adds removal of beehiiv branding, unlimited automations, the Send API, webinars and coaching, dynamic content, webhooks, up to 10 publications and 10 seats, unlimited digital products ([beehiiv.com/pricing](https://www.beehiiv.com/pricing); [beehiiv blog, 1 Oct 2026](https://www.beehiiv.com/blog/beehiiv-pricing-2026)).
- **Enterprise:** custom pricing ([beehiiv.com/pricing](https://www.beehiiv.com/pricing)).
- **Annual billing:** "up to two months free" ([beehiiv blog, 1 Oct 2026](https://www.beehiiv.com/blog/beehiiv-pricing-2026)).

**beehiiv's transaction fees**

- **Paid subscriptions: 0%.** The pricing FAQ says beehiiv "takes 0% of your paid subscription revenue", with "Stripe's standard processing fee of 2.9% + $0.30 per transaction" on top ([beehiiv.com/pricing](https://www.beehiiv.com/pricing)). The CEO's pricing post repeats that it "still take[s] 0%" and that this isn't changing ([beehiiv blog, 1 Oct 2026](https://www.beehiiv.com/blog/beehiiv-pricing-2026)).
- **Digital products: 0%** commission; Stripe's 2.9% + 30¢ applies ([beehiiv digital products page](https://www.beehiiv.com/features/digital-products), through a search snippet; [TechCrunch, 13 Nov 2025](https://techcrunch.com/2025/11/13/newsletter-platform-beehiiv-adds-ai-website-building-creator-tools-in-major-expansion)).
- **Paid recommendations (formerly Boosts): 20%** fee, which covers "operational and Stripe transaction costs", built into the price shown (a $2.50 offer shows $2.00 to the publisher) ([beehiiv FAQ on paid recommendations, updated 20 Oct 2026](https://www.beehiiv.com/support/article/14194737991319-faqs-about-grow-and-monetize-boosts)).
- **Ad Network:** beehiiv's page doesn't state the share it keeps ([beehiiv Ad Network](https://www.beehiiv.com/ad-network)). **(not found)**

**Processing:** Stripe. Paid subscriptions and paid digital products run through your own Stripe account, which beehiiv's help calls "fully owned and managed by you"; connecting it makes a new account appear in your Stripe dashboard ([beehiiv: Stripe account types](https://www.beehiiv.com/support/article/30064926230679-types-of-stripe-accounts-used-in-beehiiv); [beehiiv: set up Stripe](https://www.beehiiv.com/support/article/12643795789335-how-to-set-up-a-stripe-account-for-premium-subscriptions)). Ad Network, paid recommendation and sponsorship earnings go to a Stripe Express "publication account" behind the beehiiv Wallet ([beehiiv: Stripe account types](https://www.beehiiv.com/support/article/30064926230679-types-of-stripe-accounts-used-in-beehiiv)).

**Stripe Billing's 0.7%:** beehiiv quotes only 2.9% + 30¢. Its paid subscriptions are Stripe subscriptions in your own account (cancel them "directly in Stripe", [beehiiv troubleshooting](https://www.beehiiv.com/support/article/39165102555927-troubleshooting-paid-subscription-issues)), and Stripe Billing's pay-as-you-go price is "0.7% of Billing volume" ([Stripe Billing pricing](https://stripe.com/billing/pricing)). So a subscription on beehiiv carries 2.9% + 0.7% + 30¢ **(calculation; beehiiv doesn't say this itself)**. This matches how the Substack entry counts the same fee.

**Cost entry working (calculation)**

Cheapest plan that takes paid subscriptions: **Lite, up to 1,000 subscribers, billed yearly: $49 a month**. Percent: 0% (beehiiv) + 2.9% (Stripe card) + 0.7% (Stripe Billing) = **3.6%**. Per order: **$0.30**.

At $10,000 a month in sales, $10 average order (1,000 orders):
- Ours: 20 + 3.6% × 10,000 + 1,000 × 0.30 = 20 + 360 + 300 = **$680**.
- beehiiv Lite, 1,000 subscribers: 49 + 360 + 300 = **$709**. Difference $29 a month = **$348 a year** less on WithSeismic Starter.
- beehiiv Lite, 10,000 subscribers ($119): 119 + 360 + 300 = **$779**. Difference $99 a month = **$1,188 a year**.
- Caveat: 1,000 paying members at $10 means more than 1,000 subscribers once free readers count, so the 1,000 tier understates beehiiv's price for that business. I didn't put the $348 in the hero for that reason.

#### 2. What you own vs rent

- **Code:** beehiiv's hosted platform; you work in its editor and website builder. An API exists on all plans (the Send API is Pro only) and an MCP server ([beehiiv.com/pricing](https://www.beehiiv.com/pricing)).
- **Subscribers and posts:** Settings → Export Data exports **all posts** (published, archived, drafts) as CSV and **subscribers** as CSV, basic (email, status, tier) or full (plus custom fields and stats), on all plans. Links last 24 hours. The subscriber export API needs a paid plan ([beehiiv: exporting](https://www.beehiiv.com/support/article/12258595483543-exporting-post-content-or-subscriber-data-from-beehiiv)). The article doesn't mention comments, website pages, automations or analytics **(not found)**.
- **Payments:** your own Stripe account; beehiiv takes 0% of subscriptions (see above). Subscriptions are Stripe's and survive switching paid subscriptions off in beehiiv: "Turning off paid subscriptions ... does not cancel active subscriptions in Stripe" ([beehiiv troubleshooting, updated 9 Oct 2026](https://www.beehiiv.com/support/article/39165102555927-troubleshooting-paid-subscription-issues)).
- **Domain and sending:** custom domains from Lite ([beehiiv.com/pricing](https://www.beehiiv.com/pricing)). beehiiv sends for you. Smart Warming is on by default on paid plans, "typically takes 6-8 weeks", and during it part of the list still gets mail from beehiiv's shared domain ([beehiiv: Smart Warming, updated 1 Oct 2026](https://www.beehiiv.com/support/article/14976017431319-Smart-Warming-and-how-it-applies-to-you)).
- **Design:** website builder on every plan, 1 custom page on Free, 10 on Lite, unlimited on Pro; **removing beehiiv branding is Pro and Enterprise only** ([beehiiv.com/pricing](https://www.beehiiv.com/pricing)).

#### 3. Roadmap and lock-in facts (last two years)

- **13 Nov 2025:** AI website builder (chat to build a site, or upload a screenshot), digital products at 0%, podcast hosting. Courses and merchandise were "planned for next year" ([TechCrunch, 13 Nov 2025](https://techcrunch.com/2025/11/13/newsletter-platform-beehiiv-adds-ai-website-building-creator-tools-in-major-expansion)). Whether courses have launched: **(unconfirmed)**.
- **24 Mar 2026:** newsletter MCP, read access for AI tools ([PPC Land, 25 Apr 2026](https://ppc.land/beehiiv-adds-webinars-podcast-mcp-and-metered-paywalls-in-one-update/), third party; Axios covered it the same day but blocks fetchers).
- **23 Apr 2026:** webinars (up to 1,000 attendees), Podcast MCP, metered paywalls and paid trials ([PPC Land, 25 Apr 2026](https://ppc.land/beehiiv-adds-webinars-podcast-mcp-and-metered-paywalls-in-one-update/), third party).
- **Email Boosts and Direct Links retired:** they can no longer be created; running ones expire and shared links keep working ([beehiiv: Boosts to paid recommendations, updated 20 Oct 2026](https://www.beehiiv.com/support/article/41790356251159-boosts-to-paid-recommendations-what-changed)). The date 10 April 2026 appears only in search snippets of beehiiv's help pages **(unconfirmed date)**. Boosts were renamed paid recommendations, and auto-clean of unverified subscribers was removed (same article).
- **16 Jul 2026:** Community (subscribers chat with each other, paid tiers can unlock rooms), an AI Copilot, programmatic ads and a redesigned editor ([TechCrunch, 16 Jul 2026](https://techcrunch.com/2026/07/16/newsletter-platform-beehiiv-now-lets-subscribers-chat-with-each-other-adds-ai/)).
- **1 Oct 2026: repricing.** Plans renamed; new prices for new customers that day; existing monthly customers at the first renewal on or after 1 Nov 2026 (30 days' notice); annual customers at term renewal ([beehiiv blog](https://www.beehiiv.com/blog/beehiiv-pricing-2026)). Third-party coverage: at 10,000 subscribers Scale was $109 and Lite is $139 (The Verge, as reported) or $119 on beehiiv's yearly-billing page; Max $219 to Pro $239/$199; some publishers complained ([PPC Land](https://ppc.land/beehiiv-faces-complaints-as-lite-plan-rises-30-at-10-000-subscribers/), third party). Pro seats rose from 2 to 10 and publications from 3 to 10 ([beehiiv blog](https://www.beehiiv.com/blog/beehiiv-pricing-2026)).
- **1 Dec 2026:** advanced website builder opened to Free; Lite custom pages 5 to 10 ([UsagePricing](https://www.usagepricing.com/blueprint/activity/beehiiv-2026-12-01-free-advanced-website-builder), third party, from a search snippet) **(unconfirmed)**.

#### 4. Where beehiiv genuinely wins

| Row | Fact |
|---|---|
| Sending included | Unlimited sends on every plan, Free included; beehiiv warms your custom domain automatically ([pricing](https://www.beehiiv.com/pricing); [Smart Warming](https://www.beehiiv.com/support/article/14976017431319-Smart-Warming-and-how-it-applies-to-you)) |
| Free to start | Free up to 2,500 subscribers with website and podcast ([pricing](https://www.beehiiv.com/pricing)); paid subscriptions start on Lite at $49 a month billed yearly |
| An ad network that pays | Ad Network on Lite and above; offers matched to you, CPM or CPC, paid monthly; beehiiv says creators have earned $37,872,727 so far ([beehiiv Ad Network](https://www.beehiiv.com/ad-network)). TechCrunch: more than $1M a month through it ([TechCrunch, 16 Jul 2026](https://techcrunch.com/2026/07/16/newsletter-platform-beehiiv-now-lets-subscribers-chat-with-each-other-adds-ai/)) |
| A network that sends you readers | Free recommendations on all plans (your Top 4 shown after someone subscribes); paid recommendations on paid plans, paid per verified subscriber, 20% fee ([FAQ](https://www.beehiiv.com/support/article/14194737991319-faqs-about-grow-and-monetize-boosts); [Recommendations FAQ](https://www.beehiiv.com/support/article/14196193534103-How-do-boosts-work-)) |
| AI site from a prompt | AI website builder since 13 Nov 2025 ([TechCrunch](https://techcrunch.com/2025/11/13/newsletter-platform-beehiiv-adds-ai-website-building-creator-tools-in-major-expansion)) |
| Nothing to host | Hosted platform, plans include hosting and sending ([pricing](https://www.beehiiv.com/pricing)) |

#### 5. AI and agent features (with dates)

- **13 Nov 2025:** AI website builder, from the Typedream acquisition ([TechCrunch](https://techcrunch.com/2025/11/13/newsletter-platform-beehiiv-adds-ai-website-building-creator-tools-in-major-expansion)).
- **24 Mar 2026:** newsletter MCP, read access ([PPC Land](https://ppc.land/beehiiv-adds-webinars-podcast-mcp-and-metered-paywalls-in-one-update/), third party). Today: read-only on Free, write access on Lite and above ([pricing](https://www.beehiiv.com/pricing)). Setup guides for Claude, Claude Code, Cursor and Codex ([beehiiv MCP help, updated 29 Jun 2026](https://www.beehiiv.com/support/article/39255979546263-getting-started-with-the-beehiiv-mcp), from a search snippet).
- **23 Apr 2026:** Podcast MCP ([PPC Land](https://ppc.land/beehiiv-adds-webinars-podcast-mcp-and-metered-paywalls-in-one-update/), third party).
- **16 Jul 2026:** AI Copilot, since called beehiiv Agent in its help pages; read-only on Free ([TechCrunch](https://techcrunch.com/2026/07/16/newsletter-platform-beehiiv-now-lets-subscribers-chat-with-each-other-adds-ai/); [pricing](https://www.beehiiv.com/pricing)).
- AI usage: "Limited" on Free, "Elevated" on Lite, "5x Lite" on Pro ([pricing](https://www.beehiiv.com/pricing)).

#### 6. If you leave

- **Exports:** posts CSV and subscribers CSV on every plan; links last 24 hours ([beehiiv: exporting](https://www.beehiiv.com/support/article/12258595483543-exporting-post-content-or-subscriber-data-from-beehiiv)).
- **Paying members:** their subscriptions live in your own Stripe account, so they can keep billing after you leave beehiiv. Turning paid subscriptions off in beehiiv doesn't cancel them in Stripe ([beehiiv troubleshooting](https://www.beehiiv.com/support/article/39165102555927-troubleshooting-paid-subscription-issues)). The beehiiv-connected Stripe account shows as its own account in your Stripe dashboard ([beehiiv: set up Stripe](https://www.beehiiv.com/support/article/12643795789335-how-to-set-up-a-stripe-account-for-premium-subscriptions)); WithSeismic Starter needs that account's keys to see them.
- **Wallet balances:** Ad Network and paid recommendation earnings sit in the beehiiv Wallet until withdrawn to a bank through Stripe Express ([FAQ](https://www.beehiiv.com/support/article/14194737991319-faqs-about-grow-and-monetize-boosts)).
- **What doesn't export:** not listed by beehiiv **(not found)**.

#### Checked against WithSeismic Starter (docs/handbook/41-newsletter.md)

- Admin → Newsletter → Import reads beehiiv's **posts CSV (or any RSS feed)** and its **subscribers CSV**, dry run first; posts arrive web-only, nobody is emailed; paid posts split at the paywall break.
- beehiiv's paid subscribers move through part C3: beehiiv's subscribers list carries `stripe_customer_id`; the import checks Stripe and links each to whoever verifies that address, at their price, without charging.
- We send through **Resend or Amazon SES** from a `news.` subdomain, blocked until SPF, DKIM and DMARC pass, with a warm-up; deliverability depends on the owner's domain and provider.
- We have **Recommendations** (up to twelve newsletters the creator chooses, with clicks counted), but **no network** that recommends you back, and **no ad network or paid recommendations**.
- Referrals with milestones, subject tests, polls, podcasts and revenue per post exist.

#### Sources (read 2026-12-09)

- [beehiiv pricing](https://www.beehiiv.com/pricing)
- [beehiiv blog: beehiiv pricing 2026 (1 Oct 2026)](https://www.beehiiv.com/blog/beehiiv-pricing-2026)
- [beehiiv help: Stripe account types](https://www.beehiiv.com/support/article/30064926230679-types-of-stripe-accounts-used-in-beehiiv)
- [beehiiv help: setting up Stripe for paid subscriptions](https://www.beehiiv.com/support/article/12643795789335-how-to-set-up-a-stripe-account-for-premium-subscriptions)
- [beehiiv help: importing paid subscribers](https://www.beehiiv.com/support/article/12231121444759-how-to-import-paid-subscribers)
- [beehiiv help: troubleshooting paid subscriptions](https://www.beehiiv.com/support/article/39165102555927-troubleshooting-paid-subscription-issues)
- [beehiiv help: exporting posts and subscribers](https://www.beehiiv.com/support/article/12258595483543-exporting-post-content-or-subscriber-data-from-beehiiv)
- [beehiiv help: FAQs about paid recommendations](https://www.beehiiv.com/support/article/14194737991319-faqs-about-grow-and-monetize-boosts)
- [beehiiv help: Recommendations Network FAQ](https://www.beehiiv.com/support/article/14196193534103-How-do-boosts-work-)
- [beehiiv help: Boosts to paid recommendations](https://www.beehiiv.com/support/article/41790356251159-boosts-to-paid-recommendations-what-changed)
- [beehiiv help: Smart Warming](https://www.beehiiv.com/support/article/14976017431319-Smart-Warming-and-how-it-applies-to-you)
- [beehiiv help: getting started with the beehiiv MCP](https://www.beehiiv.com/support/article/39255979546263-getting-started-with-the-beehiiv-mcp) (search snippet)
- [beehiiv Ad Network](https://www.beehiiv.com/ad-network)
- [beehiiv digital products](https://www.beehiiv.com/features/digital-products) (search snippet)
- [Stripe Billing pricing](https://stripe.com/billing/pricing)
- [TechCrunch: AI website building and creator tools (13 Nov 2025)](https://techcrunch.com/2025/11/13/newsletter-platform-beehiiv-adds-ai-website-building-creator-tools-in-major-expansion)
- [TechCrunch: community and AI (16 Jul 2026)](https://techcrunch.com/2026/07/16/newsletter-platform-beehiiv-now-lets-subscribers-chat-with-each-other-adds-ai/)
- [PPC Land: webinars, podcast MCP, metered paywalls (25 Apr 2026)](https://ppc.land/beehiiv-adds-webinars-podcast-mcp-and-metered-paywalls-in-one-update/) (third party)
- [PPC Land: complaints as Lite rises at 10,000 subscribers](https://ppc.land/beehiiv-faces-complaints-as-lite-plan-rises-30-at-10-000-subscribers/) (third party)
- [UsagePricing: advanced website builder opens to Free](https://www.usagepricing.com/blueprint/activity/beehiiv-2026-12-01-free-advanced-website-builder) (third party, search snippet)

---

### Kit (formerly ConvertKit)

All read on 2026-12-09. Prices in USD. ConvertKit announced the rebrand on 6 Jun 2024 and completed it on 1 Oct 2024 ([Business Wire, 1 Oct 2024](https://www.businesswire.com/news/home/20241001564521/en), from a search snippet), just over two years ago.

#### 1. Pricing

Kit prices by subscriber count. Its pricing page shows only the 1,000-subscriber tier ([kit.com/pricing](https://kit.com/pricing)):

| Plan | Yearly billing | Monthly billing | Subscriber limit | Kit's fee on sales |
|---|---|---|---|---|
| Free | $0 | $0 | up to 10,000 | 3.5% + 30¢ |
| Creator | $390 a year, shown as $33 a month ($32.50, calculation) | $39 **(calculation: the page says yearly saves $78, and 390 + 78 = 468 = 12 × $39)** | priced for 1,000 | 3.5% + 30¢ |
| Pro | $790 a year, shown as $66 a month ($65.83, calculation) | $79 **(calculation: yearly saves $158; 790 + 158 = 948 = 12 × $79)** | priced for 1,000 | 3.5% + 30¢ |

Source: [kit.com/pricing](https://kit.com/pricing). Third parties agree on $39 and $79 monthly, and give Creator at 10,000 subscribers as $139 a month or $1,390 a year and Pro as $189 or $1,890 ([AI Funnel Insider, Oct 2026](https://aifunnelinsider.com/kit-pricing/), third party).

- **Free:** up to 10,000 subscribers, unlimited forms, landing pages and broadcasts, tagging and segments, digital products and subscriptions, A/B tests, API, free recommendations. **Not on Free:** visual automations, email sequences, rules and RSS campaigns, AI Connectors, paid App Store apps, earning from paid recommendations. Automations and sequences built earlier stop running on Free and resume on upgrade ([Kit help: the Free plan, updated 23 Sep 2026](https://help.kit.com/en/articles/16627071-the-kit-free-plan)). The Built with Kit badge stays on Free ([Kit Commerce FAQ](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)).
- **Creator:** unlimited visual automations, sequences, free migration, paid recommendations, newsletter sponsorships, Kit MCP, branding removal ([kit.com/pricing](https://kit.com/pricing)).
- **Pro:** adds Subscriber Signals (waitlist), engagement analytics, HubSpot, a free SparkLoop plan "worth $99/mo" ([kit.com/pricing](https://kit.com/pricing); [Kit: Craft + Commerce 2026](https://kit.com/resources/blog/creator-product-launches-craft-commerce-2026)).

**Kit's transaction fees (Kit Commerce)**

- **3.5% + 30¢ per transaction in USD, on every plan**, Free included: "the only cost of selling through Kit" ([Kit Commerce FAQ, updated 3 Sep 2026](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)). The pricing page says this is "inclusive of credit card processing fees, so Kit only takes 0.6%" ([kit.com/pricing](https://kit.com/pricing)). 3.5% − 2.9% = 0.6% **(calculation)**. Fees vary slightly in other currencies (USD, EUR, GBP, CAD, AUD, NZD) ([Kit Commerce FAQ](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)).
- Processing fees aren't refunded on refunds ([Kit Commerce FAQ](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)).
- **Paid recommendations:** "a 20% service fee and a 3.5% transaction fee" per successful referral, run through SparkLoop; earning needs a paid plan ([Kit help: paid recommendations](https://help.kit.com/en/articles/7973490-paid-recommendations)). The pricing page shows "23.5% Kit fee" ([kit.com/pricing](https://kit.com/pricing)).
- **Newsletter sponsorships:** priced per click, paid monthly, on Creator and Pro ([Kit blog, updated 4 Aug 2026](https://kit.com/resources/blog/how-creators-earn-revenue-newsletter-sponsorships)). Kit's share isn't stated there **(not found)**.
- **Taxes:** "Kit collects Value-Added Tax (VAT) only"; US sales tax isn't collected ([Kit Commerce FAQ](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)). Whether Kit is merchant of record isn't stated **(not found)**.

**Processing:** Stripe, the only processor Kit supports. You must set up "a separate Kit-managed Stripe Express account" even if you already have Stripe ([Kit help: setting up payments](https://help.kit.com/en/articles/4199327-kit-commerce-setting-up-payments)). Payouts weekly on Fridays, the first 7–14 days after the first sale ([Kit Commerce FAQ](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)).

**Cost entry working (calculation)**

Cheapest plan that sells paid subscriptions: **Free, up to 10,000 subscribers: $0 a month**. Percent **3.5%** (card processing included; no separate Stripe Billing fee, since Kit's 3.5% + 30¢ is "the only cost"). Per order **$0.30**.

At $10,000 a month, $10 average order (1,000 orders):
- Ours: 20 + 360 + 300 = **$680**.
- Kit Free: 0 + 350 + 300 = **$650**. **Kit is $30 a month, $360 a year, cheaper.** Kit Free is cheaper than WithSeismic Starter at every sales level (it saves $20 + 0.1% of sales a month).
- Kit Creator, 1,000 subscribers, yearly ($32.50): 32.50 + 350 + 300 = 682.50, rounded to **$683**: $3 a month, $36 a year more than ours. Same fees as Free, so it never wins at higher sales and isn't a second bar.
- No yearly-difference hero stat: it would favour Kit.

#### 2. What you own vs rent

- **Code:** Kit's hosted platform. API on every plan; Kit MCP on Creator and Pro ([kit.com/pricing](https://kit.com/pricing)).
- **Subscribers:** Bulk Actions → Export gives a CSV with first name, email, created date, status, tags, location, attribution and custom fields; links expire after five days ([Kit help: export subscribers](https://help.kit.com/en/articles/2502489-how-to-export-subscribers)).
- **Broadcasts:** a CSV export of sent and published broadcasts, all dates on Pro (help text says Creator Pro), up to August 2023 on other plans ([Kit help: broadcast reporting, updated 29 Jul 2026](https://help.kit.com/articles/2502503-broadcast-reporting)). Whether it holds the email bodies isn't stated **(not found)**.
- **Payments:** a Kit-managed Stripe Express account, not your own Stripe ([Kit help: setting up payments](https://help.kit.com/en/articles/4199327-kit-commerce-setting-up-payments)). Whether you can log in to it, or move its subscriptions, Kit doesn't say **(not found)**.
- **Domain:** sending from a verified domain (SPF and DKIM by CNAME, plus DMARC) ([Kit help, from docs/MARKET.md, not re-read today](https://help.kit.com/en/articles/2502558-using-a-verified-domain-for-email-sending)) **(not checked today)**.
- **Design:** landing pages and forms on every plan; new landing page editor in beta ([Kit: Craft + Commerce 2026](https://kit.com/resources/blog/creator-product-launches-craft-commerce-2026)); Built with Kit badge on Free.

#### 3. Roadmap and lock-in facts (last two years)

- **8 Sep 2025: first price rise in 12 years.** New customers from that day; existing accounts from their first bill after 15 Oct 2025 ([Kit: pricing letter](https://kit.com/pricing-updates-2025)). Creator at 1,000 subscribers went from $29 to $39 a month, 3,000 from $49 to $59, 10,000 from $119 to $139 ([EmailOctopus, 9 Sep 2025](https://emailoctopus.com/blog/kit-formerly-convertkit-price-hike), third party and a competitor).
- **Between Sep 2025 and Feb 2026:** Creator Pro renamed Pro, per Wayback captures ([AI Funnel Insider](https://aifunnelinsider.com/kit-pricing/), third party) **(unconfirmed)**.
- **10–13 Jun 2026, Craft + Commerce:** Kit MCP "Out of beta today on the Creator and Pro plans"; newsletter sponsorships live on Creator and Pro; engagement analytics on Pro; abandoned checkout automation; new landing page editor in beta; Subscriber Signals waitlist on Pro ([Kit: Craft + Commerce 2026, updated 24 Aug 2026](https://kit.com/resources/blog/creator-product-launches-craft-commerce-2026)). Event dates from a search summary of Kit's recap **(unconfirmed)**.
- **Aug–Sep 2026: free plan loses automations.** Wayback captures show the free "Newsletter" plan with 1 basic visual automation on 3 Aug 2026, and renamed "Free" with no automations or sequences on 3 Sep 2026 ([AI Funnel Insider](https://aifunnelinsider.com/kit-pricing/), third party) **(date unconfirmed)**. Kit's own help confirms today's state: automations and sequences don't run on Free ([Kit help: the Free plan, updated 23 Sep 2026](https://help.kit.com/en/articles/16627071-the-kit-free-plan)).

#### 4. Where Kit genuinely wins

| Row | Fact |
|---|---|
| Free to start, sending included | Free up to 10,000 subscribers with unlimited broadcasts, and selling digital products and subscriptions ([Free plan](https://help.kit.com/en/articles/16627071-the-kit-free-plan)) |
| Lower cost on the free plan | No plan fee and 3.5% + 30¢ a sale, card processing included ([pricing](https://kit.com/pricing); [Commerce FAQ](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)): $360 a year less than WithSeismic Starter at $10,000 a month (calculation above) |
| A network that sends you subscribers | The Creator Network: subscribers see your recommended creators after signing up through your forms, and others recommend you back; up to 20 active, 5 shown ([Kit help: Creator Network](https://help.kit.com/en/articles/7240475-what-is-the-creator-network)) |
| Earning from the list | Paid recommendations ($1–$4+ per subscriber, 23.5% fee) and newsletter sponsorships on Creator and Pro ([paid recommendations](https://help.kit.com/en/articles/7973490-paid-recommendations); [sponsorships](https://kit.com/resources/blog/how-creators-earn-revenue-newsletter-sponsorships)) |
| Nothing to host | Hosted platform ([pricing](https://kit.com/pricing)) |
| App integrations | Kit App Store; HubSpot, Patreon, Luma, Eventbrite, SlickText added in 2026 ([Craft + Commerce 2026](https://kit.com/resources/blog/creator-product-launches-craft-commerce-2026)) |

#### 5. AI and agent features (with dates)

- **Jun 2026:** Kit MCP out of beta on Creator and Pro: Claude, ChatGPT, Cursor, Gemini; reads and writes with permissions ([Kit: Craft + Commerce 2026](https://kit.com/resources/blog/creator-product-launches-craft-commerce-2026)). It drafts and schedules broadcasts, drafts sequences, builds landing pages and visual automations; "Nothing sends until you approve the draft" ([Kit MCP page](https://kit.com/ai/mcp)).
- **Undated, beta:** describe a workflow and AI builds the automation for review ([Kit MCP page](https://kit.com/ai/mcp)).
- AI Connectors are not on Free ([Free plan](https://help.kit.com/en/articles/16627071-the-kit-free-plan)).

#### 6. If you leave

- **Subscribers:** CSV with tags and custom fields ([Kit help: export subscribers](https://help.kit.com/en/articles/2502489-how-to-export-subscribers)).
- **Posts:** beehiiv's guide imports Kit's public newsletter archive by its site address, and says paywalled posts must be made public first ([beehiiv: migrate from Kit, updated 3 Sep 2026](https://www.beehiiv.com/support/article/22435253930519-how-to-migrate-from-kit-to-beehiiv), third party).
- **Paying members:** paid subscriptions on Kit's Stripe Express "can't" be moved: "there is not a way to migrate over paid subscriptions to beehiiv"; readers re-subscribe or get comped access to the end of their period ([beehiiv: migrate from Kit](https://www.beehiiv.com/support/article/22435253930519-how-to-migrate-from-kit-to-beehiiv), third party and a competitor; Kit is silent). Subscriptions keep billing while a product is unpublished; deleting the product stops all subscription billing ([Kit Commerce FAQ](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)).
- **Automations and sequences:** no export found **(not found)**.

#### Checked against WithSeismic Starter (docs/handbook/41-newsletter.md, 38-automations.md)

- Admin → Newsletter → Import reads **Kit's RSS feed** for posts and **Kit's subscriber CSV**, dry run first, nobody emailed. Kit is **not** in part C3: only Substack, Ghost and beehiiv paid subscribers move, because only they bill through the creator's own Stripe. Kit's paying readers subscribe again.
- Admin → Automations has automations for people (emails, waits, tags, plan access, notes, if/otherwise branches) with triggers such as signed up, subscribed, bought, course finished, and segments.
- Admin → Audience has CSV exports; subscriber import is in Admin → Newsletter → Import.
- No network, no paid recommendations, no sponsorship marketplace.

#### Sources (read 2026-12-09)

- [Kit pricing](https://kit.com/pricing)
- [Kit help: Kit Commerce overview and FAQs](https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs)
- [Kit help: setting up payments](https://help.kit.com/en/articles/4199327-kit-commerce-setting-up-payments)
- [Kit help: the Kit Free plan](https://help.kit.com/en/articles/16627071-the-kit-free-plan)
- [Kit help: paid recommendations](https://help.kit.com/en/articles/7973490-paid-recommendations)
- [Kit help: what is the Creator Network](https://help.kit.com/en/articles/7240475-what-is-the-creator-network)
- [Kit help: export subscribers](https://help.kit.com/en/articles/2502489-how-to-export-subscribers)
- [Kit help: broadcast reporting](https://help.kit.com/articles/2502503-broadcast-reporting)
- [Kit: pricing letter (8 Sep 2025)](https://kit.com/pricing-updates-2025)
- [Kit: Craft + Commerce 2026 launches](https://kit.com/resources/blog/creator-product-launches-craft-commerce-2026)
- [Kit blog: newsletter sponsorships](https://kit.com/resources/blog/how-creators-earn-revenue-newsletter-sponsorships)
- [Kit MCP](https://kit.com/ai/mcp)
- [beehiiv help: how to migrate from Kit to beehiiv](https://www.beehiiv.com/support/article/22435253930519-how-to-migrate-from-kit-to-beehiiv) (third party, competitor)
- [EmailOctopus: Kit's price hike (9 Sep 2025)](https://emailoctopus.com/blog/kit-formerly-convertkit-price-hike) (third party, competitor)
- [AI Funnel Insider: Kit pricing 2026](https://aifunnelinsider.com/kit-pricing/) (third party)
- [Business Wire: ConvertKit completes rebrand to Kit (1 Oct 2024)](https://www.businesswire.com/news/home/20241001564521/en) (search snippet)

---

# 4. Site builders: Squarespace and Wix

All pages read 2026-12-09 unless a different date is given. Vendor pages first, then third parties, labelled. Claims I could not confirm on a vendor page, or found in only one secondary source, are marked **(unconfirmed)**. Figures I worked out myself are marked **(calculation)**.

**Region warning.**
- **Squarespace:** [squarespace.com/pricing](https://www.squarespace.com/pricing) served euro prices and a three-plan line-up (Basic, Core, Advanced, no Plus) to my fetcher. Its JSON-LD says Squarespace "prices its plans per billing country". The vendor's [squarespace.com/pricing-default](https://www.squarespace.com/pricing-default) page carries the four-plan table (Basic, Core, Plus, Advanced) and JSON-LD offers per country, including offers marked `eligibleRegion: US` in USD. The US prices below come from those offers. Two dated third-party write-ups give the same figures ([Style Factory, updated 24 Sep 2026](https://www.stylefactoryproductions.com/squarespace-pricing); [Website Builder Expert, updated 28 Aug 2026](https://www.websitebuilderexpert.com/website-builders/squarespace/squarespace-pricing/)).
- **Wix:** A plain fetch of [wix.com/plans](https://www.wix.com/plans) carried EUR as the page currency and placeholder prices. The same page rendered in a browser showed USD prices, with the note "USD prices displayed for reference only" and that prices vary by location. Those USD figures match two dated third-party write-ups of US pricing ([Style Factory, updated 11 Aug 2026](https://www.stylefactoryproductions.com/wix-pricing); [Website Builder Expert, updated 15 Sep 2026](https://www.websitebuilderexpert.com/website-builders/wix/pricing/)). [Wix Studio's plans page](https://www.wix.com/studio/plans) served euros only.

---

### Squarespace

#### 1. Pricing

US prices in USD a month, from the `eligibleRegion: US` offers on [squarespace.com/pricing-default](https://www.squarespace.com/pricing-default). Yearly figures are the annual price divided by 12 **(calculation)**:

| Plan | Yearly billing | Monthly billing | Squarespace fee: online store (products, services, donations) | Squarespace fee: digital content and memberships (courses, member sites, videos) | Video storage |
|---|---|---|---|---|---|
| Basic | $19 ($228 a year) | $25 | 2% | 7% | 30 min |
| Core | $29 ($348 a year) | $39 | 0% | 5% | 5 hours |
| Plus | $49 ($588 a year) | $65 | 0% | 1% | 50 hours |
| Advanced | $99 ($1,188 a year) | $139 | 0% | 0% | Unlimited |

- **Fees source:** Fee and storage columns are from [squarespace.com/pricing-default](https://www.squarespace.com/pricing-default) and Squarespace's help, [Transaction fees and payment processing rates](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates) (updated 2 Dec 2026), which names digital products as "courses, video pages, member sites". [Selling on the Basic, Core, Plus, and Advanced plans](https://support.squarespace.com/hc/en-us/articles/29215717722637-Selling-on-the-Basic-Core-Plus-and-Advanced-plans) (updated 8 Dec 2026) confirms 7% / 5% / 1% / none.
- **No free plan;** every site starts with a 14-day trial ([squarespace.com/pricing FAQ](https://www.squarespace.com/pricing)).
- **AI credits:** 10 one-time on Basic, 20 a month on Core, 40 on Plus and 120 on Advanced ([squarespace.com/pricing-default](https://www.squarespace.com/pricing-default)).
- **Automated tax calculation:** Not on Basic; 0.15% on Core, 0.10% on Plus, 0.05% on Advanced, capped per transaction ([squarespace.com/pricing-default](https://www.squarespace.com/pricing-default)).
- **Code:** Code injection and the advanced code block (JavaScript, iframes) are on Core and above; Commerce APIs on Core and above ([squarespace.com/pricing](https://www.squarespace.com/pricing)).
- **Outside the US:** The euro page shows Basic €11 yearly / €15 monthly, Core €17 / €24 and Advanced €29 / €42. It has no Plus plan, and Advanced takes 0% on digital content ([squarespace.com/pricing](https://www.squarespace.com/pricing)).

**Payment processing.** The processor is Squarespace Payments, Squarespace's own, or the merchant's own Stripe or PayPal account ([squarespace.com/pricing](https://www.squarespace.com/pricing)). US rates for Squarespace Payments on current plans, from [Transaction fees and payment processing rates](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates):

| | Basic | Core | Plus | Advanced |
|---|---|---|---|---|
| Standard cards | 2.9% + $0.30 | 2.9% + $0.30 | 2.7% + $0.30 | 2.5% + $0.30 |
| Premium cards (Amex, business cards) | 3.2% + $0.30 | 3.2% + $0.30 | 3.2% + $0.30 | 3.2% + $0.30 |
| International cards | +1.5% | +1.5% | +1.5% | +1.5% |
| Currency conversion | +1% | +1% | +1% | +1% |
| ACH Direct Debit | 1.5% | 1% | 1% | 1% ($10 max) |
| Klarna | 5.45% + $0.30 | same | same | same |
| Afterpay | 6% + $0.30 | same | same | same |

- **No extra subscription percentage** is listed for Squarespace Payments ([same article](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates)).
- **On Stripe,** Squarespace's transaction fee still applies and shows as "Squarespace application fees" beside Stripe's own fee ([same article](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates)). Whether Stripe Billing's 0.7% applies to Squarespace's subscriptions on Stripe is **(unconfirmed)**.
- **Recurring plans:** Paid memberships (pricing plans) renew through Squarespace Payments or Stripe. PayPal takes only one-time, fixed-amount payments, and Apple Pay isn't supported for pricing plans ([Manage paid access to your content](https://support.squarespace.com/hc/en-us/articles/4404628246669-Manage-paid-access-to-your-content), updated 19 Oct 2026).
- **Squarespace Payments countries:** United States, United Kingdom, Austria, Belgium, Canada, Finland, France, Germany, Ireland, Italy, Netherlands, Portugal and Spain ([squarespace.com/pricing FAQ](https://www.squarespace.com/pricing)).

**Memberships, member areas and courses.**
- **Included in every plan, with the fees above:** Selling courses, memberships, blogs and videos ([squarespace.com/pricing](https://www.squarespace.com/pricing)). The standalone Digital Products add-on (formerly Member Areas) is legacy: selling digital products "is included" in the four current plans, and legacy subscribers must cancel the add-on ([Selling on the Basic, Core, Plus, and Advanced plans](https://support.squarespace.com/hc/en-us/articles/29215717722637-Selling-on-the-Basic-Core-Plus-and-Advanced-plans)). Legacy standalone Digital Products plans paid 9% with no plan, 7% on Starter, 3% on Core and 0% on Pro ([transaction fees article](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates)).
- **Pricing plans:** Free, fixed-amount (one payment or instalments) or subscription. Up to 500 pricing plans a site, each opening up to 10 member sites, blog, course or video pages ([Manage paid access](https://support.squarespace.com/hc/en-us/articles/4404628246669-Manage-paid-access-to-your-content)).
- **Plan changes and price edits:** Members can't be moved between plans, and a price change applies only to new members ([Manage paid access](https://support.squarespace.com/hc/en-us/articles/4404628246669-Manage-paid-access-to-your-content)).
- **Course pages:**
  - Version 7.1 only, up to 250 lessons a course, with a progress bar and public preview lessons ([Course pages](https://support.squarespace.com/hc/en-us/articles/16096751630221-Course-pages), updated 30 Mar 2026).
  - **No built-in quizzes or certificates.** Squarespace suggests "self-guided quizzes with accordion blocks". It notes "it's not possible to automatically know when a student completes a course", so certificates go out by email or as a PDF link in the last lesson ([Building your course content](https://support.squarespace.com/hc/en-us/articles/31870501206925-Building-your-course-content), updated 8 Apr 2026).
- **Email Campaigns** is a separate add-on, priced by sends a month. It is free only for building lists, drafts and three trial campaigns ([squarespace.com/email-marketing](https://www.squarespace.com/email-marketing)). Its dollar prices are **(unconfirmed)**: third-party figures conflict.

**Cost chart working (calculation).** Cheapest plan that sells $10 memberships, annual billing, US standard cards, Squarespace Payments:

| Plan | monthly | percent | perOrder |
|---|---|---|---|
| Basic | 19 | 7 + 2.9 = **9.9** | 0.30 |
| Core | 29 | 5 + 2.9 = 7.9 | 0.30 |
| Plus | 49 | 1 + 2.7 = 3.7 | 0.30 |
| Advanced | 99 | 0 + 2.5 = **2.5** | 0.30 |

At $10,000 a month in sales (1,000 orders of $10). Ours = 20 + 3.6% × sales + (sales ÷ 10) × 0.30:

| | Plan | Card and cut | Per order | Total a month |
|---|---|---|---|---|
| Ours | 20 | 360 | 300 | **$680** |
| Basic | 19 | 990 | 300 | **$1,309**, so $629 a month more; × 12 = **$7,548 a year** more than ours |
| Core | 29 | 790 | 300 | $1,119 |
| Plus | 49 | 370 | 300 | $719, so $39 a month more; × 12 = $468 a year |
| Advanced | 99 | 250 | 300 | **$649**, so $31 a month **less** than ours; × 12 = **$372 a year less** |

- **Break-evens:**
  - Advanced costs less than WithSeismic Starter above 79 ÷ 0.011 = **$7,182 a month** in $10 sales (99 + 2.5% against 20 + 3.6%; the 30¢ per order is the same on both).
  - Plus never costs less than ours: 3.7% against 3.6%, and a higher plan price.
  - Among Squarespace plans, Core beats Basic above $500 a month, and Advanced beats Basic above $1,081.
- **Bars chosen:** Basic, the cheapest that fits, and Advanced, the plan that wins at higher sales.
- **No yearly difference in the hero.** I don't use one, because at $10,000 a month Squarespace Advanced costs less than ours. A hero against Basic ($7,548) would mislead.

#### 2. What you own vs rent

- **Code:**
  - The site runs only on Squarespace. Custom code goes in code blocks and code injection (Core and above) ([squarespace.com/pricing](https://www.squarespace.com/pricing)).
  - The site export is a WordPress .xml file: layout pages, one blog page, text and image blocks, and gallery pages. It leaves out store, album, cover, index, info, calendar and portfolio pages, more than one blog, product, audio and video blocks, drafts, style settings and custom CSS ([Export your site content](https://support.squarespace.com/hc/en-us/articles/206566687-Exporting-your-site), updated 9 Oct 2026). Course and member pages are not among the page types that export (same article).
- **Members and customers:**
  - Members export as a CSV from Lists & Segments, per pricing plan or all members, with Member areas, Member since and Subscriber since columns. "It's not possible to create or import member contacts manually": each member signs up for their own account ([Managing members](https://support.squarespace.com/hc/en-us/articles/360050832691-Managing-members)).
  - The Contacts panel exports all or selected contacts as CSV ([The Contacts panel](https://support.squarespace.com/hc/en-us/articles/360046485652-The-Contacts-panel), via search snippet).
- **Products:** Export to CSV, but "You can't export download products or gift cards". Reviews, featured images, alt text and variant images are left out ([Export products to a .csv](https://support.squarespace.com/hc/en-us/articles/360000694948-Export-products-to-a-csv), updated 23 Nov 2026).
- **Payments:** Squarespace Payments, or the merchant's own Stripe or PayPal ([squarespace.com/pricing](https://www.squarespace.com/pricing)). Squarespace's transaction fee applies either way ([transaction fees article](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates)). A documented way to move members' subscriptions out of Squarespace: none found **(unconfirmed)**.
- **Domain:** A domain subscription stays active after the site is cancelled, and can be kept, re-pointed or transferred ([Cancel your website subscription](https://support.squarespace.com/hc/en-us/articles/205810508-Cancel-your-website-subscription), updated 15 Oct 2026).
- **Design:** Designer templates, the Fluid Engine drag-and-drop editor and a CSS editor on every plan ([squarespace.com/pricing](https://www.squarespace.com/pricing)).

#### 3. Roadmap and lock-in facts (last two years)

- **24 Sep 2024:** Design Intelligence and Blueprint AI made available globally ([Squarespace press release](https://www.squarespace.com/press-releases/2024/9/24/squarespace-refresh-2024-introducing-a-new-era-for-entrepreneurs)).
- **Before July 2026:** Basic $16, Core $23, Plus $39, Advanced $99 a month billed yearly ([Variety, 2025](https://variety.com/2025/shopping/news/squarespace-website-building-blueprint-ai-sign-up-1236380181), via search snippet; [pricingsaas diff, week of 6–13 Jul 2026](https://pricingsaas.com/companies/squarespace/diffs/2026W29)) **(third party)**.
- **February 2026:** As of February 2026, "you can no longer sign up for Personal, Business, and Commerce plans" ([Legacy website billing plans](https://support.squarespace.com/hc/en-us/articles/212743478-Legacy-website-billing-plans), updated 28 Oct 2026). Legacy Personal and Business plans started after February 2026 pay a 3% commerce fee, and legacy website plans pay 9% on digital products ([transaction fees article](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates)).
- **July 2026 price rise:**
  - Basic $16 → $19 (+19%), Core $23 → $29 (+26%), Plus $39 → $49 (+26%); Advanced unchanged at $99. The pricing page changed between 6 and 13 Jul 2026 ([pricingsaas](https://pricingsaas.com/companies/squarespace/diffs/2026W29)) **(third party)**. The new figures are the vendor's US offers today ([pricing-default](https://www.squarespace.com/pricing-default)).
  - TechRadar reported three of four plans up 18% to 26% (29 Jul 2026). It also covered a Squarespace apology for a "pricing implementation error" that gave some customers a larger rise, and users complaining of paying for AI they did not ask for ([TechRadar](https://techradar.com/pro/im-paying-for-things-i-sincerely-did-not-ask-for-squarespace-users-arent-happy-with-recent-price-hikes)).
  - Existing customers pay a new price at their next renewal, not on the email's "effective date" ([Legacy website billing plans](https://support.squarespace.com/hc/en-us/articles/212743478-Legacy-website-billing-plans)).
- **Digital Products add-on retired into the plans:** Selling digital products is now in every plan, with a fee by plan; legacy add-on subscribers must cancel it ([Selling on the Basic, Core, Plus, and Advanced plans](https://support.squarespace.com/hc/en-us/articles/29215717722637-Selling-on-the-Basic-Core-Plus-and-Advanced-plans)). Date of the change **(unconfirmed)**.

#### 4. Where Squarespace genuinely wins

| Row | Fact |
|---|---|
| Nothing to host | Fully managed cloud hosting, unlimited bandwidth and SSL on every plan ([squarespace.com/pricing](https://www.squarespace.com/pricing)) |
| Set up without a developer | Designer templates and a drag-and-drop editor ([squarespace.com/pricing](https://www.squarespace.com/pricing)) |
| A site drafted from a prompt | Blueprint AI generates pages with curated imagery and copy, available globally since 24 Sep 2024 ([press release](https://www.squarespace.com/press-releases/2024/9/24/squarespace-refresh-2024-introducing-a-new-era-for-entrepreneurs)) |
| Sell in person | Point of sale on every plan ([squarespace.com/pricing-default](https://www.squarespace.com/pricing-default)). The pricing page says the Squarespace app's POS is "available only in the U.S." (iOS and Android, through Square), while its POS payment processor row says the US and UK ([squarespace.com/pricing](https://www.squarespace.com/pricing)); which countries is **(unconfirmed)** |
| Lower card fees at high sales | 2.5% + 30¢ on Advanced ([help](https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates)). Above about $7,182 a month in $10 sales, Advanced costs less than WithSeismic Starter on Railway **(calculation, section 1)** |
| A support team around the clock | 24/7 customer care on every plan ([squarespace.com/pricing](https://www.squarespace.com/pricing)) |
| Domains and email in one place | One year of domain registration free with annual plans, and a free year of Google Workspace on Core and above ([squarespace.com/pricing](https://www.squarespace.com/pricing)) |

#### 5. AI and agent features (with dates)

- **24 Sep 2024:** Design Intelligence: Blueprint AI, Layout Switcher, Site Themes, and a brand hub that steers the AI writer ([press release](https://www.squarespace.com/press-releases/2024/9/24/squarespace-refresh-2024-introducing-a-new-era-for-entrepreneurs)).
- **30 Sep 2025 (Refresh 2025):** Several AI launches ([press release](https://www.squarespace.com/press-releases/2025/9/30/squarespace-refresh-2025-built-to-stand-out-ready-to-scale)):
  - Squarespace GPT in the ChatGPT Store.
  - Beacon AI, a guide to the platform.
  - AIO, SEO and site scanners.
  - AI composers for products, discounts and FAQs.
  - AI marketing campaigns.
  - Chat-based Blueprint setup, announced as coming.
- **Today:** AI credits by plan (10 one-time / 20 / 40 / 120 a month) and AI Visibility prompt runs ([pricing-default](https://www.squarespace.com/pricing-default)). Date the credits were introduced **(unconfirmed)**.
- **October 2026:** Squarespace's own connector in Claude's directory, "Made by Squarespace". It looks up domains, queries orders, products and contacts, and creates or updates products and contacts. It lists no site-editing tools ([claude.com/connectors/squarespace](https://claude.com/connectors/squarespace), "Added October 2026").
- **21 Oct 2026:** Forma, an AI environment for sites and apps, announced at Circle Day with a waitlist ([sqspthemes](https://www.sqspthemes.com/blog/squarespace-forma-ai-builder)) **(unconfirmed: one secondary source)**.

#### 6. If you leave

- **What exports:**
  - Members as CSV ([Managing members](https://support.squarespace.com/hc/en-us/articles/360050832691-Managing-members)).
  - Contacts as CSV ([Contacts panel](https://support.squarespace.com/hc/en-us/articles/360046485652-The-Contacts-panel), snippet).
  - Physical and service products as CSV ([products export](https://support.squarespace.com/hc/en-us/articles/360000694948-Export-products-to-a-csv)).
  - Layout pages, one blog and galleries as WordPress XML ([site export](https://support.squarespace.com/hc/en-us/articles/206566687-Exporting-your-site)).
- **What doesn't:**
  - Download products and gift cards.
  - Store pages, extra blogs, video blocks, styles and custom CSS.
  - Course pages, which are not among the exported page types (same sources).
- **Paying members:** Cancelling the website subscription cancels "any products or customer subscriptions on your store page". Legacy Digital Products sites are paused for 30 days, members lose access, and memberships are cancelled if the plan isn't reinstated ([Cancel your website subscription](https://support.squarespace.com/hc/en-us/articles/205810508-Cancel-your-website-subscription); search summary of [What to do with expired subscriptions](https://support.squarespace.com/hc/en-us/articles/47457092510605-What-to-do-with-expired-subscriptions)). No route found for moving subscriptions to another platform **(unconfirmed)**.
- **The site:** It goes offline with a "Website expired" message. The data is kept in case you reactivate, and you can still export from the Import & export panel ([Cancel your website subscription](https://support.squarespace.com/hc/en-us/articles/205810508-Cancel-your-website-subscription)).

#### Sources (read 2026-12-09)

- https://www.squarespace.com/pricing: pricing page (served EUR, three plans)
- https://www.squarespace.com/pricing-default: pricing page with four plans and US offers in JSON-LD
- https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates: transaction fees and processing rates
- https://support.squarespace.com/hc/en-us/articles/29215717722637-Selling-on-the-Basic-Core-Plus-and-Advanced-plans: selling on the current plans
- https://support.squarespace.com/hc/en-us/articles/4404628246669-Manage-paid-access-to-your-content: pricing plans and paywalls
- https://support.squarespace.com/hc/en-us/articles/16096751630221-Course-pages: course pages
- https://support.squarespace.com/hc/en-us/articles/31870501206925-Building-your-course-content: quizzes and certificates workarounds
- https://support.squarespace.com/hc/en-us/articles/206566687-Exporting-your-site: site export
- https://support.squarespace.com/hc/en-us/articles/360000694948-Export-products-to-a-csv: products export
- https://support.squarespace.com/hc/en-us/articles/360050832691-Managing-members: members export and import
- https://support.squarespace.com/hc/en-us/articles/360046485652-The-Contacts-panel: contacts export (search snippet)
- https://support.squarespace.com/hc/en-us/articles/205810508-Cancel-your-website-subscription: cancelling a site
- https://support.squarespace.com/hc/en-us/articles/47457092510605-What-to-do-with-expired-subscriptions: expired subscriptions (search summary)
- https://support.squarespace.com/hc/en-us/articles/212743478-Legacy-website-billing-plans: legacy plans, February 2026
- https://www.squarespace.com/email-marketing: Email Campaigns add-on
- https://www.squarespace.com/press-releases/2024/9/24/squarespace-refresh-2024-introducing-a-new-era-for-entrepreneurs: Refresh 2024
- https://www.squarespace.com/press-releases/2025/9/30/squarespace-refresh-2025-built-to-stand-out-ready-to-scale: Refresh 2025
- https://claude.com/connectors/squarespace: Squarespace's connector for Claude
- https://pricingsaas.com/companies/squarespace/diffs/2026W29: third party, July 2026 price change
- https://techradar.com/pro/im-paying-for-things-i-sincerely-did-not-ask-for-squarespace-users-arent-happy-with-recent-price-hikes: third party, 29 Jul 2026
- https://variety.com/2025/shopping/news/squarespace-website-building-blueprint-ai-sign-up-1236380181: third party, 2025 prices (search snippet)
- https://www.stylefactoryproductions.com/squarespace-pricing: third party, updated 24 Sep 2026
- https://www.websitebuilderexpert.com/website-builders/squarespace/squarespace-pricing/: third party, updated 28 Aug 2026
- https://www.sqspthemes.com/blog/squarespace-forma-ai-builder: third party, Forma
- https://www.sqspthemes.com/blog/squarespace-price-increase-2026-gk9kr: third party, renewal timing of the 2026 rise

---

### Wix

#### 1. Pricing

Wix Premium plans (the Wix Editor and Wix Harmony), USD a month. Yearly prices are from [wix.com/plans](https://www.wix.com/plans) as rendered in a browser ("Displayed prices are for yearly subscriptions, paid in full"; "USD prices displayed for reference only"). They match [Style Factory (11 Aug 2026)](https://www.stylefactoryproductions.com/wix-pricing) and [Website Builder Expert (15 Sep 2026)](https://www.websitebuilderexpert.com/website-builders/wix/pricing/). Wix doesn't publish monthly billing prices on the page. The monthly column is from Website Builder Expert only **(unconfirmed)**.

| Plan | Yearly billing | Monthly billing | Accept payments | Pricing Plans transaction fee (Wix's own) | AI credits a month | Storage |
|---|---|---|---|---|---|---|
| Free | $0 | $0 | No | n/a | n/a | n/a |
| Light | $17 | $24 **(unconfirmed)** | **No**: "Sites on this plan cannot accept payments" | Not included | 150 | 2 GB |
| Core | $29 | $36 **(unconfirmed)** | Yes | **4%** | 200 | 50 GB |
| Business | $39 | $46 **(unconfirmed)** | Yes | **2%** | 300 | 100 GB |
| Business Elite | $159 | $172 **(unconfirmed)** | Yes | **0%** | 1,000 | Unlimited |
| Enterprise | Custom | Custom | Yes | n/a | n/a | n/a |

- **Sources:** Payments, fee, credits and storage are from [wix.com/plans](https://www.wix.com/plans) (comparison table). The Light quote is from [Introducing new Premium plans for the Wix Editor](https://support.wix.com/en/article/introducing-new-premium-plans-for-the-wix-editor-5324449) (updated 20 Jul 2026).
- **Pricing Plans** (Wix's membership and subscription app) is on Core and above ([wix.com/plans](https://www.wix.com/plans)).
- **The transaction fee:**
  - "Tiered based on your site's plan" and taken from every paid plan payment, the first and every renewal. It is deducted from your earnings, can't be passed on to customers, and is separate from the payment provider's processing fee (shown as "Service fee") ([Pricing Plans: About the Transaction Fee](https://support.wix.com/en/article/pricing-plans-about-the-transaction-fee), updated 8 Jan 2026).
  - When the fee began **(unconfirmed)**.
- **Automated sales tax:** 100 transactions a month on Business, 500 on Business Elite, none on Core or Light ([wix.com/plans](https://www.wix.com/plans)).
- **All plans include** a custom domain, hosting, AI creation tools and 24/7 customer care ([wix.com/plans](https://www.wix.com/plans)). Core is the first plan that takes payments and bookings ([Introducing new Premium plans](https://support.wix.com/en/article/introducing-new-premium-plans-for-the-wix-editor-5324449)).
- **Wix Studio** (for agencies and freelancers):
  - Euro prices only: Basic €12, Standard €20, Plus €32 and Elite €149 a month, billed yearly; Basic doesn't accept payments ([wix.com/studio/plans](https://www.wix.com/studio/plans)). US dollar prices **(unconfirmed)**: third parties disagree ($12 to $19 for Basic).
  - The Studio page lists Online Programs with quizzes and certificates of completion, and a 2.5% ticket service fee on Wix Events ([wix.com/studio/plans](https://www.wix.com/studio/plans)).

**Payment processing.** The processor is Wix Payments, Wix's own, or a third-party provider such as Stripe or PayPal ([Accepting Recurring Payments](https://support.wix.com/en/article/accepting-recurring-payments), updated 27 May 2026). Wix Payments US fees ([Wix Payments: Service Fees](https://support.wix.com/en/article/wix-payments-service-fees), updated 8 Dec 2026):

- Cards, Apple Pay and Google Pay (not Amex): **2.9% + $0.30**
- American Express: 3.7% + $0.30
- Manual card entry: 3.5% + $0.30 (Amex 4.3% + $0.30)
- International cards: +1.5%
- Currency conversion: +1%
- ACH: $10
- Chargeback: $15 ($20 for PayPal with Wix Payments)
- No extra percentage for recurring payments is listed.

**Recurring payments:** Pricing Plans, Wix Stores, Wix Video and Recurring Invoices take recurring payments through Wix Payments, PayPal (business account), Stripe (minimum $0.50) and a list of regional providers, cards only ([Accepting Recurring Payments](https://support.wix.com/en/article/accepting-recurring-payments)).

**Cost chart working (calculation).** Cheapest plan that sells $10 memberships is Core (Light can't take payments). Annual billing, US cards, Wix Payments:

| Plan | monthly | percent | perOrder |
|---|---|---|---|
| Core | 29 | 4 + 2.9 = **6.9** | 0.30 |
| Business | 39 | 2 + 2.9 = 4.9 | 0.30 |
| Business Elite | 159 | 0 + 2.9 = **2.9** | 0.30 |

At $10,000 a month (1,000 orders of $10). Ours = 20 + 360 + 300 = **$680**:

| | Plan | Card and cut | Per order | Total a month |
|---|---|---|---|---|
| Core | 29 | 690 | 300 | **$1,019**, so $339 a month more; × 12 = **$4,068 a year** more than ours |
| Business | 39 | 490 | 300 | $829, so $149 more; × 12 = $1,788 a year |
| Business Elite | 159 | 290 | 300 | **$749**, so $69 more; × 12 = **$828 a year** |

- **Break-evens:**
  - Business beats Core above 10 ÷ 0.02 = $500 a month.
  - Business Elite beats Business above 120 ÷ 0.02 = $6,000, and Core above 130 ÷ 0.04 = $3,250.
  - Business Elite costs less than WithSeismic Starter above 139 ÷ 0.007 = **$19,857 a month** in $10 sales.
- **Bars chosen:** Core, the cheapest that fits, and Business Elite, which wins at the chart's default and above.
- **Not charted:** Business is the cheapest Wix plan between $500 and $6,000 a month. Its note says so.
- **No yearly difference in the hero.** I don't use one, because Business and Business Elite cost less than Core at $10,000.

#### 2. What you own vs rent

- **Code:** None to take away. A Wix site "needs to be hosted and operated on Wix's servers", and Wix's SaaS architecture "does not support external hosting". Embedding it elsewhere is unsupported ([Exporting or Embedding Your Wix Site Elsewhere](https://support.wix.com/en/article/exporting-or-embedding-your-wix-site-elsewhere), updated 7 Dec 2026).
- **Members and customers:**
  - Contacts export as CSV (regular, Google or Outlook), "up to 50,000 site contacts at once", by the site owner only ([Wix Contacts: Exporting Your Contacts](https://support.wix.com/en/article/exporting-your-contacts), updated 5 Oct 2026).
  - Orders export as CSV for Stores, Bookings, Restaurants, Donations and Pricing Plans ([Exporting Orders](https://support.wix.com/en/article/exporting-orders-3126323), updated 12 Nov 2026).
  - CMS collections export as CSV ([CMS: Exporting Content](https://support.wix.com/en/article/cms-formerly-content-manager-exporting-content-from-your-collection), via search snippet).
- **Payments:** Wix Payments or your own Stripe or PayPal ([Accepting Recurring Payments](https://support.wix.com/en/article/accepting-recurring-payments)). Wix's Pricing Plans fee (4% / 2% / 0%) applies on top of the provider's fee ([transaction fee article](https://support.wix.com/en/article/pricing-plans-about-the-transaction-fee)). Whether subscriptions can move between providers or off Wix: not documented **(unconfirmed)**.
- **Domain:** Cancelling a plan doesn't cancel a domain; once the plan ends, "your site address reverts to the free Wix URL" and Wix ads appear ([Canceling a Wix Premium or Studio Plan](https://support.wix.com/en/article/canceling-a-wix-premium-or-studio-plan), updated 23 Nov 2026). A domain bought from Wix can be transferred away ([Transferring Your Wix Domain Away from Wix](https://support.wix.com/en/article/transferring-your-wix-domain-away-from-wix-2477749), via search snippet).
- **Design:** 2,000+ templates and a drag-and-drop editor, with AI generation from a prompt ([wix.com/plans](https://www.wix.com/plans)).

#### 3. Roadmap and lock-in facts (last two years)

- **Plan line-up:** Light, Core, Business, Business Elite and Enterprise replaced the older plans. Connect Domain and Combo moved to Light; Unlimited, Pro and Business Basic to Core; Business Unlimited and VIP to Business ([Upcoming changes to Wix Premium plan pricing](https://support.wix.com/en/article/upcoming-changes-to-wix-premium-plan-pricing), updated 19 Nov 2025). The same page says "the price of some plans will be increasing" for new subscriptions and renewals, without dates or figures. A migration start of 3 Mar 2024 appears only in a search snippet **(unconfirmed)**.
- **Light can't take payments;** selling starts on Core ([Introducing new Premium plans](https://support.wix.com/en/article/introducing-new-premium-plans-for-the-wix-editor-5324449)).
- **Pricing Plans transaction fee:** 4% on Core, 2% on Business, 0% on Business Elite ([wix.com/plans](https://www.wix.com/plans); [help, updated 8 Jan 2026](https://support.wix.com/en/article/pricing-plans-about-the-transaction-fee)). Several 2026 third-party reviews still say Wix takes no cut of sales, so the fee is easy to miss.
- **AI credits** per plan, 150 to 1,000 a month, and AI agent task runs and phone-agent calls capped by plan ([wix.com/plans](https://www.wix.com/plans)).
- **18 Jun 2025:** Wix bought Base44, a vibe-coding start-up, for about $80m upfront plus earn-outs through 2029 ([Wix press release](https://www.wix.com/press-room/home/post/wix-further-expands-into-vibe-coding-with-acquisition-of-base44-a-hyper-growth-startup-that-simplif)).

#### 4. Where Wix genuinely wins

| Row | Fact |
|---|---|
| Nothing to host | Hosting, including multi-cloud hosting, on every plan ([wix.com/plans](https://www.wix.com/plans)) |
| Set up without a developer | 2,000+ templates and drag and drop ([wix.com/plans](https://www.wix.com/plans)) |
| A site from a prompt | Wix Harmony, 21 Jan 2026: generate sites, pages or sections from natural language, then refine by drag and drop, with the Aria agent ([Wix press release](https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein); date from [CMSWire](https://www.cmswire.com/the-wire/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-ai-reinventing-web-creation)) |
| A members' app in the app stores | Spaces by Wix and Fit by Wix, "free to use and download from the app stores". A branded native app needs a Mobile App Premium plan ([About the Wix Mobile Apps](https://support.wix.com/en/article/about-the-wix-mobile-apps), updated 12 Feb 2026). Branded app price **(unconfirmed)** |
| Bookings and appointments | Core is the first plan for taking payments, bookings and selling online ([Introducing new Premium plans](https://support.wix.com/en/article/introducing-new-premium-plans-for-the-wix-editor-5324449)); the plans page lists a bookings platform and a scheduling system for appointments, staff and clients ([wix.com/plans](https://www.wix.com/plans)). WithSeismic Starter has a Book a call block that embeds Cal.com, not bookings of its own |
| A support team around the clock | 24/7 customer care on every plan ([wix.com/plans](https://www.wix.com/plans)) |

#### 5. AI and agent features (with dates)

- **7 May 2025:** Wix MCP server, for Claude, Cursor and Windsurf. It generates code for Wix projects and manages a Wix business by prompt (inventory, scheduling, checkout, CMS, leads) ([Wix press release](https://www.wix.com/press-room/home/post/introducing-the-wix-model-context-protocol-mcp-server-for-seamless-ai-driven-web-app-development)).
- **18 Jun 2025:** Base44 acquired ([press release](https://www.wix.com/press-room/home/post/wix-further-expands-into-vibe-coding-with-acquisition-of-base44-a-hyper-growth-startup-that-simplif)).
- **21 Jan 2026:** Wix Harmony, combining "vibe coding with full drag‑and‑drop control", with the Aria agent. It rolled out in English first ([press release](https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein); [CMSWire](https://www.cmswire.com/the-wire/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-ai-reinventing-web-creation)).
- **Today:** AI credits (150 / 200 / 300 / 1,000 a month), smart chat conversations, AI Custom Agent task runs and AI Phone Agent calls by plan ([wix.com/plans](https://www.wix.com/plans)).

#### 6. If you leave

- **What exports:**
  - Contacts (CSV, 50,000 at a time) ([help](https://support.wix.com/en/article/exporting-your-contacts)).
  - Orders, including Pricing Plans (CSV) ([help](https://support.wix.com/en/article/exporting-orders-3126323)).
  - CMS collections (CSV) ([help](https://support.wix.com/en/article/cms-formerly-content-manager-exporting-content-from-your-collection), snippet).
- **What doesn't:** The site itself: no code or file export, and it must run on Wix's servers ([help](https://support.wix.com/en/article/exporting-or-embedding-your-wix-site-elsewhere)).
- **Paying members:** Wix's cancellation page doesn't say whether Pricing Plans subscriptions keep billing after the site plan ends ([Canceling a Wix Premium or Studio Plan](https://support.wix.com/en/article/canceling-a-wix-premium-or-studio-plan)) **(unconfirmed)**. Clients' plans can be cancelled by you or by them, and lapse if payment fails ([Pricing Plans: Canceling Client Plans](https://support.wix.com/en/article/pricing-plans-canceling-client-plans), search summary).
- **The site:** It stays online on a free Wix address with Wix ads, and its content isn't deleted ([Canceling a Wix Premium or Studio Plan](https://support.wix.com/en/article/canceling-a-wix-premium-or-studio-plan)).

#### Sources (read 2026-12-09)

- https://www.wix.com/plans: Premium plans and comparison table (rendered in a browser; USD "for reference")
- https://www.wix.com/studio/plans: Wix Studio plans (served EUR)
- https://support.wix.com/en/article/pricing-plans-about-the-transaction-fee: Pricing Plans transaction fee
- https://support.wix.com/en/article/pricing-plans-an-overview: Pricing Plans overview
- https://support.wix.com/en/article/wix-payments-service-fees: Wix Payments service fees
- https://support.wix.com/en/article/accepting-recurring-payments: recurring payment providers
- https://support.wix.com/en/article/introducing-new-premium-plans-for-the-wix-editor-5324449: current Premium plans
- https://support.wix.com/en/article/upcoming-changes-to-wix-premium-plan-pricing: plan migration and price changes
- https://support.wix.com/en/article/exporting-or-embedding-your-wix-site-elsewhere: no site export
- https://support.wix.com/en/article/exporting-your-contacts: contacts export
- https://support.wix.com/en/article/exporting-orders-3126323: orders export
- https://support.wix.com/en/article/cms-formerly-content-manager-exporting-content-from-your-collection: CMS export (search snippet)
- https://support.wix.com/en/article/canceling-a-wix-premium-or-studio-plan: cancelling a plan
- https://support.wix.com/en/article/pricing-plans-canceling-client-plans: cancelling client plans (search summary)
- https://support.wix.com/en/article/transferring-your-wix-domain-away-from-wix-2477749: domain transfer (search snippet)
- https://support.wix.com/en/article/about-the-wix-mobile-apps: Spaces by Wix and Fit by Wix
- https://www.wix.com/press-room/home/post/introducing-the-wix-model-context-protocol-mcp-server-for-seamless-ai-driven-web-app-development: Wix MCP server, 7 May 2025
- https://www.wix.com/press-room/home/post/wix-further-expands-into-vibe-coding-with-acquisition-of-base44-a-hyper-growth-startup-that-simplif: Base44, 18 Jun 2025
- https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein: Wix Harmony
- https://www.cmswire.com/the-wire/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-ai-reinventing-web-creation: third party, Harmony's date (21 Jan 2026)
- https://www.stylefactoryproductions.com/wix-pricing: third party, updated 11 Aug 2026
- https://www.websitebuilderexpert.com/website-builders/wix/pricing/: third party, updated 15 Sep 2026 (monthly prices)

---

# 5. AI and no-code builders: Bubble, Bolt and v0

Researched 2026-12-09. Every line carries its source. **(unconfirmed)** means one secondary source or none; **(calculation)** means a figure worked out here. Prices in USD.

**Cost chart: left out for all three.** None of them takes a cut of checkout:
- Bubble's pricing page names no transaction fee, and its Stripe plugin runs on your own Stripe keys ([pricing](https://bubble.io/pricing); [Stripe plugin](https://manual.bubble.io/core-resources/bubble-made-plugins/stripe)). The one fee in view is a planned 1% on native in-app subscription revenue above $5,000 a month. It isn't charged yet, it has no start date, and it applies only to App Store and Google Play subscriptions ([forum, Feb 4 2026](https://forum.bubble.io/t/new-feature-in-app-purchase-subscriptions-are-here-beta/390681)).
- Bolt's Stripe integration uses your own Stripe secret key, and Bolt names no fee of its own ([Stripe integration](https://support.bolt.new/integrations/stripe)).
- v0 sets Stripe up through the Vercel Marketplace and claims it into your own Stripe account. Neither v0 nor Vercel names a fee on payments ([Stripe GA, Mar 5 2026](https://vercel.com/changelog/stripe-is-now-generally-available-on-the-marketplace-and-v0)).

So a bar for each would be a plan price plus Stripe's fees, the same fees as ours. That compares building tools, not checkouts, so it would mislead. Hero stats use plan prices instead.

**Stripe fees today:** Stripe Billing is 0.7% of subscription volume ([Stripe pricing](https://stripe.com/pricing)). Stripe served its Czech page from this location, so the US card rate (2.9% + 30¢ in the brief) wasn't re-read today **(unconfirmed today)**.

---

### B3. Bubble

#### 1. Pricing

Prices are per app, a month, on annual / monthly billing. The pricing page shows only annual prices. Monthly prices are from Bubble's support article (dated Oct 21 2026) and the manual ([pricing](https://bubble.io/pricing); [support: pricing and plans](https://bubble.io/support/en/articles/10845711-pricing-and-plans); [manual: pricing plans](https://manual.bubble.io/account-and-marketplace/account-and-billing/pricing-plans)).

| Plan | Web only | Mobile only | Web + Mobile |
| --- | --- | --- | --- |
| Free | $0 | $0 | $0 |
| Starter | $32 / $39 | $42 / $49 | $59 / $69 |
| Growth | $119 / $134 | $169 / $199 | $209 / $249 |
| Team | $349 / $399 | $449 / $529 | $549 / $649 |
| Enterprise | Custom | Custom | Custom |

**What each plan includes** ([compare plans](https://bubble.io/pricing/compare)):

| | Free | Starter | Growth | Team | Enterprise |
| --- | --- | --- | --- | --- | --- |
| Workload units a month | 50K | 175K | 250K | 500K | Custom |
| AI credits a month | 500 | 1,000 | 2,000 | 4,000 | Unlimited |
| App editors | 1 | 1 | 2 | 5 | Custom |
| Server logs | 6 hours | 2 days | 14 days | 20 days | 90 days |
| File storage | 0.5 GB | 50 GB | 100 GB | 1 TB | 1 TB |
| Custom domain | No | Yes | Yes | Yes | Yes |
| Custom branches | 0 | 0 | 10 | 25 | 150 |
| Database backup and restore | 6 hours | 2 days | 14 days | 20 days | Custom |

- **Free is for building only.** The Free plan has a "Development version" of a web app, and a live website starts on Starter. Bubble says a paid plan is needed to deploy a live version, App Store and Google Play included ([pricing](https://bubble.io/pricing)).
- **Workload** covers the server resources to host, run and scale an app ([pricing](https://bubble.io/pricing)). Overages cost **$0.30 per 1,000 WU** on Starter, Growth and Team. Free can't take overages ([compare plans](https://bubble.io/pricing/compare)). Workload tiers can be bought on those plans (same page). Tier prices (for example 200K WU for $29) appear only on a third party ([Emergent](https://emergent.sh/learn/bubble-pricing)) **(unconfirmed)**.
- **Add-ons:** extra storage is $3 per 100 GB a month ([compare plans](https://bubble.io/pricing/compare)).
- **Mobile limits** (Starter / Growth / Team): builds a month 10 / 15 / 25 for the first three months, then 5 / 10 / 20. Live app versions 3 / 5 / 8. Bandwidth 100 GB / 500 GB / 1 TB ([manual: pricing plans](https://manual.bubble.io/account-and-marketplace/account-and-billing/pricing-plans)).
- **Bubble's own transaction fee:** none on the pricing page ([pricing](https://bubble.io/pricing)).
- **Payment processing:** the Bubble-made Stripe plugin uses your own Stripe account's keys, at Stripe's fees. Stripe Connect is optional and meant for marketplaces. The plugin supports fixed tax rates only ([Stripe plugin](https://manual.bubble.io/core-resources/bubble-made-plugins/stripe)). Processor: your own Stripe.
- **Native in-app purchases:** subscriptions only, in beta since Feb 4 2026. Bubble plans "a 1% fee on subscription revenue above $5,000 per month" after the beta, with no date set ([forum, Feb 4 2026](https://forum.bubble.io/t/new-feature-in-app-purchase-subscriptions-are-here-beta/390681)). Bubble's Sep 3 2026 guide says consumables and one-time purchases aren't supported yet, and doesn't mention the fee ([blog](https://bubble.io/blog/how-to-set-up-in-app-purchases/)). Apple's and Google's own store fees apply on top **(not researched here)**.

#### 2. What you own vs rent

| You own | You rent |
| --- | --- |
| Your design and your data ([manual: ownership](https://manual.bubble.io/account-and-marketplace/application-and-data-ownership)) | Bubble keeps "ownership of the underlying code that powers your app" (same page) |
| Data exports, each data type as CSV or JSON. Files export as links ([support: exporting](https://bubble.io/support/en/articles/18337497-exporting-your-bubble-app)). The Data API can read it too ([manual: ownership](https://manual.bubble.io/account-and-marketplace/application-and-data-ownership)) | No code export: "there's no way of exporting your application as code" ([manual: ownership](https://manual.bubble.io/account-and-marketplace/application-and-data-ownership)). The app's JSON "can't be run outside Bubble" ([support: exporting](https://bubble.io/support/en/articles/18337497-exporting-your-bubble-app)) |
| Your own Stripe account through the Stripe plugin ([Stripe plugin](https://manual.bubble.io/core-resources/bubble-made-plugins/stripe)) | "Bubble doesn't export user passwords" ([support: exporting](https://bubble.io/support/en/articles/18337497-exporting-your-bubble-app)) |
| A custom domain from Starter ([compare plans](https://bubble.io/pricing/compare)) | Hosting: the app runs on Bubble, which charges workload for the server resources ([pricing](https://bubble.io/pricing)) |
| | If Bubble shuts down, it says its source code will be released under an open-source licence ([manual: ownership](https://manual.bubble.io/account-and-marketplace/application-and-data-ownership)) |

#### 3. Roadmap and lock-in facts, last two years

| Date | Fact |
| --- | --- |
| 2025-06-09 | Native mobile public beta: React Native apps published to the App Store and Google Play from the editor ([blog](https://bubble.io/blog/native-mobile-beta/)) |
| 2026-02-04 | In-app purchase subscriptions in beta, with a planned 1% fee above $5,000 a month after the beta ([forum](https://forum.bubble.io/t/new-feature-in-app-purchase-subscriptions-are-here-beta/390681)) |
| 2026-10-06 | Agent 2 out of beta. The Agent now spends AI credits; generating a new app, the visual editor and the MCP don't. **The web Starter plan changes on Oct 20 2026 to $39 monthly or $32 annual; it was $29 annual.** Existing users move at renewal ([blog: Agent 2](https://bubble.io/blog/agent-2); [forum: October update](https://forum.bubble.io/t/monthly-community-update-october-2026/401306)). The old monthly price ($32) appears only on a third party ([Axon Build](https://axonbuild.com/blog/bubble-pricing/)) **(unconfirmed)** |
| 2026-10-07 | Forum users object to the new Starter price for builders in developing economies ([forum](https://forum.bubble.io/t/bubbles-new-starter-plan-pricing-risks-developing-economies/401358)) |
| 2026-10-26 | **Security incident.** After repeated attempts from mid-October, an attacker gained partial access to production systems and some user data, including private data from plugin developers. The lockdown caused downtime for some customers ([blog, Nov 3 2026](https://bubble.io/blog/october-2026-security-ai-cyberattacks/)) |
| 2026-11 | Universal import: Lovable, Claude Code or Replit apps come into Bubble by .zip or .html, or through the MCP. The MCP is listed in Claude's and ChatGPT's directories and works with Cursor ([forum: November update](https://forum.bubble.io/t/monthly-community-update-november-2026/402513)) |
| 2026-11-12 | Native mobile generally available: publish to the stores from the editor, unlimited over-the-air updates on paid plans ([blog](https://bubble.io/blog/native-mobile-ga/)). Native Apple and Google subscriptions are still in beta (same post) |
| 2026-12-03 | Native mobile out of beta: 99.5% crash-free and up to 2x faster loads. The Agent can turn a web app into a mobile app and run security scans. A new data tab in beta. The Agent shows each edit's credit cost ([forum: December update](https://forum.bubble.io/t/monthly-community-update-december-2026/403800)) |

#### 4. Where Bubble genuinely wins

| Row | Fact |
| --- | --- |
| Nothing to host | Bubble runs the app; workload covers the server resources to host, run and scale it ([pricing](https://bubble.io/pricing)) |
| Native iOS and Android apps | Publish to the App Store and Google Play from the editor, generally available since Nov 12 2026, with over-the-air updates on paid plans ([blog](https://bubble.io/blog/native-mobile-ga/)). A paid plan is needed to go live ([pricing](https://bubble.io/pricing)) |
| Build visually, without code | A visual editor, and the Agent generates a new app from a prompt without spending AI credits ([blog: Agent 2](https://bubble.io/blog/agent-2)) |
| Branches and backups in the plan | 10 / 25 / 150 custom branches on Growth / Team / Enterprise; restore up to 14 or 20 days back ([compare plans](https://bubble.io/pricing/compare)) |
| An MCP for your own agent | Bring Claude Code or Codex, no request limits, even on Free (beta) ([blog: Agent 2](https://bubble.io/blog/agent-2)) |

**Weak spots for a running business**
- No code export, and passwords stay behind (section 2).
- Usage pricing: workload past the plan costs $0.30 per 1,000 WU ([compare plans](https://bubble.io/pricing/compare)).
- Tax: the Stripe plugin supports fixed tax rates only ([Stripe plugin](https://manual.bubble.io/core-resources/bubble-made-plugins/stripe)).
- Prices: the web Starter plan rose from $29 to $32 a month on annual billing on Oct 20 2026 ([blog: Agent 2](https://bubble.io/blog/agent-2)).

#### 5. AI and agent features
- **Bubble AI Agent (Agent 2)**, out of beta Oct 6 2026. It builds and edits apps, spending AI credits (500 to 4,000 a month by plan). Generating a new app doesn't use credits ([blog: Agent 2](https://bubble.io/blog/agent-2); [compare plans](https://bubble.io/pricing/compare)).
- **Bubble MCP** (beta, Oct 6 2026): bring your own agent, such as Claude Code or Codex. No credits and no request limits, even on Free ([blog: Agent 2](https://bubble.io/blog/agent-2)). Listed in Claude's and ChatGPT's directories in Nov 2026 ([forum: November update](https://forum.bubble.io/t/monthly-community-update-november-2026/402513)).
- **Universal import** of Lovable, Claude Code or Replit apps (Nov 2026) (same source).
- **Dec 2026:** the Agent turns web apps into mobile apps, runs security scans and shows each edit's credit cost ([forum: December update](https://forum.bubble.io/t/monthly-community-update-december-2026/403800)).

#### 6. If you leave
- **The app:** it doesn't come with you. No code export, and the JSON only runs on Bubble ([support: exporting](https://bubble.io/support/en/articles/18337497-exporting-your-bubble-app)). The MCP can help recreate the app in code, but Bubble "doesn't guarantee perfect fidelity" (same page).
- **Data:** each data type as CSV or JSON. Files come out as links. API keys are copied by hand. User passwords don't export (same page).
- **Payments:** the Stripe plugin uses your own keys ([Stripe plugin](https://manual.bubble.io/core-resources/bubble-made-plugins/stripe)), so customers and subscriptions sit in your Stripe account and stay there. Native store subscriptions (beta) belong to Apple and Google billing **(unconfirmed: no Bubble page on moving them)**.

---

### B4. Bolt (bolt.new, by StackBlitz)

#### 1. Pricing

Monthly prices are on the pricing page. Yearly prices are drawn by the page's script, from the plan table in the page's own JavaScript (`/assets/fetch-BueeLuNH.js`). Bolt's billing help confirms "Pro 10M annual: $216 a year" ([pricing](https://bolt.new/pricing); [billing](https://support.bolt.new/account-and-subscription/billing)). The page says yearly billing saves "up to 28%" ([pricing](https://bolt.new/pricing)).

| Plan | Monthly | Yearly, per month | Includes |
| --- | --- | --- | --- |
| Free | $0 | $0 | 300K tokens a day, 1M a month, no rollover. Bolt branding. 10 MB uploads. Hosting up to 333K requests. Unlimited databases. Up to 3 collaborators per project ([pricing](https://bolt.new/pricing); [release notes, Nov 2026](https://support.bolt.new/release-notes.md)) |
| Pro, 10M tokens | $25 | $18 ($216 a year; $216 ÷ 12 = $18 **(calculation)**) | No daily limit. Tokens roll over for 2 months. Custom domain. No branding. 1M web requests. 100 MB uploads. Choice of database provider ([pricing](https://bolt.new/pricing); [billing](https://support.bolt.new/account-and-subscription/billing)) |
| Teams, per seat | $30 | $27 | Tokens per seat, not pooled. Central billing, admin controls, private npm registries ([pricing](https://bolt.new/pricing)) |
| Enterprise | Custom | Custom | SSO, audit logs, compliance support ([pricing](https://bolt.new/pricing)) |

- **Bigger Pro tiers** (monthly / yearly per month): 26M $50 / $45; 55M $100 / $90; 120M $200 / $180; 180M $300 / $270; 240M $400 / $360; 300M $500 / $450; up to 900M $1,500 / $1,350 (pricing page script, as above). Pro 26M annual is $540 a year ([billing](https://support.bolt.new/account-and-subscription/billing)).
- **Billing rules:** subscriptions aren't refundable, annual can't switch to monthly, and cancelling moves you to Free at the end of the period ([billing](https://support.bolt.new/account-and-subscription/billing)).
- **Tokens:** paid tokens roll over for 2 months. Reloads are only on the top monthly Pro tier or any annual Pro plan, and reloaded tokens don't expire. Editing in Code view uses no tokens. Cancelling loses all allocated tokens ([tokens](https://support.bolt.new/account-and-subscription/tokens)). Visual edits in the preview are free, and saving them uses tokens ([release notes, Aug 31 to Sep 6 2026](https://support.bolt.new/release-notes.md)).
- **Hosting:** Free gets 10 GB bandwidth and 333,333 requests a month, account-wide, with a hard cap: sites go offline until the reset. Pro gets 30 GB and 1M requests, then pay as you go up to a spending cap ([hosting plans](https://support.bolt.new/bolt-cloud/hosting/plans)).
- **Bolt's own transaction fee:** none named ([Stripe integration](https://support.bolt.new/integrations/stripe); [pricing](https://bolt.new/pricing)).
- **Payment processing:** your own Stripe secret key, with one-time payments and subscriptions. Needs Supabase or Bolt Database and edge functions ([Stripe integration](https://support.bolt.new/integrations/stripe)). Processor: your own Stripe.
- **History:** Pro launched at $20 for 10M tokens in Oct 2024, per a third party ([Usage Pricing](https://usagepricing.com/blueprint/bolt-new), citing [Contrary](https://research.contrary.com/company/bolt)) **(unconfirmed)**.

#### 2. What you own vs rent

| You own | You rent |
| --- | --- |
| Code: all code made with Bolt is yours, for commercial use too ([corporate and commercial use](https://support.bolt.new/account/corporate-commercial)) | Hosting on Bolt Cloud: every project gets a .bolt.host address. Custom domains need a paid plan ([hosting](https://support.bolt.new/bolt-cloud/hosting)) |
| GitHub sync: Bolt commits each working change and pulls outside edits every 30 seconds. Repositories start private. Branches can't be merged in Bolt ([Git](https://support.bolt.new/integrations/git)) | Bolt Database: Postgres with auth, server functions, storage and secrets, run by Bolt ([database](https://support.bolt.new/cloud/database)), on Supabase ([Supabase blog, Sep 30 2025](https://supabase.com/blog/bolt-cloud-launch)) |
| Zip download on desktop, run with `npm install && npm run dev` ([projects and files](https://support.bolt.new/managing-projects/projects-files)) | Custom domains don't move with a transferred project (same page) |
| Table rows export. On Pro or Teams you can claim the Bolt Database into your own Supabase account, or connect your own Supabase ([advanced database](https://support.bolt.new/bolt-cloud/database/advanced); [release notes, Nov 2025](https://support.bolt.new/release-notes.md)) | Model training: on by default outside the EU, UK and Switzerland, for content from Oct 7 2026 ([release notes](https://support.bolt.new/release-notes.md)) |
| Your own Stripe account ([Stripe integration](https://support.bolt.new/integrations/stripe)) | |

**Other hosts:** Netlify is the alternative host. Next.js server rendering is supported; other server-rendered frameworks build as static ([hosting](https://support.bolt.new/bolt-cloud/hosting)).

#### 3. Roadmap and lock-in facts, last two years

| Date | Fact |
| --- | --- |
| 2025-08 | Bolt Cloud: hosting and domains ([release notes](https://support.bolt.new/release-notes.md); [blog, Aug 14 2025](https://bolt.new/blog/bolt-cloud)) |
| 2025-09 | Claude Agent becomes the default. Bolt Database and analytics ([release notes](https://support.bolt.new/release-notes.md)) |
| 2025-10 | Automatic security reviews on publish. Google sign-in for your app's users (same) |
| 2025-11 | Export database rows (same) |
| 2026-02-21 to 03-27 | MCP connectors: built-in ones and any MCP server URL (same) |
| 2026-05-16 to 05-22 | **Open in StackBlitz export removed** for new projects and those moved to the new storage format. The zip download stays (same; [projects and files](https://support.bolt.new/managing-projects/projects-files)) |
| 2026-07-20 to 07-26 | Databases in published projects no longer pause for inactivity ([release notes](https://support.bolt.new/release-notes.md)) |
| 2026-07-27 to 08-02 | Security audit from the Publish menu on paid plans; neither the audit nor its fixes use tokens (same) |
| 2026-08-03 | **v1 Agent and Discussion Mode retired**; v1 projects switched to Bolt Agent (same) |
| 2026-08-31 to 09-06 | Visual edits in the preview, on all plans: free to make, tokens to save (same) |
| 2026-09-14 | Bolt Forge (open-source models) as a preview, and Bolt Lite at $9 a month (same) |
| 2026-10-07 | Model-training setting, on by default outside the EU, UK and Switzerland (same) |
| 2026-10-30 | New database tables private by default (same) |
| 2026-11-09 to 11-15 | Free plan limited to 3 collaborators per project (same) |
| 2026-11-30 | **Bolt Forge preview ended.** Pro loses Forge; unused Forge usage isn't converted to tokens. Lite is closed to new subscribers (same) |
| 2026-12 | Account deletion in Bolt's settings (same) |
| 2026-10-22 | Packaging changes such as SSO moving to Teams, per a third party ([Usage Pricing](https://usagepricing.com/blueprint/bolt-new)) **(unconfirmed)**; the live pricing page still lists SSO under Enterprise ([pricing](https://bolt.new/pricing)) |

#### 4. Where Bolt genuinely wins

| Row | Fact |
| --- | --- |
| Idea to running app with no setup | Hosting, a database, auth, server functions and storage come with the project ([database](https://support.bolt.new/cloud/database); [hosting](https://support.bolt.new/bolt-cloud/hosting)) |
| Free plan with hosting | 1M tokens a month and up to 333K requests of hosting on Free ([pricing](https://bolt.new/pricing); [hosting plans](https://support.bolt.new/bolt-cloud/hosting/plans)) |
| Phone apps | Expo for iOS and Android. Publishing needs a download, the EAS CLI, and Apple and Google developer accounts ([Expo](https://support.bolt.new/integrations/expo)) |
| Security checks built in | Automatic reviews on publish (Oct 2025) and a token-free audit on paid plans (Jul 2026) ([release notes](https://support.bolt.new/release-notes.md)) |
| Connectors | Built-in MCP connectors plus any MCP server URL (Feb to Mar 2026) (same) |

#### 5. AI and agent features
- Bolt is itself an AI agent: Claude Agent default since Sep 2025; agents named Standard and Max since May 2026; Claude Haiku, Sonnet and Opus 4.5 to choose from since Dec 2025 ([release notes](https://support.bolt.new/release-notes.md)).
- MCP connectors (Feb to Mar 2026), skills (Jul 2026), follow-up prompts (Dec 2026) (same).
- Bolt Forge on open-source models, Sep 14 to Nov 30 2026; now only on the closed Lite plan (same).

#### 6. If you leave
- **Code:** in your GitHub repository, or a zip ([Git](https://support.bolt.new/integrations/git); [projects and files](https://support.bolt.new/managing-projects/projects-files)).
- **Data:** export table rows, or claim the database into your own Supabase on Pro or Teams ([advanced database](https://support.bolt.new/bolt-cloud/database/advanced)).
- **Plan:** cancelling moves you to Free at the end of the period and loses all allocated tokens ([billing](https://support.bolt.new/account-and-subscription/billing); [tokens](https://support.bolt.new/account-and-subscription/tokens)). On Free, published custom-domain sites stay online but can't be republished, and the badge comes back ([hosting](https://support.bolt.new/bolt-cloud/hosting)). Free hosting stops at its monthly cap until the reset ([hosting plans](https://support.bolt.new/bolt-cloud/hosting/plans)).
- **Payments:** your own Stripe key, so customers and subscriptions are in your Stripe account ([Stripe integration](https://support.bolt.new/integrations/stripe)).

---

### B5. v0 (by Vercel)

#### 1. Pricing

v0's plans, from the docs (updated 2026-12-09) and the pricing page ([docs: pricing](https://v0.app/docs/pricing); [pricing](https://v0.app/pricing)). Neither lists yearly billing, so the monthly price is the only price.

| Plan | Price | Credits |
| --- | --- | --- |
| Free | $0 | 7 messages a day. New users get $5 of credits once; existing Free users keep $5 a month |
| Premium | $20 a month | $20 a month. Being sunset, closed to new users |
| Plus | $30 a user a month | $30 a user a month, plus $2 of daily login credits. Team features, shared credit pool |
| Business | $100 a user a month | As Plus, plus data opt-out |
| Enterprise | Custom | SAML SSO, RBAC, priority access |

- **Credits:** monthly credits roll over and expire after 65 days. Bought credits expire a year after purchase and need an active paid plan. Daily login credits expire at the end of the day. When credits run out, generation pauses ([docs: pricing](https://v0.app/docs/pricing)).
- **Model prices** per 1M tokens (input / output): Mini $0.10 / $0.50, Pro $2 / $10, Max $4 / $20, Max Fast $8 / $40 ([docs: pricing](https://v0.app/docs/pricing)).
- **ChatGPT:** a ChatGPT subscription can pay for responses from OpenAI models, with a small fee in v0 credits on each request ([docs: pricing](https://v0.app/docs/pricing)).
- **Vercel hosting:** Hobby is $0 with caps that can't be bought past. Vercel's terms limit Hobby to "personal or non-commercial use" ([Vercel terms, section 4](https://vercel.com/legal/terms); [Hobby plan](https://vercel.com/docs/plans/hobby)). Pro is $20 a month per developer seat with $20 of usage credit ([Vercel pricing](https://vercel.com/pricing)). If you already have a Hobby team, a new team needs Vercel Pro at $20 a month, which adds no v0 features ([v0 docs](https://v0.app/docs/llms.txt), Vercel integration page).
- **v0's own transaction fee:** none named. **Processing:** Stripe through the Vercel Marketplace, as a sandbox you then claim into a new or existing Stripe account. "Commerce mode" on publish flags unclaimed Stripe sandboxes ([Stripe GA, Mar 5 2026](https://vercel.com/changelog/stripe-is-now-generally-available-on-the-marketplace-and-v0); [v0 docs](https://v0.app/docs/llms.txt)). Processor: your own Stripe.
- **History** (third party): Team at $30 renamed Plus on Jul 21 2026; Free's $5 turned one-time for new users on Oct 5 2026; token rates roughly doubled in Feb 2026 ([Usage Pricing](https://usagepricing.com/blueprint/v0)) **(unconfirmed)**. Vercel's own post moved v0 to token-metered credits on May 13 2025 ([Vercel blog](https://vercel.com/blog/updated-v0-pricing)).

#### 2. What you own vs rent

| You own | You rent |
| --- | --- |
| Code: "Vercel doesn't own the code generated" ([FAQs](https://v0.app/docs/faqs)). Output can resemble other users' (same) | Training: v0 may train on your prompts and content unless you're on Enterprise or have opted out in Vercel's settings ([FAQs](https://v0.app/docs/faqs)). Business includes data opt-out ([docs: pricing](https://v0.app/docs/pricing)) |
| GitHub: v0 creates a private repository, which becomes the source of truth, with a working branch and pull request per chat ([GitHub](https://v0.app/docs/github)) | Deploys go to a Vercel project, with preview and production URLs ([deployments](https://v0.app/docs/deployments)). A v0 account is a Vercel account ([v0 docs](https://v0.app/docs/llms.txt)) |
| Export: "You can still export code and deploy elsewhere" ([v0 docs](https://v0.app/docs/llms.txt), GitHub page). For the full experience (environment variables, deployments, previews) the repository should be connected to a Vercel project (same page) | Databases from the Vercel Marketplace (Supabase, Neon, Upstash, Blob), each provisioned as a new account on that service ([databases](https://v0.app/docs/databases)) |
| Your own Stripe account, once claimed ([Stripe GA](https://vercel.com/changelog/stripe-is-now-generally-available-on-the-marketplace-and-v0)) | Custom domains through Vercel ([deployments](https://v0.app/docs/deployments)) |

**What it generates:** full-stack Next.js by default (server actions, API routes, React Server Components), with React, TypeScript, Tailwind and shadcn/ui. "Production-ready, full-stack web apps" from prompts, screenshots, mockups or Figma ([v0 docs](https://v0.app/docs/llms.txt), full-stack and FAQ pages; [Figma](https://v0.app/docs/figma)).

#### 3. Roadmap and lock-in facts, last two years

| Date | Fact |
| --- | --- |
| 2025-05-13 | Token-metered credits: Free $5, Premium $20, Team $30 a user ([Vercel blog](https://vercel.com/blog/updated-v0-pricing)) |
| 2025-08-11 | v0.dev becomes v0.app, an agent ([Vercel blog](https://vercel.com/blog/v0-app)) |
| 2026-02-03 | "The new v0": sandbox runtime, repository import, a Git panel with branches and pull requests, Snowflake and AWS ([Vercel blog](https://vercel.com/blog/introducing-the-new-v0)) |
| 2026-03-05 | Stripe generally available on the Marketplace and v0 ([changelog](https://vercel.com/changelog/stripe-is-now-generally-available-on-the-marketplace-and-v0)) |
| 2026-12-09 | Premium is "in the process of being sunsetted" and closed to new users. New Free users get $5 once; existing Free users keep $5 a month ([docs: pricing](https://v0.app/docs/pricing)) |
| 2025-11 to 2026-11 | Business at $100 (Nov 2025); $2 daily credits and Free capped at 7 messages a day (Dec 2025); Team renamed Plus (Jul 21 2026); ChatGPT option (Oct 15 2026); spend caps (Nov 20 2026) ([Usage Pricing](https://usagepricing.com/blueprint/v0), third party) **(unconfirmed dates)** |

#### 4. Where v0 genuinely wins

| Row | Fact |
| --- | --- |
| UI from a prompt, a screenshot or Figma | Upload screenshots or mockups, or import Figma designs, and v0 turns them into working code ([v0 docs](https://v0.app/docs/llms.txt), FAQ; [Figma](https://v0.app/docs/figma)) |
| Idea to deployed app | Deploys to Vercel, with custom domains through Vercel ([deployments](https://v0.app/docs/deployments)) |
| A preview for every change | Working branches get preview deployments with their own URLs; publishing updates production ([deployments](https://v0.app/docs/deployments)) |
| Visual design mode on the running app | Select an element, tweak type, colour, spacing and borders, then apply the edits to the source as a new version ([v0 docs](https://v0.app/docs/llms.txt), Design mode page) |
| Vercel's compliance | SOC 2, ISO 27001 and PCI attestations, per v0's own comparison page ([v0 vs Bolt](https://v0.app/docs/v0-vs-bolt)) |

#### 5. AI and agent features
- v0 is itself an agent: it opens and uses the apps it builds, sends screenshots as it works and fixes problems ([v0 docs](https://v0.app/docs/llms.txt)). "Fix with v0" for failed builds: some free uses a day on paid plans, then credits (same).
- v0 MCP server: create and manage chats and deploy to Vercel, over OAuth. Bring your own MCP servers and Marketplace MCPs (same).
- Agents pre-installed in the sandbox, Claude Code among them (same).
- v0 CMS (beta): posts, pages and listings edited in a dashboard, stored as Markdown in the repository (same).
- New v0 API (Aug 5 2026) ([Vercel blog list](https://vercel.com/blog/category/v0)). Platform API (Jul 23 2025) (same).

#### 6. If you leave
- **Code:** already in your GitHub repository; export it and deploy elsewhere ([GitHub](https://v0.app/docs/github); [v0 docs](https://v0.app/docs/llms.txt)).
- **Plan:** cancelling moves you to Free at the end of the period, and unused monthly credits don't carry over. Bought credits stay but need a paid plan ([docs: pricing](https://v0.app/docs/pricing)).
- **Data:** databases are accounts on Supabase, Neon or Upstash, provisioned through the Marketplace ([databases](https://v0.app/docs/databases)). How they move off Vercel's Marketplace billing is **(unconfirmed)**.
- **Payments:** a claimed Stripe account is yours, so customers and subscriptions stay in it ([Stripe GA](https://vercel.com/changelog/stripe-is-now-generally-available-on-the-marketplace-and-v0)).

---

### Couldn't confirm
- **Bubble:** workload tier prices (third party only). The old monthly Starter price. How native store subscriptions move. Apple's and Google's fees on Bubble IAP weren't researched.
- **Bolt:** the Oct 2024 launch price. The Oct 22 2026 packaging change (SSO to Teams).
- **v0:** the dates in the third-party pricing timeline (Team to Plus, Free credit change). Moving Marketplace databases off Vercel billing.
- **Stripe:** the US card rate wasn't re-read today (geo-served Czech page).

### Sources (read 2026-12-09)

**Bubble**
- Pricing: https://bubble.io/pricing
- Compare plans: https://bubble.io/pricing/compare
- Support, pricing and plans: https://bubble.io/support/en/articles/10845711-pricing-and-plans
- Manual, pricing plans: https://manual.bubble.io/account-and-marketplace/account-and-billing/pricing-plans
- Manual, Stripe plugin: https://manual.bubble.io/core-resources/bubble-made-plugins/stripe
- Manual, application and data ownership: https://manual.bubble.io/account-and-marketplace/application-and-data-ownership
- Support, exporting your app: https://bubble.io/support/en/articles/18337497-exporting-your-bubble-app
- Blog, native mobile beta: https://bubble.io/blog/native-mobile-beta/
- Blog, native mobile GA: https://bubble.io/blog/native-mobile-ga/
- Blog, Agent 2: https://bubble.io/blog/agent-2
- Blog, October 2026 security: https://bubble.io/blog/october-2026-security-ai-cyberattacks/
- Blog, in-app purchases: https://bubble.io/blog/how-to-set-up-in-app-purchases/
- Forum, IAP subscriptions beta: https://forum.bubble.io/t/new-feature-in-app-purchase-subscriptions-are-here-beta/390681
- Forum, October update: https://forum.bubble.io/t/monthly-community-update-october-2026/401306
- Forum, November update: https://forum.bubble.io/t/monthly-community-update-november-2026/402513
- Forum, December update: https://forum.bubble.io/t/monthly-community-update-december-2026/403800
- Forum, Starter price thread: https://forum.bubble.io/t/bubbles-new-starter-plan-pricing-risks-developing-economies/401358
- Emergent, Bubble pricing (third party): https://emergent.sh/learn/bubble-pricing
- Axon Build, Bubble pricing (third party): https://axonbuild.com/blog/bubble-pricing/

**Bolt**
- Pricing: https://bolt.new/pricing
- Billing: https://support.bolt.new/account-and-subscription/billing
- Tokens: https://support.bolt.new/account-and-subscription/tokens
- Hosting: https://support.bolt.new/bolt-cloud/hosting
- Hosting plans: https://support.bolt.new/bolt-cloud/hosting/plans
- Database: https://support.bolt.new/cloud/database
- Advanced database: https://support.bolt.new/bolt-cloud/database/advanced
- Stripe integration: https://support.bolt.new/integrations/stripe
- Git: https://support.bolt.new/integrations/git
- Expo: https://support.bolt.new/integrations/expo
- Projects and files: https://support.bolt.new/managing-projects/projects-files
- Corporate and commercial use: https://support.bolt.new/account/corporate-commercial
- Release notes: https://support.bolt.new/release-notes.md
- Blog, Bolt Cloud: https://bolt.new/blog/bolt-cloud
- Supabase, Bolt Cloud launch: https://supabase.com/blog/bolt-cloud-launch
- Usage Pricing, Bolt (third party): https://usagepricing.com/blueprint/bolt-new
- Contrary, Bolt (third party): https://research.contrary.com/company/bolt

**v0 and Vercel**
- Pricing: https://v0.app/pricing
- Docs, pricing: https://v0.app/docs/pricing
- Docs, full index: https://v0.app/docs/llms.txt
- Docs, FAQs: https://v0.app/docs/faqs
- Docs, GitHub: https://v0.app/docs/github
- Docs, deployments: https://v0.app/docs/deployments
- Docs, databases: https://v0.app/docs/databases
- Docs, Figma: https://v0.app/docs/figma
- Docs, v0 vs Bolt: https://v0.app/docs/v0-vs-bolt
- Vercel blog, updated v0 pricing: https://vercel.com/blog/updated-v0-pricing
- Vercel blog, v0.app: https://vercel.com/blog/v0-app
- Vercel blog, the new v0: https://vercel.com/blog/introducing-the-new-v0
- Vercel blog, v0 category: https://vercel.com/blog/category/v0
- Vercel changelog, Stripe GA: https://vercel.com/changelog/stripe-is-now-generally-available-on-the-marketplace-and-v0
- Vercel pricing: https://vercel.com/pricing
- Vercel Hobby plan: https://vercel.com/docs/plans/hobby
- Vercel terms: https://vercel.com/legal/terms
- Usage Pricing, v0 (third party): https://usagepricing.com/blueprint/v0

**Stripe**
- Stripe pricing: https://stripe.com/pricing

---

# 6. Starter kits: ShipFast, MakerKit, supastarter and Open SaaS

Researched on 2026-12-09 from each vendor's own pages. Third-party sources appear only where the vendor says nothing, and are labelled. Prices are in USD.

All four kits are code you own once you have it, so the "rent" questions here are about the licence, what's included and who maintains the kit. None of them takes a cut of your sales: you connect your own payment provider account. That's why each section 1 gives the one-off price and the licence instead of a fee table, and why no entry has a `cost` block (the lead's note: no checkout fees to compare).

**WithSeismic Starter, for the comparisons:** it's MIT-licensed ([LICENSE in the repo](https://github.com/dougwithseismic/react-saas-starter)) and free. The stack is React (Vite, TanStack Router and Query) with a Hono API and Postgres through Drizzle. It includes:

- sign-in by password, emailed link, passkey, Google or GitHub, with two-factor;
- organisations with roles and invitations;
- Stripe billing per organisation, flat or per seat, with usage meters, yearly plans and trials;
- an admin panel with impersonation and an audit log;
- a marketing site edited in the browser, with pages in more languages;
- A/B tests, affiliates, courses, a newsletter, a community, events and a store;
- MCP agent tools and a handbook page for each part, with `pnpm verify`, integration tests and Playwright.

Deployment is Railway's one-click template or Docker Compose. No AI model runs in the product, and there's no Discord or other community space for WithSeismic Starter. Sources: `docs/handbook/00-start-here.md`, `20-billing.md`, `22-admin-panel.md`, `23-site-editor.md`, `30-deployment.md`, `31-testing.md`, `40-courses.md`, and the feature catalogue's `languages` entry.

**Context for all four kits:** Lemon Squeezy is closing. On 16 Nov 2026 it stopped taking new store sign-ups, and it will stop processing payments on 31 Mar 2027. Sellers are pointed to Stripe Managed Payments ([Lemon Squeezy: "Saying goodbye to Lemon Squeezy", 16 Nov 2026](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy)). ShipFast, Open SaaS and MakerKit's Supabase kit still list Lemon Squeezy as a payment option. supastarter removed it on 1 Dec 2026.

### Summary

| Kit | Price today (one-off) | Licence | Stack | Last release seen |
|---|---|---|---|---|
| ShipFast | Starter $199 (struck-through $299); All-in $249 (struck-through $349); with CodeFast $299 | Personal or Team; unlimited projects; no resale as a boilerplate; no refund once you have the repo | Next.js (App or Pages Router), JS or TS, NextAuth, MongoDB or Supabase, Stripe or Lemon Squeezy, Mailgun or Resend | Its own page: "Last update 10 months ago" (so about Feb 2026, **(calculation)**) |
| MakerKit | Pro $226.85 (listed $349); Teams $421.85 (listed $649); Cloudflare kit $199 / $399 launch price | 1 developer (Pro) or up to 5 (Teams); unlimited own products; no open-sourcing; client work needs Teams plus a licence per client; lifetime updates within the kit; no refunds | Next.js 16, React Router 8 or TanStack Start; Supabase, Drizzle or Prisma (Better Auth); separate Cloudflare kit | 24 Nov 2026 (Cloudflare kit); 7 Oct 2026 (Next.js 16.4) |
| supastarter | Solo $249 until 31 Dec 2026 (then $349); Startup $799; Agency $1,499 | Unlimited projects; no reselling the codebase; public repos only with the author's permission; one framework per purchase | Next.js or TanStack Start; Hono, oRPC; Prisma or Drizzle; Better Auth; Stripe, Polar, Creem or Dodo Payments | 1 Dec 2026 (Lemon Squeezy removed); pricing page "Last updated 3 days ago" |
| Open SaaS | Free | MIT | Wasp (React, Node.js/Express, Prisma, Postgres); Stripe, Polar or Lemon Squeezy | Last commit 4 Dec 2026; Wasp v0.26.1 stable (23 Oct 2026), v0.27.0-rc.1 (23 Nov 2026) |

What each kit includes, with WithSeismic Starter for reference:

| | Auth | Billing providers | Admin | CMS/blog | i18n | AI |
|---|---|---|---|---|---|---|
| ShipFast | Google OAuth, magic links | Stripe, Lemon Squeezy | Not listed | Blog (code), SEO | Not listed | ChatGPT prompts for terms and privacy; none in the product |
| MakerKit | Personal and team accounts, roles; passkeys (Jun 2026) | Stripe, Lemon Squeezy, Paddle (Supabase kit docs) | Super admin | Blog and docs; Keystatic, WordPress or Supabase CMS | Yes | AGENTS.md, MCP server, agent skills |
| supastarter | Password, passkeys, magic links, OAuth, 2FA | Stripe, Polar, Creem, Dodo Payments | Superadmin with impersonation | MDX blog, Fumadocs docs | Yes, including mail templates | Chatbot example, AI adapters, AGENTS.md and skills |
| Open SaaS | Email (verified), Google, GitHub, Slack, Microsoft | Stripe, Polar, Lemon Squeezy (Paddle guide) | Admin dashboard with analytics | Astro Starlight docs and blog | Not listed | OpenAI example with function calling; agent rules and skills |
| WithSeismic Starter | Password, emailed link, passkey, Google, GitHub, 2FA, organisation SSO | Stripe (Stripe Tax available) | Admin with impersonation and audit log | Page editor, newsletter, answers, docs | Pages, answers and docs in more languages | MCP agent tools; no model in the product |

---

### ShipFast

#### 1. Pricing

All three plans are one-off payments ([shipfa.st](https://shipfa.st), pricing section):

| Plan | Price today | Struck-through price | Includes |
|---|---|---|---|
| Starter | $199 | $299 | The Next.js boilerplate, SEO and blog, Mailgun emails, Stripe or Lemon Squeezy, MongoDB or Supabase, Google OAuth and magic links, components and animations, ChatGPT prompts for terms and privacy. **Greyed out (not included):** the Discord community and leaderboard, the "$1,210 worth of discounts" and **lifetime updates**. |
| All-in | $249 | $349 | Everything in Starter, plus the Discord and leaderboard, the discounts and lifetime updates. The card reads "Updated 10 months ago". |
| ShipFast + CodeFast | $299 | $648 | All-in plus CodeFast, a course listed as a "$299 value". |

- **Discount banner:** "$100 off for the first 8470 customers (15 left)" ([shipfa.st](https://shipfa.st)).
- **Starter vs All-in:** read from the page's markup. The Starter card's last three items carry the greyed-out style ([shipfa.st](https://shipfa.st), HTML read 2026-12-09).
- **PayPal:** you can pay the same amounts by PayPal ([shipfa.st FAQ](https://shipfa.st)).
- **Transaction fees:** none from ShipFast. Payments run through your own Stripe or Lemon Squeezy account ([shipfa.st](https://shipfa.st)). Lemon Squeezy stops processing payments on 31 Mar 2027 ([Lemon Squeezy](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy)).
- **Running costs:** the FAQ says hosts like Vercel host a project for free and MongoDB and Supabase have free tiers, so a first app can launch at $0 a month. Magic-link sign-ups cost "$1 per 1,000 users" ([shipfa.st FAQ](https://shipfa.st)).
- **Refunds:** none once you have repo access ([shipfa.st FAQ](https://shipfa.st); [terms, last updated 21 Jun 2024](https://shipfa.st/tos)).

#### 2. What you own vs rent

- **Code:** you get the private repository in JavaScript or TypeScript, with the App Router or the Pages Router, your choice once you have access ([shipfa.st FAQ](https://shipfa.st)).
- **Licence** ([shipfa.st/license](https://shipfa.st/license), last updated 21 Aug 2023):
  - There's a Personal and a Team licence, and both allow unlimited projects.
  - You may not resell or redistribute the boilerplate "as a standalone product".
  - Open-sourcing isn't addressed.
  - The terms also say the licensor can end the licence "without conditions or prerequisites" ([shipfa.st/tos](https://shipfa.st/tos)).
- **Members:** users sit in your own MongoDB or Supabase database ([shipfa.st/docs](https://shipfa.st/docs)).
- **Payments:** your own Stripe or Lemon Squeezy account ([shipfa.st](https://shipfa.st)).
- **Design:** copy-and-paste sections (pricing, FAQ, blog) and UI components, changed in code ([shipfa.st FAQ](https://shipfa.st)).
- **What's included** ([shipfa.st/docs](https://shipfa.st/docs); [shipfa.st](https://shipfa.st)):
  - **Docs features:** SEO, database, emails, payments, Google OAuth, magic links, customer support, error handling and analytics.
  - **Docs security pages:** rate limiting and an OpenAI monthly budget.
  - **Not listed anywhere:** an admin panel, organisations or teams, i18n, courses, a community, a store, affiliates or A/B tests. There's no tests page in the docs index.
- **Stack details:** NextAuth, Node 18.17 or later, Resend or Mailgun ([shipfa.st/docs](https://shipfa.st/docs)). The FAQ says the libraries can be swapped, for example Postgres instead of MongoDB ([shipfa.st FAQ](https://shipfa.st)).

#### 3. Roadmap and lock-in facts

- **Update cadence:** the FAQ says "Last update 10 months ago" (read 2026-12-09) ([shipfa.st FAQ](https://shipfa.st)). That puts the last update around February 2026 **(calculation)**.
  - A third party (AI IDE List, 21 Oct 2026) said the site then read "approximately eight months ago", which is consistent ([aiidelist.com](https://aiidelist.com/blog/shipfast-revenue-collapse-marc-lou-2026), third party).
  - The FAQ explains the policy as: you get an update when Marc Lou improves or fixes ShipFast for his own launches ([shipfa.st FAQ](https://shipfa.st)).
- **Maintainer:** Marc Lou, alone. TrustMRR, Marc Lou's own revenue tracker verified through Stripe, lists ShipFast as founded July 2023 in Singapore, with one team member ([trustmrr.com/startup/shipfast](https://trustmrr.com/startup/shipfast), vendor-adjacent).
- **Revenue:**
  - TrustMRR shows $548 in the last 30 days and $1,273,739 all-time, last updated 9 Dec 2026 ([trustmrr.com](https://trustmrr.com/startup/shipfast)).
  - A third party reports Marc Lou posting on 20 Oct 2026 that monthly revenue fell from $126k in 2024 to $2k in 2026 ([aiidelist.com](https://aiidelist.com/blog/shipfast-revenue-collapse-marc-lou-2026), third party; **(unconfirmed)**: X post not read).
  - Kept off the page.
- **Lemon Squeezy:** one of ShipFast's two payment options. It closed to new stores on 16 Nov 2026 and stops processing on 31 Mar 2027 ([Lemon Squeezy](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy)).
- **Price rises:** the terms say "the price may increase" ([shipfa.st/tos](https://shipfa.st/tos)).

#### 4. Where ShipFast genuinely wins

| Row | Fact |
|---|---|
| Built on Next.js, in JavaScript or TypeScript | App Router or Pages Router, JS or TS ([shipfa.st FAQ](https://shipfa.st)). WithSeismic Starter is React, Vite and Hono, in TypeScript only |
| A choice of database | MongoDB or Supabase ([shipfa.st](https://shipfa.st)). We take any Postgres (Supabase's Postgres included), but not MongoDB |
| Launch on free hosting | Vercel and free MongoDB or Supabase tiers, so $0 a month for a first app ([shipfa.st FAQ](https://shipfa.st)). We need a server and Postgres (about $20 a month on Railway) |
| A large makers' community | 8,455 makers have bought it; the All-in plan has a Discord of "5,000+ makers" and a revenue leaderboard ([shipfa.st](https://shipfa.st)) |
| Less code to learn | Sign-in, payments, emails, SEO and a blog, with copy-and-paste sections ([shipfa.st](https://shipfa.st); [docs](https://shipfa.st/docs)). WithSeismic Starter holds a whole business, so there's more to read |

#### 5. AI and agent features

- The homepage says the codebase gives "your AI code editor" real context ([shipfa.st FAQ](https://shipfa.st)).
- It includes ChatGPT prompts for the terms and privacy pages, and a docs page on capping your OpenAI monthly budget ([shipfa.st](https://shipfa.st); [docs](https://shipfa.st/docs)).
- No AI feature in the product is listed. No dates are given.

#### 6. If you leave

- The code is already yours, and your users stay in your own database. Payments stay in your Stripe or Lemon Squeezy account ([shipfa.st](https://shipfa.st)).
- Lemon Squeezy sellers must move by 31 Mar 2027 in any case ([Lemon Squeezy](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy)).
- **Moving to WithSeismic Starter:**
  - Users export from MongoDB or Supabase. An agent-written script adds them, and they sign in with an emailed link.
  - Stripe customers stay in the same Stripe account.
  - Pages are rebuilt in the editor.

---

### MakerKit

The vendor writes "MakerKit": in its titles, the pricing page and the FAQ. The legal entity is "Makerkit Pte Ltd" ([makerkit.dev/pricing](https://makerkit.dev/pricing)).

#### 1. Pricing

Prices are one-off: "One-time payment, no subscriptions" ([makerkit.dev/pricing](https://makerkit.dev/pricing)).

| Kit | Pro (1 developer) | Teams (up to 5) |
|---|---|---|
| Supabase (Next.js 16, React Router 8, TanStack Start, plus the React Native companion) | $226.85 today, listed $349 | $421.85 today, listed $649 |
| Drizzle (Next.js 16, TanStack Start; Better Auth) | $226.85, listed $349 | $421.85, listed $649 |
| Prisma (Next.js 16, TanStack Start; Prisma 7, Better Auth) | $226.85, listed $349 | $421.85, listed $649 |
| Cloudflare (Void Pages, React 19, VitePlus, Drizzle, Postgres, Better Auth), sold separately | $199 launch price, listed $349 | $399 launch price, listed $649 |

- **Current prices:** the FAQ states the $226.85 and $421.85 prices as the current ones. It calls the Cloudflare prices launch offers. No end date is given for either ([makerkit.dev/pricing](https://makerkit.dev/pricing)).
- **Pro vs Teams:** both ship the same code. Teams adds collaborators and a private Discord channel. You can upgrade by paying the difference ([makerkit.dev/pricing](https://makerkit.dev/pricing)).
- **Kits:** a licence covers the stack you choose. Switching stack is a new purchase, at a discount ([makerkit.dev/pricing FAQ](https://makerkit.dev/pricing)).
- **Free option:** MakerKit Lite, MIT-licensed, with the same structure but without billing, teams or the admin panel ([makerkit.dev/pricing FAQ](https://makerkit.dev/pricing)).
- **Transaction fees:** none from MakerKit. Billing is wired to your own provider: Stripe, Lemon Squeezy or Paddle on the Supabase kit ([billing docs](https://makerkit.dev/docs/next-supabase-turbo/billing/overview)). Paddle is also a plugin ([plugin post, 11 Feb 2026](https://makerkit.dev/blog/changelog/introducing-makerkit-plugin-system)).
- **Refunds:** "MakerKit does not offer refunds for source-code purchases" ([makerkit.dev/pricing](https://makerkit.dev/pricing)).

#### 2. What you own vs rent

- **Licence** ([makerkit.dev/license](https://makerkit.dev/license), last updated 14 Oct 2026):
  - **Projects:** unlimited end products for your own use or business.
  - **Client work:** not allowed on the Developer (Pro) licence. It's allowed on Team, but a client who receives the code needs their own licence.
  - **Publishing and resale:** you can't open-source, publish or redistribute the code. You can't sell templates or starter kits made from it.
  - **Seats:** each seat is one named person.
  - **Updates:** lifetime, for the kit you bought and its later versions in the same line. Makerkit decides what counts as a new kit.
  - **Termination:** the licence ends automatically on a breach, and you must delete your copies.
- **Members:** in Supabase, or the Postgres you choose for Drizzle or Prisma, in your own account ([makerkit.dev/pricing](https://makerkit.dev/pricing)).
- **Payments:** your own Stripe, Lemon Squeezy or Paddle account. Models are flat, per seat, metered, one-off and credit-based ([billing docs](https://makerkit.dev/docs/next-supabase-turbo/billing/overview)). The Lemon Squeezy docs page makes no mention of the shutdown (read 2026-12-09).
- **Design:** shadcn UI with a free Figma UI kit. Blog and docs content comes through Keystatic, WordPress or Supabase ([pricing](https://makerkit.dev/pricing); [CMS docs](https://makerkit.dev/docs/next-supabase-turbo/content/cms)).
- **What's included:**
  - **Pricing table:** marketing pages, authentication, translations (i18n), dashboard demo, profile or account settings, Figma UI kit, AI agent rules, MCP server, blog, documentation, billing, super admin, and organisations or teams ([makerkit.dev/pricing](https://makerkit.dev/pricing)).
  - **Plugins** (11 Feb 2026, 13 named): feedback, waitlist, testimonials, roadmap, Paddle, GA4, PostHog, Umami, SigNoz, Honeybadger, Directus, Meshes and Supabase CMS ([plugin post](https://makerkit.dev/blog/changelog/introducing-makerkit-plugin-system)).
  - **Not in the feature list or the plugins:** courses, community, store, newsletter, affiliates or A/B tests.
- **Mobile:** the Supabase licence includes the React Native (Expo) companion ([makerkit.dev/react-native-supabase](https://makerkit.dev/react-native-supabase)):
  - native iOS and Android apps, with sign-in (MFA and OAuth) and teams;
  - checkout runs on the web, to avoid app-store commissions;
  - push notifications are "planned, not built".

#### 3. Roadmap and lock-in facts

- **Pricing model:** MakerKit is now one-off. Its FAQ says sources calling it a subscription "are out of date" ([makerkit.dev/pricing](https://makerkit.dev/pricing)). The date of the switch is **(unconfirmed)**.
- **Releases in 2026** ([makerkit.dev/changelog](https://makerkit.dev/changelog)):
  - 11 Feb: plugin system and CLI v2;
  - 24 Mar: Supabase kit v3;
  - 6 May: one-command theme switch;
  - 19 Jun: passkeys;
  - 9 Jul: TanStack Start kits;
  - 4 Aug: v4 with Next.js Cache Components (Next.js 16.3 minimum);
  - 13 Aug: Expo kit;
  - 8 Sep: Better Auth 1.7;
  - 7 Oct: Next.js 16.4;
  - 24 Nov: Cloudflare kit.
- **Licence terms:** last changed 14 Oct 2026 ([makerkit.dev/license](https://makerkit.dev/license)).
- **Price changes:** none found other than the switch from subscription to one-off. The current prices are below list ([makerkit.dev/pricing](https://makerkit.dev/pricing)).

#### 4. Where MakerKit genuinely wins

| Row | Fact |
|---|---|
| Choice of framework and database | Next.js 16, React Router 8 or TanStack Start; Supabase, Drizzle or Prisma; a Cloudflare kit ([pricing](https://makerkit.dev/pricing)). WithSeismic Starter is one stack |
| A mobile app for iOS and Android | Expo companion included with the Supabase licence ([react-native-supabase](https://makerkit.dev/react-native-supabase)). We have a home-screen PWA |
| Supabase-native | Supabase Auth, Storage, Postgres and RLS ([pricing](https://makerkit.dev/pricing)). We use Better Auth on any Postgres |
| A choice of payment provider | Stripe, Lemon Squeezy or Paddle ([billing docs](https://makerkit.dev/docs/next-supabase-turbo/billing/overview)). We're Stripe only |
| Support on Discord | Discord support for every licence and a private channel on Teams; customers vote on what's built next ([pricing](https://makerkit.dev/pricing)) |

#### 5. AI and agent features

- **9 Jul 2026:** the TanStack Start kits ship with an MCP server, agent rules and skills ([changelog](https://makerkit.dev/changelog)).
- **24 Nov 2026:** the Cloudflare kit ships with agent rules, an MCP server and skills ([changelog](https://makerkit.dev/changelog)).
- **11 Feb 2026:** CLI v2 with "AI-Powered Merges" for project updates (post title) ([makerkit.dev/blog/changelog](https://makerkit.dev/blog/changelog)).
- Every licence includes AGENTS.md and the MakerKit MCP server ([pricing](https://makerkit.dev/pricing)).
- No AI feature inside the product is listed.

#### 6. If you leave

- You keep the code you've already built, but it can't be published. The licence ends on a breach, and then you must delete your copies ([makerkit.dev/license](https://makerkit.dev/license)).
- Members and payments are in your own Supabase or Postgres and your own payment provider account ([pricing](https://makerkit.dev/pricing); [billing docs](https://makerkit.dev/docs/next-supabase-turbo/billing/overview)).
- **Moving to WithSeismic Starter:** dump the Postgres data. An agent maps it into Drizzle migrations and adds the users. Stripe stays the same account.

---

### supastarter

The vendor writes "supastarter", lower case ([supastarter.dev](https://supastarter.dev)).

#### 1. Pricing

The purchase is one-off: "One-time purchase. Lifetime access." ([supastarter.dev/pricing](https://supastarter.dev/pricing)).

| Plan | Price | Seats | Projects | Extras |
|---|---|---|---|---|
| Solo | $249 until 31 Dec 2026 23:59 Berlin time (Christmas sale), then $349 | 1 developer seat | "Unlimited Personal Projects (Commercial use allowed)" | Lifetime updates |
| Startup | $799 | Up to 5 | Unlimited team projects | 60-minute consulting call, priority email support |
| Agency | $1,499 | Up to 10 | "Unlimited Client Projects" | Consulting call, white-label, private Discord channel with founder access |
| Expert consulting call | $149 | | | 60 minutes, 1-on-1 |

- **Framework:** "You buy one framework version." Next.js and TanStack Start are sold separately ([pricing FAQ](https://supastarter.dev/pricing)).
- **Same code on every plan:** every plan includes authentication, billing, organisations, i18n, AGENTS.md and agent skills, a marketing site and docs. "You are buying seats and support, not a smaller codebase" ([pricing](https://supastarter.dev/pricing)).
- **Discounts and currency:** a purchasing-power parity discount where available. Prices are in USD, or EUR in the euro area ([pricing FAQ](https://supastarter.dev/pricing)).
- **Done-for-you:** FeatherFlow builds an MVP for you, at no listed price ([pricing](https://supastarter.dev/pricing)).
- **Transaction fees:** none from supastarter. You connect Stripe, Polar, Creem or Dodo Payments ([payments docs](https://supastarter.dev/docs/nextjs/payments/overview)).
- **Refunds:** not mentioned in the FAQ or the terms ([FAQ](https://supastarter.dev/faq); [terms](https://supastarter.dev/legal/terms-of-service)) **(unconfirmed)**.

#### 2. What you own vs rent

- **Licence** ([supastarter.dev/legal/license](https://supastarter.dev/legal/license); no date shown):
  - **Grant:** ongoing, non-exclusive and worldwide.
  - **Projects and clients:** unlimited end products, "for yourself or for multiple clients". The pricing page frames client projects as the Agency plan.
  - **Resale:** you can't sell the codebase itself.
  - **Redistribution and public repos:** neither without the author's permission. With permission, a public repo goes under a fair-code licence (others can't use it commercially).
  - **Sharing:** you can't share your licence.
- **Terms:** governed by German law, and changes take effect on publication ([terms](https://supastarter.dev/legal/terms-of-service)).
- **Members:** in your own database through Prisma or Drizzle ([supastarter.dev](https://supastarter.dev)).
- **Payments** ([payments docs](https://supastarter.dev/docs/nextjs/payments/overview); [homepage](https://supastarter.dev)):
  - Stripe, Polar, Creem or Dodo Payments, switched by changing the export in one file.
  - Subscriptions, one-off, usage-based and seat-based billing.
- **What's included** ([supastarter.dev](https://supastarter.dev)):
  - auth: password, passkeys, magic links, OAuth and 2FA, on Better Auth;
  - organisations, with invites, roles and organisation billing;
  - a superadmin with impersonation;
  - a multi-language MDX blog and Fumadocs docs;
  - i18n, including mail templates;
  - an AI chatbot example and AI adapters;
  - email templates with a choice of provider;
  - S3-compatible storage;
  - background jobs on trigger.dev, and QStash for cron;
  - analytics with a choice of provider.
  - The stack is React, TypeScript, Tailwind, Base UI, Hono, oRPC and TanStack Query.
  - **Not listed:** courses, community, store, newsletter, affiliates or A/B tests.
- **Community:** "trusted by 1525 developers" ([pricing](https://supastarter.dev/pricing)). There's a Discord of "1200+ members", and paying customers get a dedicated support channel ([FAQ](https://supastarter.dev/faq)).

#### 3. Roadmap and lock-in facts

- **Recent changes** ([supastarter.dev/changelog](https://supastarter.dev/changelog)):
  - 1 Dec 2026: Lemon Squeezy removed. Stripe is the default, and Polar, Creem and Dodo Payments remain.
  - 5 Nov 2026: Node.js 26 now required.
  - 9 Oct 2026: Nuxt 4.6.1.
  - 25 Sep 2026: Polar SDK 1.0.
- **Lemon Squeezy:** the docs say support was removed because "Lemon Squeezy is shutting down" ([payments docs](https://supastarter.dev/docs/nextjs/payments/overview)).
- **On the roadmap:** "AI workflows" (chat, agents, structured generation), in progress ([changelog](https://supastarter.dev/changelog)).
- **Nuxt:** the homepage names a Nuxt version and the changelog has Nuxt entries. The pricing page sells only Next.js and TanStack Start, so whether Nuxt is still sold to new buyers is **(unconfirmed)** ([supastarter.dev](https://supastarter.dev); [pricing](https://supastarter.dev/pricing)).
- **Last updated:** the pricing page reads "Last updated 3 days ago", so 6 Dec 2026 **(calculation)**. The fetch summary placed it at 2026-12-07 ([pricing](https://supastarter.dev/pricing)).
- **Who maintains it:** not named beyond "supastarter". The team uses it for its own client projects ([FAQ](https://supastarter.dev/faq)).

#### 4. Where supastarter genuinely wins

| Row | Fact |
|---|---|
| A choice of payment provider | Stripe, Polar, Creem or Dodo Payments, switched in one file ([payments docs](https://supastarter.dev/docs/nextjs/payments/overview)). We're Stripe only |
| Next.js or TanStack Start, Prisma or Drizzle | ([supastarter.dev](https://supastarter.dev); [pricing](https://supastarter.dev/pricing)) |
| An AI chatbot example | A chatbot example and several AI adapters ([supastarter.dev](https://supastarter.dev)). No model runs in WithSeismic Starter |
| Consulting from the makers | A 60-minute call on Startup and Agency, or $149 alone; founder access on Agency ([pricing](https://supastarter.dev/pricing)) |
| A Discord community | 1,200+ members, with a support channel for customers ([FAQ](https://supastarter.dev/faq)) |

#### 5. AI and agent features

- AGENTS.md and agent skills in every plan ([pricing](https://supastarter.dev/pricing)).
- An AI chatbot example and "multiple AI adapters" ([supastarter.dev](https://supastarter.dev)); no date given.
- "AI workflows" on the roadmap, in progress ([changelog](https://supastarter.dev/changelog)).

#### 6. If you leave

- The code you have stays yours. You may not publish it or share the licence ([licence](https://supastarter.dev/legal/license)).
- Members are in your own database, and payments are in your own Stripe, Polar, Creem or Dodo account ([payments docs](https://supastarter.dev/docs/nextjs/payments/overview)).
- **Moving to WithSeismic Starter:** dump the database. An agent maps it into Drizzle migrations and adds the users. Stripe stays the same account. Customers on Polar, Creem or Dodo stay with that provider until their subscriptions end.

---

### Open SaaS (by Wasp)

#### 1. Pricing

- **Price:** free. "100% Open Source" ([opensaas.sh](https://opensaas.sh)), MIT-licensed ([GitHub](https://github.com/wasp-lang/open-saas); [GitHub API](https://api.github.com/repos/wasp-lang/open-saas)).
- **Transaction fees:** none from Open SaaS. You connect Stripe, Polar or Lemon Squeezy, and there's a guide for Paddle ([docs.opensaas.sh](https://docs.opensaas.sh/)). Lemon Squeezy stops processing payments on 31 Mar 2027 ([Lemon Squeezy](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy)).
- **Deploying:** "Deploy yourself, or let Wasp deploy it for you with a single command" ([opensaas.sh](https://opensaas.sh)). The Wasp CLI deploys to Fly.io or Railway, and there are guides for other hosts ([docs.opensaas.sh](https://docs.opensaas.sh/)).

#### 2. What you own vs rent

- **Code:** MIT-licensed. The app is built on Wasp, a full-stack framework over React, Node.js and Prisma. Wasp features such as jobs are declared in its config file ([docs.opensaas.sh](https://docs.opensaas.sh/)).
  - Wasp builds a React single-page client and an Express server on Node.js. The server comes with a Dockerfile, so it runs on any Docker host, and the database is Postgres ([Wasp deployment docs](https://wasp.sh/docs/deployment/intro)).
- **Members:** in your own Postgres through Prisma ([Wasp deployment docs](https://wasp.sh/docs/deployment/intro); [GitHub topics](https://github.com/wasp-lang/open-saas)).
- **Payments:** your own Stripe, Polar or Lemon Squeezy account ([GitHub README](https://github.com/wasp-lang/open-saas)).
- **What's included** ([GitHub README](https://github.com/wasp-lang/open-saas); [docs.opensaas.sh](https://docs.opensaas.sh/); [opensaas.sh](https://opensaas.sh)):
  - auth: email (verified), Google, GitHub, Slack and Microsoft;
  - payments: Stripe, Polar or Lemon Squeezy;
  - a shadcn admin dashboard with analytics (Plausible or Google Analytics);
  - an OpenAI example with function calling;
  - email by SendGrid, Mailgun or SMTP;
  - file uploads to S3;
  - Astro Starlight docs and blog;
  - Playwright end-to-end tests and GitHub Actions CI;
  - Tailwind and shadcn;
  - agent rules, skills and plugins for AI coding tools.
  - **Not listed:** i18n, organisations or teams, courses, community, store, newsletter, affiliates or A/B tests.

#### 3. Roadmap and lock-in facts

- **Maintainer:** Wasp, Inc. Its page says it's backed by Y Combinator and other investors ([wasp.sh](https://wasp.sh)).
- **Framework status:** "Wasp is still in Beta", "moving fast toward 1.0" ([wasp.sh](https://wasp.sh)). Recent releases are v0.26.0 (16 Oct 2026), v0.26.1 (23 Oct 2026) and v0.27.0-rc.1 (23 Nov 2026) ([Wasp releases API](https://api.github.com/repos/wasp-lang/wasp/releases?per_page=5)).
- **Open SaaS follows Wasp's releases:** recent commits are "Adapt to the latest Wasp 0.27 changes" (3 Dec 2026) and "Update to the latest Wasp main" (4 Dec 2026) ([commits API](https://api.github.com/repos/wasp-lang/open-saas/commits?per_page=5)).
- **Repository activity:** created 1 Dec 2023, last push 8 Dec 2026, not archived, 106 open issues ([GitHub API](https://api.github.com/repos/wasp-lang/open-saas)).
- **Lemon Squeezy:** one of its three providers is closing (above).
- **Price or licence changes:** none found.

#### 4. Where Open SaaS genuinely wins

| Row | Fact |
|---|---|
| A big open-source community | 16,567 stars and 2,003 forks on GitHub ([GitHub API](https://api.github.com/repos/wasp-lang/open-saas)), plus a Discord ([opensaas.sh](https://opensaas.sh)). Wasp's page claims 1k+ apps launched ([wasp.sh](https://wasp.sh)) |
| An AI example app | OpenAI with function calling ([GitHub README](https://github.com/wasp-lang/open-saas)). No model runs in WithSeismic Starter |
| A choice of payment provider | Stripe, Polar or Lemon Squeezy, and a Paddle guide ([docs.opensaas.sh](https://docs.opensaas.sh/)). We're Stripe only |
| Deploy with one command | `wasp deploy` to Fly.io or Railway ([docs.opensaas.sh](https://docs.opensaas.sh/)). We have Railway's one-click template, so this one's a tie |

#### 5. AI and agent features

- An OpenAI example app with function calling ([GitHub README](https://github.com/wasp-lang/open-saas)).
- Agent rules, skills and tools for AI coding tools ([opensaas.sh](https://opensaas.sh); [README](https://github.com/wasp-lang/open-saas)).
- Billed as a starter "built for the AI era" ([opensaas.sh](https://opensaas.sh)).
- No dates given.

#### 6. If you leave

- MIT code and your own Postgres. The server can be built and run anywhere Docker runs ([Wasp deployment docs](https://wasp.sh/docs/deployment/intro)).
- Moving off Wasp itself means replacing whatever is declared in its config file **(unconfirmed: no vendor page on leaving Wasp; kept off the page)**.
- **Moving to WithSeismic Starter:** dump the Postgres data. An agent maps the tables into Drizzle migrations in `packages/db`. Screens move to `apps/web`, since both use React, and server operations become routes under `apps/server/src/modules`. Stripe stays the same account.

---

### Is another kit more prominent?

No clear case for swapping one out:

- **Vercel's free `nextjs/saas-starter`:** 16,294 stars, about the same as Open SaaS. But its last push was 11 Dec 2025, a year ago ([GitHub API](https://api.github.com/repos/nextjs/saas-starter)), so Open SaaS is the better free pick to name.
- **ixartz's `SaaS-Boilerplate`:** 7,504 stars ([GitHub API](https://api.github.com/repos/ixartz/SaaS-Boilerplate)).
- **TurboStarter:** supastarter names it among its comparisons ([pricing](https://supastarter.dev/pricing)), but nothing read today shows it ahead of the four.
- **ShipFast:** the weakest by maintenance (last update about 10 months ago, $548 in the last 30 days on TrustMRR). It's still the best-known name and still on sale, so it's kept.

#### Sources (read 2026-12-09)

**ShipFast**
- [ShipFast's site, pricing and FAQ](https://shipfa.st)
- [ShipFast's licences](https://shipfa.st/license)
- [ShipFast's terms of service](https://shipfa.st/tos)
- [ShipFast's docs](https://shipfa.st/docs)
- [TrustMRR: ShipFast](https://trustmrr.com/startup/shipfast) (Marc Lou's own revenue tracker; ledger only)
- [AI IDE List: ShipFast revenue report, 21 Oct 2026](https://aiidelist.com/blog/shipfast-revenue-collapse-marc-lou-2026) (third party; ledger only)

**MakerKit**
- [MakerKit's pricing](https://makerkit.dev/pricing)
- [MakerKit's licence](https://makerkit.dev/license)
- [MakerKit's changelog](https://makerkit.dev/changelog)
- [MakerKit's blog changelog](https://makerkit.dev/blog/changelog)
- [MakerKit's billing docs (Supabase kit)](https://makerkit.dev/docs/next-supabase-turbo/billing/overview)
- [MakerKit's CMS docs (Supabase kit)](https://makerkit.dev/docs/next-supabase-turbo/content/cms)
- [MakerKit's React Native kit](https://makerkit.dev/react-native-supabase)
- [MakerKit's plugin system post, 11 Feb 2026](https://makerkit.dev/blog/changelog/introducing-makerkit-plugin-system)
- [MakerKit's plugin docs](https://makerkit.dev/docs/next-supabase-turbo/plugins)

**supastarter**
- [supastarter's pricing](https://supastarter.dev/pricing)
- [supastarter's homepage](https://supastarter.dev)
- [supastarter's licence](https://supastarter.dev/legal/license)
- [supastarter's terms of service](https://supastarter.dev/legal/terms-of-service)
- [supastarter's FAQ](https://supastarter.dev/faq)
- [supastarter's changelog](https://supastarter.dev/changelog)
- [supastarter's payments docs](https://supastarter.dev/docs/nextjs/payments/overview)

**Open SaaS**
- [Open SaaS's site](https://opensaas.sh)
- [Open SaaS on GitHub](https://github.com/wasp-lang/open-saas)
- [Open SaaS repository data (GitHub API)](https://api.github.com/repos/wasp-lang/open-saas)
- [Open SaaS recent commits (GitHub API)](https://api.github.com/repos/wasp-lang/open-saas/commits?per_page=5)
- [Open SaaS docs](https://docs.opensaas.sh/)
- [Wasp's site](https://wasp.sh)
- [Wasp's deployment docs](https://wasp.sh/docs/deployment/intro)
- [Wasp releases (GitHub API)](https://api.github.com/repos/wasp-lang/wasp/releases?per_page=5)
- [Wasp repository data (GitHub API)](https://api.github.com/repos/wasp-lang/wasp)

**Shared**
- [Lemon Squeezy: Saying goodbye to Lemon Squeezy, 16 Nov 2026](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy)
- [Lemon Squeezy's blog index (shutdown banner)](https://www.lemonsqueezy.com/blog)
- [Vercel's nextjs/saas-starter (GitHub API)](https://api.github.com/repos/nextjs/saas-starter)
- [ixartz/SaaS-Boilerplate (GitHub API)](https://api.github.com/repos/ixartz/SaaS-Boilerplate)
