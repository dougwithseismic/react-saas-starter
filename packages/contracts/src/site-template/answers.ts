// The answers library the site template installs (PRD 34), so a fresh site
// shows a living library. Every claim about the product is checked against
// docs/handbook/ (experiments, billing, affiliates); change the two together.
import type { AuthorLink, NextStep } from "../answers.js";
import { sitemap } from "./sitemap.js";

type SeedAnswer = {
  slug: string;
  question: string;
  shortAnswer: string;
  body: string;
  author: string;
  topics: string[];
  nextStep?: NextStep;
  // Spreads publish dates out so the library reads as kept up.
  daysAgo: number;
};

const authors: {
  slug: string;
  name: string;
  role: string;
  bio: string;
  photoUrl: string;
  links: AuthorLink[];
}[] = [
  {
    slug: "sam-rivera",
    name: "Sam Rivera",
    role: "Founder",
    bio: "Sam builds and runs the product, and answers the questions customers ask before they buy. Ten years of shipping subscription software, most of it the unglamorous parts: billing, sign-in and the pages that sell.",
    photoUrl: "",
    links: [
      { label: "About the team", href: sitemap.about },
      { label: "GitHub", href: "https://github.com" },
    ],
  },
];

const topics = [
  {
    slug: "experiments",
    name: "Experiments",
    description:
      "Testing what converts on your marketing site: what to test, how long to run it and how to read the result.",
  },
  {
    slug: "pricing",
    name: "Pricing",
    description:
      "Plans, trials and the pricing page: what to show buyers and how to make the choice easy.",
  },
  {
    slug: "affiliates",
    name: "Affiliates",
    description:
      "Running a partner programme: commissions, cookies, refunds and paying people on time.",
  },
  {
    slug: "being-found",
    name: "Being found",
    description:
      "Getting your site read by search engines and AI assistants, and quoted when buyers ask.",
  },
];

const answers: SeedAnswer[] = [
  {
    slug: "how-to-ab-test-a-landing-page",
    question: "How do I A/B test my landing page?",
    shortAnswer:
      "Pick one published page and one goal, such as sign-ups. Build a variant that changes one thing, start the test and let every visitor see one version, always the same one. Wait until each version has enough visitors and one is clearly ahead, then apply the winner to the page and publish it.",
    body: `A landing page test answers one question: does this change make more visitors do the thing you want? Everything below is about keeping that question clean.

## Choose the page and the goal

Start with a page that gets steady traffic and a goal you can count. In WithSeismic Starter that's **Admin → Experiments → New experiment**: pick a published page, then build the goal from events, such as a sign-up or a click on the main button. One goal per test. If you measure five things, one of them will look like a winner by chance.

## Change one thing

Variant B starts as a copy of the page. Change one thing: the headline, the button label, the plan you highlight. If B changes the headline *and* the hero image *and* the button, a win tells you nothing about which change mattered.

Good first changes:

- a headline that names the buyer's problem instead of your product;
- a button label that says what happens next ("Start my free trial" rather than "Submit");
- one plan on the pricing page marked as the popular choice.

## Let it run

Each visitor is assigned one variant and sees it on every visit, so nobody flips between versions. Bots get the original and aren't counted, and neither are admins. The results page shows visitors, conversions, the conversion rate and each variant's chance to be best, day by day.

## Call it and ship it

WithSeismic Starter suggests a winner once every variant has at least 100 visitors and one has a 95% or better chance to be best. You still make the call. Applying the winner writes it into the page's draft; publish the page and every visitor gets it.

If nothing wins, that's an answer too: the change didn't matter enough to measure. Keep the original and test something bolder.`,
    author: "sam-rivera",
    topics: ["experiments"],
    daysAgo: 3,
  },
  {
    slug: "how-long-should-an-ab-test-run",
    question: "How long should an A/B test run?",
    shortAnswer:
      "Until every version has enough visitors and one is clearly ahead, not until a date. In WithSeismic Starter that means at least 100 visitors per variant and a 95% chance that one is best. Before you start, the estimate tells you how many visitors and days your page needs, based on its own conversion rate.",
    body: `The honest answer is "until the numbers settle", and WithSeismic Starter turns that into rules you can see.

## The rule WithSeismic Starter uses

A winner is suggested when both of these are true:

| Check | Threshold |
| --- | --- |
| Visitors in every variant taking traffic | 100 or more |
| One variant's chance to be best | 95% or more |

The chance to be best comes from 20,000 simulated draws over each variant's results, so it moves smoothly as visitors arrive instead of flipping between "significant" and "not".

## Estimate before you start

On the New experiment page, WithSeismic Starter estimates how many visitors the test needs and how many days that takes. It starts from the page's conversion rate for your goal over the last 28 days, so the estimate fits your traffic rather than a textbook example. If it says 90 days, test a bigger change: small tweaks need far more visitors to detect.

## Don't stop the moment it looks good

Early results swing. A variant that leads after a day often doesn't after a week. Let the test reach the rule above, and prefer whole weeks, so weekday and weekend visitors are both in the sample.

## When nothing wins

If a test runs 28 days without a suggested winner, the experiments dashboard flags it as **No clear winner**. That's the signal to stop: the difference is too small to matter at your traffic. Keep the original, and spend the traffic on a bolder idea.`,
    author: "sam-rivera",
    topics: ["experiments"],
    daysAgo: 6,
  },
  {
    slug: "what-to-ab-test-first",
    question: "What should I A/B test first on a SaaS site?",
    shortAnswer:
      "Test the three things nearly every visitor sees before deciding: the hero headline, the label on your main button and which plan your pricing page highlights. They're cheap to change, every visitor meets them, and a win moves sign-ups directly. WithSeismic Starter ships each as a ready-made experiment template.",
    body: `The best first test is the one with the most visitors and the clearest goal. On most SaaS sites, that's the top of the home page and the pricing page.

## 1. The hero headline

Most visitors read the headline and little else. Test a headline that names the problem your buyer has against the one that names your product. Goal: sign-ups, or clicks on the main button.

## 2. The main button's label

"Get started" asks for commitment without saying what happens. Try a label that tells people what they get: "Start my free trial", "See it in action". It's a one-line change with a measurable effect on clicks.

## 3. The highlighted plan

Marking one plan as **Most popular** tells undecided buyers where to look. Test highlighting your middle plan against no highlight. Goal: checkouts started, or paid sign-ups.

## Start from a template

In **Admin → Experiments → New experiment**, choose a template and WithSeismic Starter writes Variant B for you, ready to start: a new hero headline, a new main button label, or the pricing page's middle plan highlighted. Edit the copy, check the estimate, and start.

## What not to test first

Colours, fonts and small layout shifts rarely move a number you can measure at early traffic. Save them for when you have visitors to spare.`,
    author: "sam-rivera",
    topics: ["experiments", "pricing"],
    daysAgo: 9,
  },
  {
    slug: "what-should-a-saas-pricing-page-show",
    question: "What should a SaaS pricing page show?",
    shortAnswer:
      "Each plan side by side with its price, who it's for and what it includes, one plan highlighted as the usual choice, the trial terms in plain words and answers to the objections that stop people paying. A buyer should be able to pick a plan in under a minute without contacting you.",
    body: `A pricing page has one job: help a buyer choose a plan and start. Everything on it should serve that choice.

## Plans side by side

Three plans is the usual shape: a free or entry plan, the one most customers pick, and one for larger teams. WithSeismic Starter's sample plans are Free, Pro and Team. For each, show:

- the price, and what it's per (month, seat, organisation);
- one line on who it's for;
- the limits and features that differ between plans, not the ones they share.

## One plan highlighted

Mark the plan most customers choose. Undecided buyers follow the crowd, and the highlight gives them permission to stop comparing. If you're not sure which plan to highlight, test it: highlighting the middle plan is one of WithSeismic Starter's experiment templates.

## Trial terms in plain words

Say what happens when the trial ends before anyone has to ask. In WithSeismic Starter, paid plans get a 14-day trial on an organisation's first subscription, and checkout goes through Stripe, which shows the exact amount before anyone pays.

## Answer the objections

Put a short FAQ under the plans with the questions that stall a purchase: can I change plans later, what happens to my data if I cancel, do you offer invoices. Each answer should be two sentences, not a link to the help centre.

## Keep the price honest

The price on the page is a label you write; the amount in checkout comes from your payment provider. Keep them in step whenever prices change, or the first thing a new customer learns is that your page was wrong.`,
    author: "sam-rivera",
    topics: ["pricing"],
    daysAgo: 14,
  },
  {
    slug: "how-does-an-affiliate-program-pay-out",
    question: "How does an affiliate programme pay affiliates?",
    shortAnswer:
      "An affiliate earns a share of each payment from customers they refer. Each commission waits out a refund window, then becomes payable. Once a month you open the statement, pay everyone over the minimum outside the app, by bank, PayPal or Wise, and record each payout so the books match.",
    body: `Paying affiliates well is mostly about being predictable: clear terms, a fixed rhythm and a record of every payment.

## How a commission is earned

A visitor arrives through an affiliate's link and is remembered for the cookie window. If they sign up and their organisation pays, the affiliate earns a share of each paid invoice for a set number of months.

WithSeismic Starter's example terms, which you should replace with your own before inviting anyone:

| Term | Example |
| --- | --- |
| Commission | 20% of each paid invoice, after tax |
| How long | 12 months from the first payment |
| Cookie | 60 days |
| Refund window | 30 days |
| Payout minimum | 50.00 in USD, EUR or GBP |

## Why commissions wait

A commission isn't payable the moment an invoice is paid. It waits out the refund window first, so you never pay out on money you hand back. After the window, it becomes payable.

## The monthly payout

Once a month, open the statement. It lists what each affiliate is owed. Pay everyone over the minimum outside the app, by bank transfer, PayPal or Wise, and record each payout in the admin panel. Affiliates get an email when they're paid, and their dashboard shows the balance going down.

## Different deals for different partners

Not every partner should get the same terms. Groups let you give agencies, creators or invited partners their own rate, cookie length and way of joining, while everyone else stays on the standard terms.`,
    author: "sam-rivera",
    topics: ["affiliates"],
    nextStep: {
      label: "See the partner programme",
      href: sitemap.partners,
      text: "Our own programme runs on these rules. See the terms and apply in a couple of minutes.",
    },
    daysAgo: 20,
  },
  {
    slug: "how-to-get-found-by-ai-assistants",
    question: "How do I get my site found by ChatGPT and other AI assistants?",
    shortAnswer:
      "Answer the questions your buyers actually ask, one question per page, with the answer in the first lines. Put a real person's name on it, keep it current and make sure the page's text is in the HTML, not drawn later by JavaScript. Assistants quote pages that answer clearly and can be read without running code.",
    body: `Assistants answer a buyer's question by reading pages and quoting the ones that answer it best. Being quoted comes down to a few habits.

## One question per page

A page that tries to rank for everything answers nothing. Write one page per real question, in the words a buyer would type: "How long should an A/B test run?", not "Experimentation capabilities". Collect the questions from sales calls, support tickets and the search terms people already use to find you.

## Answer in the first lines

Lead with a short, direct answer of about 40 to 60 words, then explain. That opening is what search results show and what assistants lift. If the answer is "it depends", say what it depends on, in the first lines.

## Put a name on it

An answer from a named person, with their role and a page about them, is easier to trust than one from "the team". Keep a byline and an author page for every answer.

## Make it readable without JavaScript

Many crawlers don't run JavaScript. If your page's text only appears after a script runs, they see an empty page. Serve the words in the HTML, give each page a clear title and description, and add structured data: an answer page can describe itself as an article with a question and its accepted answer.

## Keep it current

Show when an answer was last updated, and update it when the product changes. A stale answer is worse than none: it gets quoted, and it's wrong.

This library is built on those rules: one question per page, the answer first, a named author, topics to browse and a feed for anyone who wants the new ones.`,
    author: "sam-rivera",
    topics: ["being-found"],
    nextStep: {
      label: "Read the guides",
      href: sitemap.guides,
      text: "Step-by-step guides for setting WithSeismic Starter up and putting your site live.",
    },
    daysAgo: 27,
  },
];

export const templateAnswers = { authors, topics, answers };
