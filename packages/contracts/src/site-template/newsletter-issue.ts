/*
 * The site template's first newsletter issue (PRD 106, part B): a short
 * tour of the features running on the site, so a new site's /newsletter
 * isn't empty. The site patch and site:reset add it to a newsletter with
 * no posts, once, published on the web only: it's never emailed, so
 * nobody's inbox gets it unasked. Its id is fixed, so an unedited copy can
 * be told from the owner's own posts. Its byline is the answers library's
 * author when the site has them; nobody else is made up to write it.
 */
import { defaultMembersHome } from "../members-site.js";
import { newsletterFeedPath } from "../newsletter-site.js";
import { img } from "./pages/common.js";
import { freeLessonPath, membersGuideSlug } from "./showcases.js";
import { sitemap } from "./sitemap.js";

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
