/*
 * The site template's newsletter issues (PRD 106, part B): a short tour of
 * the features running on the site, then two sample issues, so a new
 * site's /newsletter isn't empty. The site patch and site:reset add them to
 * a newsletter with nothing published, each once, published on the web
 * only: they're never emailed, so nobody's inbox gets them unasked. Their
 * ids are fixed, so an unedited copy can be told from the owner's own
 * posts. The two samples say they're samples. Their byline is the answers
 * library's author when the site has them; nobody else is made up to write
 * them.
 */
import { defaultMembersHome } from "../members-site.js";
import { newsletterFeedPath } from "../newsletter-site.js";
import { img } from "./pages/common.js";
import { freeLessonPath, membersGuideSlug } from "./showcases.js";
import { sitemap } from "./sitemap.js";

/** How a sample issue says it's one, at its foot. */
const sampleNote =
  "*A sample issue that comes with the site, so the newsletter isn't empty. Edit it or delete it in Admin → Newsletter.*";

export type SampleNewsletterPost = {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  cover: { src: string; alt: string } | null;
  /** Markdown, as the newsletter's editor writes it. */
  body: string;
  /** An answers author's slug, for the byline, when the site has them. */
  author: string;
};

/** The template's one newsletter issue. */
export const templateNewsletterIssue: SampleNewsletterPost = {
  id: "template_newsletter_everything_on_this_site",
  slug: "everything-on-this-site",
  title: "Everything on this site is the WithSeismic Starter",
  subtitle:
    "A short tour of the features running here, and where to try each one.",
  cover: img("desk", "A laptop, a notebook and a plant on a desk"),
  author: "sam-rivera",
  body: `This site is built with the WithSeismic Starter, the same code you'd clone. So rather than describe its features, it runs them. Here's where to find each one.

## Pages you edit in the browser

Every page here is made of blocks in the page editor and served as finished HTML. Turn on **What's built in?** in the footer, or add \`?spot=1\` to any address, and each feature on the page is outlined with a link to its own page.

## A shop, a basket and checkout

The [shop](${sitemap.shop}) sells the guides, templates and merch the template comes with. Add something to the basket and go to checkout: until Stripe is connected, checkout opens as a labelled preview and nothing is charged. A product that's part of a bundle says so on its page.

## Members-only reading

[Know your numbers](/${membersGuideSlug}) opens for anyone, then the rest is free with your email or as one of the month's free reads. The lock, the free reads and the email link are the members-only content feature.

## A course, a community and your own home

The sample course's [first lesson](${freeLessonPath}) is free to anyone. Create a free account and you get your own [members' home](${defaultMembersHome.path}), with where you left off, your courses, downloads and orders, and the [community](${sitemap.community}), where members post, reply and say whether they're going to events.

## This newsletter

It's the newsletter feature: written once, published here with an [RSS feed](${newsletterFeedPath}), and emailed to confirmed subscribers from your own domain. This issue is on the web only, so it went to nobody's inbox. The signup below sends the next one.

## Where to start

[Get started](${sitemap.getStarted}) asks two questions and takes you to the part that fits. Or see [what's changed](${sitemap.changelog}) lately.`,
};

/** A sample issue on pricing, with a worked example that says it's one. */
export const templatePricingIssue: SampleNewsletterPost = {
  id: "template_newsletter_price_from_worth",
  slug: "price-from-what-its-worth",
  title: "Price from what it's worth, then test it",
  subtitle:
    "A sample issue: three questions to ask before you set a price, and how to check you were right.",
  cover: img(
    "pricing",
    "Someone leaning by a tall window over a city, glasses in hand",
  ),
  author: "sam-rivera",
  body: `Most first prices are guesses dressed up as maths: take what a competitor charges, knock a bit off, and hope. Here's a way to start from something firmer.

## What does it save or earn them?

Write down what a customer gets in a month, in their terms. Hours saved, a sale they wouldn't have made, a mistake they won't make. A price is easy to defend when it's a small share of that, and hard when nobody can say what that is.

## Who pays, and how often?

A plan for one person and a plan for a team are different products, even with the same features. So are monthly and yearly. [Add a plan](${sitemap.guide.addAPlan}) walks through setting one up here; the [pricing page](${sitemap.pricing}) shows how they sit side by side.

## What would make them leave?

Price is one reason, rarely the only one. If people leave in the first month, a lower price won't keep them; a better first week will. [Know your numbers](/${membersGuideSlug}) shows how churn and price each move what a customer is worth.

## Then test it

Say you charge £20 a month and wonder about £25. That's a worked example, not a rule: [test both prices](${sitemap.useCase.pricingTests}) for long enough to see who signs up and who stays, then keep the one that earns more over a few months, not the one that wins the first week.

${sampleNote}`,
};

/** A sample issue on the first month, the one that decides who stays. */
export const templateFirstMonthIssue: SampleNewsletterPost = {
  id: "template_newsletter_first_month",
  slug: "the-first-month-decides-who-stays",
  title: "The first month decides who stays",
  subtitle:
    "A sample issue: what a new member should get in their first week, and where this site does it.",
  cover: img(
    "lounge",
    "Someone sitting in a sunny window seat beside a desk and a plant",
  ),
  author: "sam-rivera",
  body: `People rarely leave a membership because of something that happened in month six. They leave because month one never showed them why they joined. So spend your effort there.

## A first win on day one

Give them something finished on the first day, not a tour. Here that's the course's [first lesson](${freeLessonPath}), free to anyone, short enough to finish in one sitting.

## A place to come back to

A new member should land somewhere that knows them. [Their home](${defaultMembersHome.path}) picks up where they left off, with their courses, downloads and orders in one place.

## Other people

A question answered by someone else in the [community](${sitemap.community}) does more for a new member than any welcome email. Seed it with a few real questions of your own, and answer quickly while it's small.

## Then ask

At the end of the first month, ask one question: what nearly made you leave? The answers tell you what to fix in week one.

${sampleNote}`,
};

/** Every issue the template adds, oldest first: the tour heads the archive. */
export const templateNewsletterIssues: readonly SampleNewsletterPost[] = [
  templateFirstMonthIssue,
  templatePricingIssue,
  templateNewsletterIssue,
];
