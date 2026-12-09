/*
 * Email blocks and templates (PRD 145, part B): buttons, cards and two
 * columns in a post's or an automation email's Markdown, read the same way
 * everywhere; drawn in the brand with their links tracked in reading order;
 * shown on the site as plain links; checked before a send. The six
 * starting templates are drawn from what the site has.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  defaultEmailDesign,
  dialectIssue,
  type EmailCardData,
  type EmailFrame,
  type EmailPost,
  emailButtonHref,
  emailCardKey,
  emailCardsIn,
  emailMarkdownDifference,
  emailPartsOf,
  emailStarterKeys,
  emailStarters,
  flowLimits,
  markdownOutlines,
  type PublicPost,
  plainEmailMarkdown,
  plainText,
  presendIssues,
  templateForFlowEmail,
  translatePost,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";
import { renderFlowEmail } from "../../src/modules/automations/flow-mail.js";
import {
  emailCardsFor,
  emailCardsLookup,
  setEmailCards,
} from "../../src/modules/email/cards.js";
import { episodeNotes } from "../../src/modules/newsletter/podcast.js";

const origin = "https://example.com";
const frame: EmailFrame = {
  siteName: "Fieldnotes",
  origin,
  webUrl: `${origin}/newsletter/spring`,
  upgradeUrl: `${origin}/pricing`,
  postalAddress: "1 Harbour Row, Leith, EH6 6LX",
  design: defaultEmailDesign,
};

const cards: Record<string, EmailCardData> = {
  [emailCardKey({ kind: "post", ref: "spring-pricing" })]: {
    title: "Spring pricing notes",
    detail: "What changed and why",
    image: { src: "/media/cover.jpg", alt: "A price list" },
    path: "/newsletter/spring-pricing",
    action: "Read the post",
  },
  [emailCardKey({ kind: "product", ref: "field-notebook" })]: {
    title: "Field notebook",
    detail: "£12.00",
    image: null,
    path: "/products/field-notebook",
    action: "View the product",
  },
};

const blocksBody = [
  "Before the button, [a link](/first).",
  "",
  "::button[Read the notes](https://example.com/notes)",
  "",
  '::card[Spring pricing notes]{post="spring-pricing"}',
  "",
  ":::columns",
  "![The editor](/media/editor.png)",
  "+++",
  "Words beside it, with [a second link](/second).",
  "",
  '::card[Field notebook]{product="field-notebook"}',
  ":::",
  "",
  "After, [a last link](/last).",
].join("\n");

const post = (body: string, withCards = cards): EmailPost => ({
  title: "Spring",
  subtitle: "",
  cover: null,
  body,
  paidBody: "",
  access: null,
  preheader: "",
  authors: [],
  cards: withCards,
});

afterEach(() => setEmailCards(null));

/* Reading them ------------------------------------------------------------ */

test("a post's blocks are read in order, columns and all", () => {
  const { parts, problems } = emailPartsOf(blocksBody);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    parts.map((part) => part.type),
    ["markdown", "button", "card", "columns", "markdown"],
  );
  const columns = parts[3];
  assert.equal(columns?.type, "columns");
  if (columns?.type !== "columns") return;
  assert.deepEqual(
    columns.columns.map((side) => side.map((part) => part.type)),
    [["markdown"], ["markdown", "card"]],
  );
  assert.deepEqual(emailCardsIn(blocksBody), [
    { label: "Spring pricing notes", kind: "post", ref: "spring-pricing" },
    { label: "Field notebook", kind: "product", ref: "field-notebook" },
  ]);
});

test("a block that isn't written right says so, and stays as text", () => {
  const body = [
    "::button[Go](javascript:alert(1))",
    "",
    '::card[Thing]{post="../etc"}',
    "",
    ":::columns",
    ":::columns",
    ":::",
    "",
    ":::columns",
    "Never closed",
  ].join("\n");
  const { parts, problems } = emailPartsOf(body);
  assert.deepEqual(
    problems.map((problem) => problem.line),
    [1, 3, 6, 9],
  );
  assert.ok(parts.every((part) => part.type !== "button"));
  assert.ok(parts.every((part) => part.type !== "card"));
});

test("lines in fenced code are left alone", () => {
  const body = "```\n::button[Go](/go)\n:::columns\n```";
  const { parts, problems } = emailPartsOf(body);
  assert.deepEqual(problems, []);
  assert.deepEqual(parts, [{ type: "markdown", markdown: body, line: 1 }]);
});

test("a button goes to a page on the site, an https address, an email or a phone", () => {
  for (const good of [
    "/pricing",
    "https://example.com/a?b=c#d",
    "mailto:hi@example.com",
    "tel:+44 20".replace(" ", ""),
  ])
    assert.equal(emailButtonHref(good), good, good);
  for (const bad of [
    "http://example.com",
    "//evil.com",
    "javascript:alert(1)",
    "https://example",
    "/a b",
    `/${"a".repeat(2001)}`,
    "",
  ])
    assert.equal(emailButtonHref(bad), null, bad);
});

test("the site shows blocks as plain links, columns one under the other", () => {
  assert.equal(
    plainEmailMarkdown(blocksBody),
    [
      "Before the button, [a link](/first).",
      "[Read the notes](https://example.com/notes)",
      "[Spring pricing notes](/newsletter/spring-pricing)",
      "![The editor](/media/editor.png)",
      "Words beside it, with [a second link](/second).",
      "[Field notebook](/products/field-notebook)",
      "After, [a last link](/last).",
    ].join("\n\n"),
  );
  // Markdown without blocks is left exactly as it was.
  const plain = "  Indented\n\n- a\n- b";
  assert.equal(plainEmailMarkdown(plain), plain);

  // A translation keeps the blocks; its page shows them as links too.
  const translated = translatePost(
    { body: "", paidBody: "", slug: "spring" } as PublicPost,
    {
      body: "::button[Lire les notes](/notes)",
      paidBody: ":::columns\nA\n+++\nB\n:::",
    },
    "fr",
  );
  assert.equal(translated.body, "[Lire les notes](/notes)");
  assert.equal(translated.paidBody, "A\n\nB");
  // And so do a podcast episode's notes (search and descriptions use the same).
  assert.equal(
    episodeNotes({ subtitle: "", body: blocksBody }),
    plainText(plainEmailMarkdown(blocksBody)),
  );
  assert.doesNotMatch(
    episodeNotes({ subtitle: "", body: blocksBody }),
    /::|\+\+\+/,
  );
});

test("the visual editor reads blocks as part of the dialect, only where they're on", () => {
  const levels = markdownOutlines.article;
  assert.equal(
    dialectIssue(blocksBody, levels, undefined, { emailBlocks: true }),
    null,
  );
  assert.match(
    dialectIssue("::button[Go](/go)", levels) ?? "",
    /./,
    "a field without email blocks keeps it as Markdown",
  );
  assert.match(
    dialectIssue("::button[Go](ftp://x)", levels, undefined, {
      emailBlocks: true,
    }) ?? "",
    /isn't written right/,
  );
});

test("moving a blank line around a block isn't a change; changing a block is", () => {
  const tight = blocksBody.replace("\n\n::button", "\n::button");
  assert.equal(emailMarkdownDifference(blocksBody, tight), null);
  assert.match(
    emailMarkdownDifference(
      blocksBody,
      blocksBody.replace("Read the notes", "Read them"),
    ) ?? "",
    /line 3/,
  );
  assert.match(
    emailMarkdownDifference(blocksBody, blocksBody.replace("+++\n", "")) ?? "",
    /line/,
  );
});

/* Drawing them ------------------------------------------------------------ */

test("blocks are drawn in the brand, their links tracked in reading order", async () => {
  const email = await renderNewsletterEmail(post(blocksBody), "full", frame);
  // The page on the web first, then the post's links as they're read.
  assert.deepEqual(email.links.slice(0, 7), [
    `${origin}/newsletter/spring`,
    `${origin}/first`,
    "https://example.com/notes",
    `${origin}/newsletter/spring-pricing`,
    `${origin}/second`,
    `${origin}/products/field-notebook`,
    `${origin}/last`,
  ]);
  // The button is the brand's, its address a tracked slot.
  assert.match(
    email.html,
    /<a href="%%LINK_2%%" class="eb-button"[^>]*>(?:(?!<\/a>)[\s\S])*Read the notes/,
  );
  // The card has its picture, title, summary and action.
  assert.ok(email.html.includes(`${origin}/media/cover.jpg`));
  assert.ok(email.html.includes("What changed and why"));
  assert.ok(email.html.includes("Read the post"));
  assert.ok(email.html.includes("£12.00"));
  assert.deepEqual(
    email.images.map((image) => image.src),
    [`${origin}/media/cover.jpg`, `${origin}/media/editor.png`],
  );
  // Two columns side by side, one under the other on a phone.
  assert.equal(email.html.match(/class="eb-col"/g)?.length, 2);
  assert.match(email.html, /@media \(max-width:600px\)\{\.eb-col\{/);
  // The plain text reads in the same order, with the same slots.
  assert.match(
    email.text,
    /a link[\s\S]*Read the notes: %%LINK_2%%[\s\S]*Spring pricing notes\nWhat changed and why\nRead the post: %%LINK_3%%[\s\S]*Field notebook\n£12.00\nView the product: %%LINK_5%%[\s\S]*a last link/,
  );
  assert.ok(!email.html.includes("::button"));
  assert.ok(!email.html.includes(":::columns"));
});

test("a card whose post or product is gone is left out, and the check says so", async () => {
  const body = '::card[Gone]{post="gone"}\n\nWords.';
  const email = await renderNewsletterEmail(post(body, {}), "full", frame);
  assert.ok(!email.html.includes("Gone"));
  assert.ok(email.html.includes("Words."));
  const issues = presendIssues({
    post: { body, paidBody: "", cover: null, cards: {} },
    subject: "Spring",
    rendered: email,
    postalAddress: frame.postalAddress,
  });
  assert.ok(
    issues.some(
      (issue) =>
        issue.level === "warning" &&
        /card for the post "Gone"/.test(issue.message),
    ),
  );
});

test("a block that isn't written right is a warning before a send", async () => {
  const body = "Hi.\n\n::button[Go](ftp://nowhere)";
  const email = await renderNewsletterEmail(post(body), "full", frame);
  const issues = presendIssues({
    post: { body, paidBody: "", cover: null, cards },
    subject: "Spring",
    rendered: email,
    postalAddress: frame.postalAddress,
  });
  assert.ok(
    issues.some((issue) =>
      /^Line 3 shows as text: Write a button/.test(issue.message),
    ),
  );
});

test("cards are looked up from the posts and the shop, and a failed lookup is told apart from a missing card", async () => {
  const asked: string[][] = [];
  setEmailCards({
    posts: async (slugs) => {
      asked.push([...slugs]);
      return [
        {
          slug: "spring-pricing",
          title: "Spring pricing notes",
          subtitle: "What changed",
          cover: null,
        } as never,
      ];
    },
    product: async (slug) =>
      slug === "field-notebook"
        ? {
            slug,
            title: "Field notebook",
            image: { src: "/media/notebook.jpg", alt: "" },
            price: 1200,
            currency: "gbp",
          }
        : null,
  });
  const found =
    (await emailCardsFor([
      blocksBody,
      '::card[Again]{post="spring-pricing"}\n\n::card[Gone]{product="gone"}',
    ])) ?? {};
  // Each post asked for once.
  assert.deepEqual(asked, [["spring-pricing"]]);
  assert.deepEqual(Object.keys(found).sort(), [
    "post:spring-pricing",
    "product:field-notebook",
  ]);
  assert.equal(
    found["post:spring-pricing"]?.path,
    "/newsletter/spring-pricing",
  );
  assert.equal(found["product:field-notebook"]?.action, "View the product");
  // The email editor's canvas asks for cards by kind and slug, the same way.
  assert.deepEqual(
    Object.keys(
      (await emailCardsLookup([
        { kind: "product", ref: "field-notebook" },
        { kind: "product", ref: "gone" },
      ])) ?? {},
    ),
    ["product:field-notebook"],
  );

  setEmailCards({
    posts: async () => {
      throw new Error("down");
    },
    product: async () => null,
  });
  // Undefined, not {}: a send queued now asks again when drawn, and the
  // pre-send check doesn't call every card missing.
  assert.equal(await emailCardsFor([blocksBody]), undefined);
  // Words without cards never ask.
  assert.deepEqual(await emailCardsFor(["Just words."]), {});
});

test("an automation's email draws its blocks and cards", async () => {
  setEmailCards({
    posts: async () => [
      {
        slug: "spring-pricing",
        title: "Spring pricing notes",
        subtitle: "",
        cover: null,
      } as never,
    ],
    product: async () => null,
  });
  const email = await renderFlowEmail({
    step: {
      subject: "Hello {{first_name}}",
      preheader: "",
      body: 'Hi {{first_name}},\n\n::button[Start](/start)\n\n::card[Notes]{post="spring-pricing"}',
    },
    name: "Grace Hopper",
    to: "grace@example.com",
    from: "Fieldnotes <news@example.com>",
    siteName: "Fieldnotes",
    origin,
    postalAddress: "1 Harbour Row",
    links: null,
    design: defaultEmailDesign,
  });
  assert.ok(email.html.includes("Hi Grace,"));
  assert.ok(email.html.includes(`href="${origin}/start"`));
  assert.ok(email.html.includes("Spring pricing notes"));
  assert.ok(email.html.includes(`${origin}/newsletter/spring-pricing`));
});

/* Starting templates ------------------------------------------------------ */

const site = {
  siteName: "Fieldnotes",
  posts: [
    { slug: "one", title: "One" },
    { slug: "two", title: "Two" },
  ],
  products: [{ slug: "field-notebook", title: "Field notebook" }],
};

test("six starting templates, each written in the dialect, with no problems", () => {
  const starters = emailStarters(site);
  assert.deepEqual(
    starters.map((starter) => starter.key),
    [...emailStarterKeys],
  );
  for (const starter of starters) {
    assert.ok(starter.name && starter.description && starter.subject);
    assert.deepEqual(emailPartsOf(starter.body).problems, [], starter.key);
    assert.equal(
      dialectIssue(starter.body, markdownOutlines.article, undefined, {
        emailBlocks: true,
      }),
      null,
      starter.key,
    );
  }
});

test("the digest and the offer are drawn from what the site has", () => {
  const [digest, offer] = ["digest", "offer"].map((key) =>
    emailStarters(site).find((starter) => starter.key === key),
  );
  assert.deepEqual(
    emailCardsIn(digest?.body ?? "").map((card) => card.ref),
    ["one", "two"],
  );
  assert.deepEqual(
    emailCardsIn(offer?.body ?? "").map((card) => card.ref),
    ["field-notebook"],
  );
  const empty = emailStarters({
    siteName: "Fieldnotes",
    posts: [],
    products: [],
  });
  const bare = empty.find((starter) => starter.key === "digest");
  assert.deepEqual(emailCardsIn(bare?.body ?? ""), []);
  assert.match(bare?.body ?? "", /\S/);
});

test("a template fits an automation's email, or says why not", () => {
  assert.deepEqual(
    templateForFlowEmail({
      subject: "s".repeat(flowLimits.subjectMax + 5),
      preheader: "p".repeat(flowLimits.preheaderMax + 5),
      body: "Short.",
    }),
    {
      subject: "s".repeat(flowLimits.subjectMax),
      preheader: "p".repeat(flowLimits.preheaderMax),
      body: "Short.",
      // Written, it turns a designed email back to written (PRD 146).
      design: null,
    },
  );
  assert.match(
    (
      templateForFlowEmail({
        subject: "",
        preheader: "",
        body: "x".repeat(flowLimits.bodyMax + 1),
      }) as { problem: string }
    ).problem,
    /longer than an automation email can be/,
  );
});
