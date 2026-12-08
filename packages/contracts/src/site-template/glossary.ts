// The glossary the site template installs (PRD 96): the terms a SaaS site
// and its buyers use, defined in plain English. Where a term describes this
// product, the claim is checked against docs/handbook/ and docs/public/
// (billing, experiments, affiliates, single sign-on, webhooks, overlays,
// forms and agents); change them together. No invented numbers: a formula
// or a worked example says it's one.
import type { NextStep } from "../answers.js";
import { toolPagePath } from "../tools.js";
import { sitemap } from "./sitemap.js";

type SeedTerm = {
  slug: string;
  name: string;
  aliases: string[];
  shortDefinition: string;
  body: string;
  topics: string[];
  related: string[];
  answers: string[];
  nextStep?: NextStep;
  // Off for terms that are also everyday words.
  autoLink?: boolean;
  // Spreads the dates out so the glossary reads as kept up.
  daysAgo: number;
};

/** Topics the glossary adds beside Answers' own (which it shares). */
const topics = [
  {
    slug: "metrics",
    name: "Metrics",
    description:
      "The numbers a subscription business runs on: revenue, churn and how customers feel about you.",
  },
  {
    slug: "growth",
    name: "Growth",
    description:
      "Turning visitors into subscribers and customers: offers, overlays and what you hold back.",
  },
  {
    slug: "security",
    name: "Accounts and security",
    description:
      "How people sign in, what they're allowed to do and the record of who changed what.",
  },
  {
    slug: "developers",
    name: "Developers",
    description:
      "Connecting the product to other tools: webhooks, tokens and the API.",
  },
];

const revenueTool: NextStep = {
  label: "Try the revenue calculator",
  href: toolPagePath("saas-revenue-calculator"),
  text: "Put in your price, visitors, conversion rate and churn, and see twelve months of MRR.",
};
const sampleSizeTool: NextStep = {
  label: "Size your next test",
  href: toolPagePath("ab-test-sample-size"),
  text: "See how many visitors a test needs to find the lift you care about, and how long that takes.",
};
const partners: NextStep = {
  label: "See the partner programme",
  href: sitemap.partners,
  text: "Our own programme runs on these rules. See the terms and apply in a couple of minutes.",
};

const terms: SeedTerm[] = [
  {
    slug: "monthly-recurring-revenue",
    name: "Monthly recurring revenue",
    aliases: ["MRR"],
    shortDefinition:
      "The subscription revenue a business can expect every month, from every customer on a paid plan, with one-off fees left out. It's the headline number for most SaaS companies.",
    body: `MRR adds up what every paying customer pays for one month of their plan.

## How to work it out

MRR = the monthly price of every active subscription, added together

- A yearly plan counts as its yearly price divided by 12.
- Discounts count at the price the customer actually pays.
- One-off fees, such as setup or consulting, are left out: they don't recur.

For example, 40 customers on a plan at 19 a month and 10 on a plan at 49 a month make 40 × 19 + 10 × 49 = 1,250 of MRR.

## Why it matters

MRR moves with every sign-up, upgrade, downgrade and cancellation, so it shows the direction of the business month by month. New MRR from sign-ups minus the MRR lost to churn is the growth you keep.`,
    topics: ["metrics", "pricing"],
    related: ["annual-recurring-revenue", "churn-rate", "conversion-rate"],
    answers: ["what-should-a-saas-pricing-page-show"],
    nextStep: revenueTool,
    daysAgo: 2,
  },
  {
    slug: "annual-recurring-revenue",
    name: "Annual recurring revenue",
    aliases: ["ARR"],
    shortDefinition:
      "Recurring subscription revenue counted over a year: monthly recurring revenue multiplied by 12. Companies selling yearly contracts often report ARR instead of MRR.",
    body: `ARR is MRR seen over a year.

## How to work it out

ARR = MRR × 12

A business with 1,250 of MRR has 15,000 of ARR. Like MRR, ARR leaves out one-off fees and counts only revenue that renews.

## When to use it

Businesses that sell yearly contracts, usually to larger teams, tend to quote ARR, because their revenue arrives once a year rather than monthly. Businesses on monthly plans tend to quote MRR. They describe the same thing; pick the one that matches how your customers pay.`,
    topics: ["metrics"],
    related: ["monthly-recurring-revenue", "churn-rate"],
    answers: [],
    nextStep: revenueTool,
    daysAgo: 4,
  },
  {
    slug: "churn-rate",
    name: "Churn rate",
    aliases: ["customer churn", "churn"],
    shortDefinition:
      "The share of customers who cancel in a given period, usually a month. A churn rate of 3% means three in every hundred customers left that month.",
    body: `Churn rate measures how fast a subscription business loses customers.

## How to work it out

Churn rate = customers who cancelled during the month ÷ customers at the start of the month × 100

For example, a business starts the month with 200 customers and 6 cancel: 6 ÷ 200 × 100 = 3% monthly churn. Customers who joined during the month are left out of both numbers, so new sign-ups can't hide cancellations.

## Customer churn and revenue churn

Customer churn counts people. Revenue churn counts the monthly recurring revenue they took with them, so losing one large customer shows up even when the customer count barely moves.

## Why it caps growth

Every month you lose a share of your customers. Growth slows as the customers you lose catch up with the ones you win, which is why lowering churn often beats winning more sign-ups.`,
    topics: ["metrics"],
    related: [
      "monthly-recurring-revenue",
      "net-promoter-score",
      "customer-satisfaction-score",
    ],
    answers: [],
    nextStep: revenueTool,
    daysAgo: 6,
  },
  {
    slug: "net-promoter-score",
    name: "Net Promoter Score",
    aliases: ["NPS"],
    shortDefinition:
      'A measure of customer loyalty from one question: "How likely are you to recommend us to a friend?", answered from 0 to 10. The score runs from -100 to 100.',
    body: `NPS sorts customers by how they answer one question on a 0 to 10 scale.

## How to work it out

- **Promoters** answer 9 or 10.
- **Passives** answer 7 or 8.
- **Detractors** answer 0 to 6.

NPS = % of promoters − % of detractors

For example, 100 answers with 50 promoters, 30 passives and 20 detractors give 50 − 20 = 30. Passives count towards the total but not the score.

## Asking it on your site

A Form block's rating question collects it: set its range to 0 to 10 and label the ends "Not likely" and "Very likely". Follow it with an open question asking why, because the reasons are what you act on.`,
    topics: ["metrics"],
    related: ["customer-satisfaction-score", "churn-rate"],
    answers: [],
    daysAgo: 8,
  },
  {
    slug: "customer-satisfaction-score",
    name: "Customer satisfaction score",
    aliases: ["CSAT"],
    shortDefinition:
      "The share of customers who say they were satisfied, usually asked straight after a purchase or a support conversation, on a scale of 1 to 5.",
    body: `CSAT asks about one moment: "How satisfied were you with your experience today?"

## How to work it out

CSAT = answers of 4 or 5 ÷ all answers × 100

For example, 80 answers with 64 fours and fives give 64 ÷ 80 × 100 = 80%.

## CSAT or NPS?

CSAT measures a single moment, such as a checkout or a support reply, so ask it right after that moment. Net Promoter Score measures how people feel about the business overall. Many teams use both: CSAT to fix moments, NPS to watch loyalty.`,
    topics: ["metrics"],
    related: ["net-promoter-score", "churn-rate"],
    answers: [],
    daysAgo: 10,
  },
  {
    slug: "ab-test",
    name: "A/B test",
    aliases: ["A/B testing", "split test", "split testing"],
    shortDefinition:
      "An experiment that shows visitors two or more versions of a page at random and measures which version gets more of them to do one thing, such as sign up.",
    body: `An A/B test answers one question: does this change make more visitors do the thing you want?

## How it works

Version A is the page as it is. Version B changes one thing, such as the headline or the button label. Each visitor is assigned one version and keeps seeing it, and the test counts how many visitors in each version reach the goal. The version with the higher conversion rate, once enough visitors have seen it, wins.

## In WithSeismic Starter

**Admin → Experiments** runs A/B tests on published pages. Visitors keep their version on every visit, and bots and admins aren't counted. A winner is suggested once every variant has at least 100 visitors and one has a 95% or better chance to be best. Applying the winner writes it into the page's draft for you to publish.

## Test one thing

Change one thing at a time. If B changes the headline, the image and the button at once, a win can't tell you which change mattered.`,
    topics: ["experiments"],
    related: ["conversion-rate", "statistical-significance"],
    answers: [
      "how-to-ab-test-a-landing-page",
      "how-long-should-an-ab-test-run",
      "what-to-ab-test-first",
    ],
    nextStep: sampleSizeTool,
    daysAgo: 1,
  },
  {
    slug: "conversion-rate",
    name: "Conversion rate",
    aliases: [],
    shortDefinition:
      "The share of visitors who do the thing a page is for, such as signing up or starting a checkout, out of everyone who saw it.",
    body: `Conversion rate turns traffic into a number you can improve.

## How to work it out

Conversion rate = visitors who converted ÷ visitors × 100

For example, 2,000 visitors and 50 sign-ups make a 2.5% conversion rate.

## Pick the goal first

A page can have many goals, so say which one you're measuring: sign-ups, clicks on the main button, checkouts started. In WithSeismic Starter, an experiment's goal is built from events, and its results show each variant's visitors, conversions and conversion rate day by day.

## Small rates, big differences

A move from 2% to 3% sounds small but means half as many sign-ups again from the same traffic. That's why small pages are worth testing, and why tests need enough visitors to tell a real lift from chance.`,
    topics: ["experiments", "metrics"],
    related: [
      "ab-test",
      "statistical-significance",
      "monthly-recurring-revenue",
    ],
    answers: ["how-to-ab-test-a-landing-page"],
    nextStep: sampleSizeTool,
    daysAgo: 3,
  },
  {
    slug: "statistical-significance",
    name: "Statistical significance",
    aliases: ["statistically significant"],
    shortDefinition:
      "In a test, how sure you can be that a difference between versions is real and not chance. Results are usually called significant at 95% confidence.",
    body: `Any two groups of visitors convert a little differently by chance. Significance asks whether the difference you see is bigger than chance would explain.

## The usual rule

A classic test calls a result significant when a difference this large would turn up by chance less than 5% of the time, often written as p < 0.05 or 95% confidence. The more visitors a test has, the smaller the difference it can tell apart from chance.

## How WithSeismic Starter decides

WithSeismic Starter's experiments use each variant's chance to be best instead. It comes from 20,000 simulated draws over each variant's results, so it moves smoothly as visitors arrive rather than flipping between significant and not. A winner is suggested at a 95% or better chance to be best, with at least 100 visitors in every variant.

## Don't stop early

Early results swing. Checking every day and stopping the moment a result looks good finds winners that aren't there. Decide the rule before you start and let the test reach it.`,
    topics: ["experiments"],
    related: ["ab-test", "conversion-rate"],
    answers: ["how-long-should-an-ab-test-run"],
    nextStep: sampleSizeTool,
    daysAgo: 5,
  },
  {
    slug: "entitlement",
    name: "Entitlement",
    aliases: ["plan limits"],
    shortDefinition:
      "What a customer's plan allows them to use: how many seats and projects, and which features. The app checks entitlements before letting anyone go past them.",
    body: `Entitlements turn a plan's promises into rules the product enforces.

## What they cover

- **Limits**, such as how many seats (people) or projects an account can have.
- **Features**, such as API access or the audit log, that only some plans include.

## In WithSeismic Starter

Each plan's entitlements live in one file, \`packages/contracts/src/billing.ts\`, which both the server and the app read. Seats and projects are numbers, where no number means no limit, and features are a list. In the example plans, Free has 1 seat and 3 projects, Pro has 5 seats, 25 projects and API access, and Team adds priority support and the audit log, billed per seat.

The server checks entitlements on every request that needs them, so a limit can't be skipped by changing the page. When a plan changes, Stripe tells the app and the new entitlements apply.`,
    topics: ["pricing"],
    related: ["free-trial", "paywall", "audit-log"],
    answers: ["what-should-a-saas-pricing-page-show"],
    daysAgo: 12,
  },
  {
    slug: "single-sign-on",
    name: "Single sign-on",
    aliases: ["SSO"],
    shortDefinition:
      "Signing in to an app through your company's identity provider, such as Okta, Google Workspace or Microsoft Entra, instead of a separate password for each app.",
    body: `With single sign-on, a company manages its people's access in one place. When someone joins, they get access to every connected app; when they leave, it's removed everywhere at once.

## In WithSeismic Starter

Each organisation can connect one OpenID Connect provider, such as Okta, Google Workspace or Microsoft Entra, from its settings. Only owners can set it up. Once the organisation proves it owns its email domain with a DNS record, anyone with an email at that domain signs in through the provider.

An owner can then make single sign-on the only way in for that domain: no password, email link or passkey. Owners keep every way in, so a problem with the provider can't lock the organisation out. SAML isn't supported.

Every single sign-on change is written to the organisation's audit log.`,
    topics: ["security"],
    related: ["audit-log", "api-token"],
    answers: [],
    daysAgo: 15,
  },
  {
    slug: "webhook",
    name: "Webhook",
    aliases: [],
    shortDefinition:
      "A message one app sends to another's web address the moment something happens, such as a sign-up or a payment, so the other app can act on it straight away.",
    body: `A webhook is the opposite of asking "anything new?" every few minutes. The app that knows something has happened sends an HTTP request to an address you choose, with the details in the body.

## Trust what arrives

Anyone could send a request to your address, so good webhooks are signed. The sender signs each payload with a secret you share, and your server checks the signature before acting on it.

## In WithSeismic Starter

**Admin → Integrations** sends events, such as a sign-up or a first payment, to Zapier, Make or your own server as signed JSON. The \`X-Webhook-Signature\` header holds an HMAC-SHA256 of the timestamp and the raw body, made with the webhook's secret. Failed deliveries are retried for about a day, and every attempt is logged.

WithSeismic Starter also receives webhooks: Stripe's webhook is the only thing that changes a subscription's state, so the app never trusts a browser to say a payment went through.`,
    topics: ["developers"],
    related: ["api-token"],
    answers: [],
    daysAgo: 18,
  },
  {
    slug: "api-token",
    name: "API token",
    aliases: ["personal access token", "access token"],
    shortDefinition:
      "A long secret string that lets a script or an app act as you without your password. Anyone holding the token has its access, so keep it secret and revoke it when done.",
    body: `An API token stands in for signing in. Instead of a password and a sign-in form, a program sends the token with each request.

## Keep it safe

- Treat a token like a password: never put it in a page, a public repository or a screenshot.
- Give it an expiry, so a forgotten token stops working by itself.
- Revoke it as soon as you no longer need it.

## In WithSeismic Starter

AI agents connect through MCP with a personal access token. Make one in **Account → Tokens** with a name and an expiry of 30 days, 90 days, a year or none. It's shown once. The agent then has your tools and role, and nothing more, and the token only works on the MCP endpoint. Revoke it in the same place and it stops working on the next call.`,
    topics: ["developers", "security"],
    related: ["webhook", "single-sign-on"],
    answers: [],
    daysAgo: 21,
  },
  {
    slug: "audit-log",
    name: "Audit log",
    aliases: ["audit trail"],
    shortDefinition:
      "A record of who changed what and when, kept so a team can answer questions after the fact and show a security review that changes are tracked.",
    body: `An audit log lists changes as they happen: who made each change, what it was, when, and usually from where. Entries can't be edited or deleted, so the log can be trusted.

## In WithSeismic Starter

Owners and admins open the **Audit log** tab in their organisation's settings. It lists invitations, people joining and leaving, role changes, single sign-on changes, organisation edits and plan and seat changes, newest first, with the IP address each came from, for the last 365 days. Filters for the person and the action live in the address, and **Export CSV** downloads every matching entry.

In the example plans the organisation audit log comes with Team. App admins see every entry, older ones included, in **Admin → Audit**.`,
    topics: ["security"],
    related: ["single-sign-on", "entitlement"],
    answers: [],
    daysAgo: 24,
  },
  {
    slug: "paywall",
    name: "Paywall",
    aliases: [],
    shortDefinition:
      "A barrier that holds back content or features until a visitor pays, subscribes or signs in. Part of the page shows for free, and the rest waits behind the wall.",
    body: `A paywall turns attention into revenue: readers see enough to want the rest, then pay or sign up for it.

## Hard and soft paywalls

- A **hard paywall** shows little or nothing until the visitor pays.
- A **soft paywall** shows a preview, such as the first paragraphs, or lets a visitor read a few pieces before asking.

## Things to weigh

Search engines and assistants can only quote what they can read, so a hard paywall hides the page from them too. Many sites show a preview to everyone and hold back the rest. Make the offer clear at the wall: what the visitor gets, what it costs and how to cancel.

A free trial or a lead magnet does a similar job with a lower bar: something valuable now, in exchange for an email or a card.`,
    topics: ["growth", "pricing"],
    related: ["free-trial", "lead-magnet", "entitlement"],
    answers: [],
    daysAgo: 27,
  },
  {
    slug: "lead-magnet",
    name: "Lead magnet",
    aliases: ["content upgrade"],
    shortDefinition:
      "Something useful a site gives away in exchange for a visitor's email address, such as a checklist, a template or a guide, to start a relationship before they're ready to buy.",
    body: `Most visitors aren't ready to buy on their first visit. A lead magnet gives them a reason to leave an email address, so you can stay in touch until they are.

## What makes a good one

- It solves one specific problem the buyer has today.
- It's quick to use: a checklist or a template beats a long ebook.
- It leads naturally to what you sell.

## In WithSeismic Starter

The **Gated download** block emails a link to a file in exchange for an address. An optional opt-in box also signs the address up for email, and opening the link confirms it. The template's guides page offers a launch checklist this way. An overlay can offer it too, for example on exit intent.`,
    topics: ["growth"],
    related: ["exit-intent", "conversion-rate", "paywall"],
    answers: [],
    daysAgo: 30,
  },
  {
    slug: "exit-intent",
    name: "Exit intent",
    aliases: [],
    shortDefinition:
      "Signs that a visitor is about to leave a page, such as the pointer heading for the browser's tabs, used to show a last offer before they go.",
    body: `Exit intent catches a visitor at the moment they decide to leave, which is the last chance to offer something: a guide, a discount, a question.

## How it's detected

- **On a computer**, the pointer leaves the top of the window, towards the tabs and the address bar.
- **On a phone or tablet**, where there's no pointer, a quick scroll back up after reading part of the page, or coming back to the tab after time away, stands in for it.

## In WithSeismic Starter

An overlay can open on exit intent, on the pages it's set to show on. On computers that's the pointer leaving the top of the window. On phones and tablets it's scrolling a quarter of the screen back up within 400ms after reading a third of the page, or returning to the tab after more than 10 seconds away.

## Use it gently

Show one exit offer per visit at most, make it easy to close, and make it worth having. A lead magnet is a common choice.`,
    topics: ["growth"],
    related: ["lead-magnet", "conversion-rate"],
    answers: [],
    daysAgo: 33,
  },
  {
    slug: "free-trial",
    name: "Free trial",
    aliases: ["trial period", "trial"],
    shortDefinition:
      "A set time to use a paid plan before paying for it. When it ends, the customer starts paying, or loses the plan's features if they don't continue.",
    body: `A free trial lets buyers prove the product works for them before they pay, which lowers the bar to starting.

## Things to decide

- **How long.** Long enough to reach the moment the product proves itself; 14 days is common.
- **Card up front or not.** Asking for a card first means fewer trials but more of them turn into paying customers.
- **What happens at the end.** Say it on the pricing page before anyone has to ask.

## In WithSeismic Starter

Each plan sets its own trial length in \`packages/contracts/src/billing.ts\`. In the example plans, Pro and Team come with 14 days and Free has none. The trial applies to an organisation's first subscription, and checkout goes through Stripe, which shows the exact amount before anyone pays.`,
    topics: ["pricing"],
    related: ["entitlement", "paywall", "conversion-rate"],
    answers: ["what-should-a-saas-pricing-page-show"],
    daysAgo: 36,
  },
  {
    slug: "affiliate-programme",
    name: "Affiliate programme",
    aliases: ["affiliate program", "partner programme", "partner program"],
    shortDefinition:
      "An arrangement where people recommend your product with their own link and earn a commission on the payments from customers they send.",
    body: `An affiliate programme pays partners for customers instead of paying for ads up front. You pay only when a referral turns into revenue.

## How it works

1. An affiliate shares their link.
2. A visitor who arrives through it is remembered for the cookie window.
3. If they sign up and pay, the affiliate earns a share of each payment for an agreed time.
4. Each commission waits out the refund window, then becomes payable.

## In WithSeismic Starter

The affiliate programme is built in. Its example terms, which you replace with your own, are 20% of each paid invoice after tax for 12 months, a 60-day cookie, a 30-day refund window and a payout minimum of 50.00. Once a month you pay affiliates outside the app, by bank, PayPal or Wise, and record each payout. Groups give different partners their own rate, cookie length and way of joining.`,
    topics: ["affiliates"],
    related: ["refund-window", "monthly-recurring-revenue"],
    answers: ["how-does-an-affiliate-program-pay-out"],
    nextStep: partners,
    daysAgo: 40,
  },
  {
    slug: "refund-window",
    name: "Refund window",
    aliases: [],
    shortDefinition:
      "The time after a payment during which a customer can still get their money back. Affiliate commissions wait until it closes, so you never pay out on refunded money.",
    body: `A refund window protects both sides. Customers know how long they can change their mind, and the business knows when a payment is settled.

## Why commissions wait

If a commission were paid the moment an invoice was paid, a refund later would mean paying a partner for money you handed back. So each commission waits out the refund window first, then becomes payable.

## In WithSeismic Starter

The affiliate programme's example refund window is 30 days: a commission becomes payable 30 days after the invoice it came from was paid, as long as that invoice wasn't refunded. Change it with the rest of the programme's terms before you invite anyone.`,
    topics: ["affiliates"],
    related: ["affiliate-programme"],
    answers: ["how-does-an-affiliate-program-pay-out"],
    nextStep: partners,
    daysAgo: 45,
  },
  {
    slug: "structured-data",
    name: "Structured data",
    aliases: ["schema markup", "JSON-LD"],
    shortDefinition:
      "Labels added to a page's code that tell search engines and assistants what the page is, such as an article, a product or a definition, in a standard vocabulary.",
    body: `People read a page; machines read its structure. Structured data spells out what's on the page using the shared vocabulary at schema.org, usually as a block of JSON-LD in the page's head.

## What it does

It doesn't change what visitors see. It helps search engines show richer results, such as breadcrumbs or a question with its answer, and helps assistants quote the page accurately.

## In WithSeismic Starter

Pages describe themselves for you. An answer page is an article with a question and its accepted answer, plus breadcrumbs. A glossary term is a defined term in the site's glossary, with a "What is" question and its short definition. The glossary's index lists every term as part of one set.`,
    topics: ["being-found"],
    related: ["conversion-rate"],
    answers: ["how-to-get-found-by-ai-assistants"],
    daysAgo: 50,
  },
];

export const templateGlossary = { topics, terms };
