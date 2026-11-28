// The blog and its three posts. The cards are the home page's; each post
// describes a part of the starter as the code and PRDs 19-21 define it.
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { facts } from "./common.js";

type Post = {
  image: { src: string; alt: string };
  date: string;
  tags: string;
  title: string;
  text: string;
  href: string;
};

/** The post cards, as the home page shows them. */
const posts = (homeProps("PostCards").posts ?? []) as Post[];

type Article = {
  slug: string;
  href: string;
  lead: string;
  paragraphs: string[];
};

function postPage(article: Article): TemplatePage {
  const post = posts.find((item) => item.href === article.href);
  if (!post) throw new Error(`No post card links to ${article.href}`);
  return {
    slug: article.slug,
    title: post.title,
    description: post.text,
    nav: "light",
    sections: [
      {
        block: "PostArticle",
        props: {
          image: post.image,
          date: post.date,
          tags: post.tags,
          title: post.title,
          lead: article.lead,
          paragraphs: article.paragraphs.map((text) => ({ text })),
        },
      },
      {
        block: "RelatedCards",
        props: {
          variant: "posts",
          title: "You might also like",
          cards: [],
          posts: posts.filter((item) => item !== post),
        },
      },
      { block: "LetsTalk", props: homeProps("LetsTalk") },
    ],
  };
}

const articles: Article[] = [
  {
    slug: "blog/affiliate-program-built-in",
    href: sitemap.post.affiliates,
    lead: "Most products add a referral program once they have customers, and most of that work is the same every time: links, attribution, commissions, refunds and payouts. The starter ships it, wired to billing from the first paid invoice.",
    paragraphs: [
      `Signed-in users apply from the affiliate page, and an admin approves them in the admin panel. An approved affiliate gets a code and a link. A visit through that link sets a first-party cookie that counts for ${facts.cookieDays} days; the first affiliate link wins, and nobody can refer themselves.`,
      `Commissions come only from paid invoices, written by billing's invoice listeners: ${facts.commission} of each invoice, net of tax, for ${facts.commissionMonths} months. A commission starts pending, turns approved once the ${facts.refundDays}-day refund window has passed, and is marked paid when an admin records the payout. A refund or a lost chargeback reverses it.`,
      "Each month has a statement, one row per affiliate and currency, with a CSV export. Payouts are recorded by bank transfer, PayPal or Wise, and the terms (the rate, the months, the cookie, the refund window and the payout minimums) sit in one file, packages/contracts/src/affiliates.ts.",
    ],
  },
  {
    slug: "blog/one-admin-panel",
    href: sitemap.post.adminPanel,
    lead: "Running a SaaS means looking things up: who this user is, which organisations they belong to, what plan a team is on and whether an affiliate has been paid. The admin panel puts all of it behind one address, /admin.",
    paragraphs: [
      "The panel follows Framer's editor: a mode menu with keyboard shortcuts, a left panel of sections with counts, tables whose rows you select with the keyboard, and an inspector on the right. Users, organisations, subscriptions, affiliates and pages each have a section.",
      "Lists search on the server and page through results, and the search and the selected row are kept in the address, so a link opens exactly the same view for a colleague.",
      "Every admin route checks the user's role on the server. Signed-out requests get 401 and signed-in users without the role get 403. Admins can change other people's roles but never their own, so the last admin can't lock everyone out.",
    ],
  },
  {
    slug: "blog/pages-without-a-deploy",
    href: sitemap.post.pages,
    lead: "Marketing pages change more often than the product. This site is built in the starter's own page editor, so a heading, a price or a new page goes live from the admin panel instead of a pull request.",
    paragraphs: [
      "Pages are built from blocks: whole sections like the hero, the pricing plans or this article. Double-click any text on the canvas to change it, and edit lists, links and images in the Style panel. Desktop, tablet and phone frames show how a page lays out at each size.",
      `Each page keeps a draft and a published copy. The draft saves itself ${facts.autosaveMs} ms after you stop typing, and visitors only ever see the published one. The server checks every save: known blocks only, safe links and images at any depth, and at most ${facts.maxNodes} blocks on a page.`,
      "The header and footer are shared by every page and edited the same way. The site you are reading is the template: install it from Admin, Pages, and installing it again never overwrites a page you have edited.",
    ],
  },
];

export const postPages: TemplatePage[] = articles.map(postPage);

export const blogPage: TemplatePage = {
  slug: "blog",
  title: "Blog",
  description: "Notes from building React SaaS Starter.",
  nav: "light",
  sections: [
    {
      block: "PageHero",
      props: { variant: "plain", title: "Notes & Updates" },
    },
    { block: "PostGrid", props: { posts } },
    {
      block: "EmailSignup",
      props: {
        layout: "card",
        tone: "light",
        kicker: "The newsletter",
        title: "New posts, once a month",
        text: "What we shipped, what we learned building it, and the odd guide. One email a month.",
        placeholder: "you@example.com",
        button: "Subscribe",
        consent:
          "One email a month about the starter. Unsubscribe in one click, any time.",
        source: "blog",
        successTitle: "Check your inbox",
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
