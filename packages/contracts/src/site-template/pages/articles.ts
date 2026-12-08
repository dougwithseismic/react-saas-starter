// Guides written with the Article block (PRD 39): long-form Markdown with
// "On this page". One explains the block itself; the other is the monthly
// search and assistant check from the handbook's content roadmap page.
import { pageLimits } from "../../pages.js";
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { img } from "./common.js";

type Card = {
  tag: string;
  image: { src: string; alt: string };
  title: string;
  text: string;
  link: { label: string; href: string };
};

type ArticleGuide = {
  slug: string;
  card: Card;
  description: string;
  lead: string;
  markdown: string;
};

const writing: ArticleGuide = {
  slug: "guides/write-an-article",
  card: {
    tag: "Writing",
    image: img("talk", "A woman pinning shapes to a glass wall"),
    title: "Write a long post in the page editor",
    text: "Write in the Style panel as it will look, and watch it set on the page, with a contents list built from your headings.",
    link: { label: "Read guide", href: sitemap.guide.writeArticle },
  },
  description:
    "Write a guide or blog post in the page editor with the Article block, as it will look: headings, lists, tables, images, links and a contents list.",
  lead: "Most of a site is built from sections. A guide or a long post is prose, and it's easier to write as text than to assemble from blocks. In the Article block you write it as it will look, and it's set on the page as you type.",
  markdown: `## Add the block

1. Open the page in Admin → Pages and choose the Insert tab.
2. Under Sections, drag **Article** onto the page, or click it to add it at the end.
3. Select it. The Style panel shows the kicker, the title and the lead, two switches, and a large field for the article itself.

The title is the page's main heading, so use one Article per page.

## Write it as it will look

The field shows the article formatted. The bar above it has the text style, bold, italic, a link, lists, a table and an image, with the less-used ones under **More** (⋯) when the panel is narrow. Select some text for a small toolbar of its own, or type \`/\` on an empty line for everything you can add.

A few keys format as you type:

| Type | To get |
| --- | --- |
| \`##\` and a space | a section, listed under "On this page" |
| \`###\` and a space | a part of a section, indented in that list |
| \`**bold**\` or \`*italic*\` | emphasis, as you close it |
| \`-\` or \`1.\` and a space | a list |
| \`>\` and a space | a pull quote |
| ⌘K, or Ctrl+K | a link: search the site's pages or type an address |

Images come from the media library with their alt text, or upload when you paste or drop one in. Paste from Google Docs, Word or Notion and the headings, lists, links and tables come with it.

Underneath, the article is Markdown, and **Markdown** at the right of the bar shows it for anyone who'd rather type it. HTML is never shown, so a pasted \`<script>\` stays text and does nothing. An article holds up to ${pageLimits.markdown.toLocaleString("en-GB")} characters, around ${(Math.round(pageLimits.markdown / 6 / 100) * 100).toLocaleString("en-GB")} words.

## On this page

Once the article has two sections, a list of them sits beside the text on wide screens and folds above it on phones. The section being read is marked as the reader scrolls. Turn it off with the **On this page** switch when a short piece doesn't need it.

Under the field, the panel counts the words, the minutes to read and the sections, so you can see the shape of a piece while you write it.

## Publish

**Publish** puts it live like any other change. The page is served as HTML in the first response, so search engines and assistants read the whole article without running a script, and its text is listed in \`llms-full.txt\`.

> Write the answer first. A reader who stops after the first paragraph should still leave with what they came for.`,
};

const found: ArticleGuide = {
  slug: "guides/get-found",
  card: {
    tag: "Growth",
    image: img("step-2", "Two colleagues pointing at a laptop screen"),
    title: "Get found by search engines and assistants",
    text: "Verify the site in Search Console, read it beside your own numbers and check what assistants say about you.",
    link: { label: "Read guide", href: sitemap.guide.getFound },
  },
  description:
    "The monthly check for search and AI assistants: verify the site in Google Search Console, compare it with the content report and ask the assistants.",
  lead: "Buyers find products two ways now: a search engine, and an assistant that answers their question and cites a few pages. WithSeismic Starter does the technical part. This is the check to run once a month.",
  markdown: `## What's already done

Every published page is served as HTML, with its title, description and share image in the head. The sitemap, \`robots.txt\` and \`llms.txt\` are built from what's published, and robots lets the assistants' crawlers in by default. Renaming a page or an answer keeps its old address working with a permanent redirect.

## Verify the site in Search Console

1. In Google Search Console, add a **Domain** property for your domain.
2. Copy the \`google-site-verification=…\` value it gives you.
3. At your DNS host, add a TXT record with that value on the root of the domain. On Cloudflare: DNS → Records → Add record, type TXT, name \`@\`.
4. Click **Verify**, then submit \`/sitemap.xml\` under Sitemaps.

Leave the record in place: removing it unverifies the property. If you'd rather not touch DNS, add a URL-prefix property, choose the HTML tag method and paste the tag into Admin → Site settings → Google Search Console.

## Read it beside your own numbers

Once a month, open Performance → Search results by page in Search Console and put it next to Admin → Analytics → Content:

- **Impressions but few clicks:** the title and description don't win the click. Rewrite them.
- **Clicks but no sign-ups:** the page doesn't lead anywhere. Give it a clearer next step.
- **Falling:** the content report flags a page that now brings in half the new visitors it did. Refresh it.

## Ask the assistants

Ask ChatGPT, Claude, Gemini and Perplexity the same questions in a fresh chat with memory off:

1. What's the best way to do the job your product does, for the people you sell to?
2. What are the alternatives to your best-known competitor?
3. Your product or that competitor: which should I pick?

Note whether the product is named, whether what's said is right, and which pages are cited.

### What to do with the answers

- **Not named:** the topic needs an answer page or a comparison that gives the plain answer in its first paragraph.
- **Named but wrong:** fix the page it cites, or publish one that says it plainly. Assistants pick changes up as they recrawl, usually within weeks.
- **Named and right:** note the page it cited and give that page a stronger next step.`,
};

const guides = [writing, found];

/** What a new Article starts with from the Insert tab: a short skeleton. */
export const articleStarter = {
  kicker: "Guide",
  title: "The article's title",
  lead: "A sentence or two that tells the reader what they'll get from it.",
  markdown: `## The first section

Give the answer first, then the detail. **Bold** marks what matters, and [links](/pricing) open other pages.

- A point worth listing
- And another

## The second section

> A line worth quoting.`,
};

/** The cards for the guides index. */
export const articleGuideCards: Card[] = guides.map((guide) => guide.card);

/** The home page's guide cards, for "You might also like". */
const homeCards = ((homeProps("CaseCards").cards ?? []) as Card[]).filter(
  (card) => card.link.href.startsWith(`${sitemap.guides}/`),
);

export const articleGuidePages: TemplatePage[] = guides.map((guide) => ({
  slug: guide.slug,
  title: guide.card.title,
  description: guide.description,
  nav: "transparent",
  sections: [
    {
      block: "Article",
      props: {
        kicker: "Guide",
        title: guide.card.title,
        lead: guide.lead,
        markdown: guide.markdown,
      },
    },
    {
      block: "RelatedCards",
      props: {
        variant: "guides",
        title: "You might also like",
        cards: [
          ...guides.filter((other) => other !== guide).map((g) => g.card),
          ...homeCards,
        ].slice(0, 3),
        posts: [],
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
}));

/**
 * The layouts an agent's article starts from (PRD 59): the sections the
 * template's guides and posts use, with the Article first.
 */
export const articlePresets = {
  guide: {
    label: "Guide",
    kicker: "Guide",
    about:
      "the article, three related guides and the contact band, like the template's guides",
  },
  post: {
    label: "Blog post",
    kicker: "Blog",
    about: "the article and the contact band",
  },
  plain: {
    label: "Article only",
    kicker: "",
    about: "the article on its own",
  },
} as const;
export type ArticlePreset = keyof typeof articlePresets;
export const articlePresetIds = Object.keys(articlePresets) as [
  ArticlePreset,
  ...ArticlePreset[],
];

/**
 * A new article page's sections from a preset. Related cards keep only
 * guides published on this site (`paths`), and drop out when none are.
 */
export function articleSections(
  preset: ArticlePreset,
  article: { kicker?: string; title: string; lead: string; markdown: string },
  paths?: ReadonlySet<string>,
): TemplatePage["sections"] {
  const sections: TemplatePage["sections"] = [
    {
      block: "Article",
      props: {
        kicker: article.kicker ?? articlePresets[preset].kicker,
        title: article.title,
        lead: article.lead,
        markdown: article.markdown,
      },
    },
  ];
  const cards = [...articleGuideCards, ...homeCards]
    .filter((card) => !paths || paths.has(card.link.href))
    .slice(0, 3);
  if (preset === "guide" && cards.length)
    sections.push({
      block: "RelatedCards",
      props: {
        variant: "guides",
        title: "You might also like",
        cards,
        posts: [],
      },
    });
  if (preset !== "plain")
    sections.push({ block: "LetsTalk", props: homeProps("LetsTalk") });
  return sections;
}
