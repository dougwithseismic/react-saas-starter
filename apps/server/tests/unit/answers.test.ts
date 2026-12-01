import assert from "node:assert/strict";
import test from "node:test";
import {
  type AnswerPage,
  answerOutline,
  answerSlugSchema,
  answerStructuredData,
  answerUpdateSchema,
  authorStructuredData,
  countWords,
  firstSentence,
  markdownText,
  publishIssues,
  readingMinutes,
  siteTemplate,
  slugFrom,
  snippetOf,
  snippetWords,
  templateAnswers,
  topicStructuredData,
} from "@repo/contracts";
import { answersFeed } from "../../src/modules/answers/rss.js";

const author = {
  slug: "sam-rivera",
  name: "Sam Rivera",
  role: "Founder",
  photoUrl: "",
  bio: "Builds the product.",
  links: [
    { label: "GitHub", href: "https://github.com/sam" },
    { label: "About", href: "/about" },
  ],
};
const card = {
  slug: "how-long-should-a-test-run",
  question: "How long should a test run?",
  shortAnswer: "Until every version has enough visitors.",
  topics: [{ slug: "experiments", name: "Experiments" }],
  author,
  publishedAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-20T00:00:00.000Z",
  readingMinutes: 2,
};
const origin = "https://example.com/";
const page: AnswerPage = {
  answer: {
    ...card,
    body: "## Why\n\nBecause.",
    nextStep: { label: "See pricing", href: "/pricing", text: "" },
    sources: [],
    termLinks: true,
    termLinkSkips: [],
  },
  related: [],
};

test("words, markdown text and reading time", () => {
  assert.equal(countWords("  one two\nthree "), 3);
  assert.equal(countWords(""), 0);
  assert.equal(
    markdownText(
      "## A [link](https://x.y) and **bold** `code`\n\n```\nskip\n```",
    ),
    "A link and bold code",
  );
  assert.equal(readingMinutes("short", ""), 1);
  assert.equal(readingMinutes("word ".repeat(460), ""), 2);
});

test("the outline gives unique anchors and skips code fences", () => {
  const outline = answerOutline(
    "## Set up\n\ntext\n\n### Details\n\n```md\n## Not a heading\n```\n\n## Set up\n# Top",
  );
  assert.deepEqual(outline, [
    { id: "set-up", text: "Set up", depth: 2 },
    { id: "details", text: "Details", depth: 3 },
    { id: "set-up-1", text: "Set up", depth: 2 },
  ]);
});

test("rows and snippets are trimmed on a sentence or a word", () => {
  assert.equal(firstSentence("First one. Second one."), "First one.");
  assert.equal(firstSentence("No stop"), "No stop");
  assert.ok(firstSentence("a".repeat(300)).endsWith("…"));
  const long = "word ".repeat(60);
  const snippet = snippetOf(long);
  assert.ok(snippet.length <= 155);
  assert.ok(snippet.endsWith("word…"));
  assert.equal(snippetOf("short"), "short");
});

test("slugs come from questions and only valid ones pass", () => {
  assert.equal(slugFrom("How much does it cost?"), "how-much-does-it-cost");
  assert.equal(slugFrom("Café — résumé"), "cafe-resume");
  assert.equal(answerSlugSchema.parse(" How-Much "), "how-much");
  for (const bad of ["-a", "a--b", "", "a/b", "a b"])
    assert.equal(answerSlugSchema.safeParse(bad).success, false, bad);
});

test("publishing needs a question and a short answer", () => {
  assert.deepEqual(publishIssues({ question: "Q?", shortAnswer: "A." }), []);
  assert.equal(publishIssues({ question: " ", shortAnswer: "" }).length, 2);
});

test("an update can't list a topic twice", () => {
  assert.equal(
    answerUpdateSchema.safeParse({ topicIds: ["a", "a"] }).success,
    false,
  );
  assert.ok(answerUpdateSchema.safeParse({ topicIds: ["a", "b"] }).success);
});

test("an answer describes itself as an article, a FAQ and a breadcrumb", () => {
  const [article, faq, crumbs] = answerStructuredData(
    origin,
    page,
  ) as unknown as [
    Record<string, unknown>,
    { mainEntity: { name: string; acceptedAnswer: { text: string } }[] },
    { itemListElement: { name: string; item: string }[] },
  ];
  assert.equal(article["@type"], "Article");
  assert.equal(
    article.url,
    "https://example.com/answers/how-long-should-a-test-run",
  );
  assert.equal(article.dateModified, card.updatedAt);
  const person = article.author as { url: string; sameAs: string[] };
  assert.equal(person.url, "https://example.com/authors/sam-rivera");
  // Only links off the site count as the author's profiles elsewhere.
  assert.deepEqual(person.sameAs, ["https://github.com/sam"]);
  assert.equal(faq.mainEntity[0]?.name, card.question);
  assert.equal(faq.mainEntity[0]?.acceptedAnswer.text, card.shortAnswer);
  assert.deepEqual(
    crumbs.itemListElement.map((item) => item.item),
    [
      "https://example.com/answers",
      "https://example.com/topics/experiments",
      "https://example.com/answers/how-long-should-a-test-run",
    ],
  );
});

test("topics and authors have collection and profile pages", () => {
  const [collection] = topicStructuredData(origin, {
    topic: {
      slug: "experiments",
      name: "Experiments",
      description: "",
      count: 1,
    },
    answers: [card],
    topics: [],
    total: 1,
  }) as unknown as [
    { "@type": string; mainEntity: { itemListElement: unknown[] } },
  ];
  assert.equal(collection["@type"], "CollectionPage");
  assert.equal(collection.mainEntity.itemListElement.length, 1);
  const [profile] = authorStructuredData(origin, {
    author,
    answers: [card],
    topics: [],
  }) as unknown as [{ "@type": string; mainEntity: { description: string } }];
  assert.equal(profile["@type"], "ProfilePage");
  assert.equal(profile.mainEntity.description, author.bio);
});

test("the feed is RSS with escaped text and absolute links", () => {
  const feed = answersFeed(
    [
      {
        slug: "a-and-b",
        question: "Is A < B & C?",
        shortAnswer: 'Yes, "mostly".',
        author: "Sam",
        topics: ["Pricing"],
        publishedAt: new Date("2026-11-01T00:00:00Z"),
      },
    ],
    { origin: "https://example.com/", siteName: "Acme" },
  );
  assert.ok(feed.startsWith("<?xml"));
  assert.match(feed, /<title>Is A &lt; B &amp; C\?<\/title>/);
  assert.match(feed, /<link>https:\/\/example.com\/answers\/a-and-b<\/link>/);
  assert.match(feed, /Yes, &quot;mostly&quot;\./);
  assert.match(feed, /<dc:creator>Sam<\/dc:creator>/);
  assert.match(feed, /<category>Pricing<\/category>/);
  assert.match(feed, /Sun, 01 Nov 2026 00:00:00 GMT/);
});

test("the template's seed answers are publishable and well filed", () => {
  const { answers, authors, topics } = templateAnswers;
  const authorSlugs = new Set(authors.map((a) => a.slug));
  const topicSlugs = new Set(topics.map((t) => t.slug));
  const slugs = new Set<string>();
  for (const answer of answers) {
    assert.ok(answerSlugSchema.safeParse(answer.slug).success, answer.slug);
    assert.ok(!slugs.has(answer.slug), `${answer.slug} twice`);
    slugs.add(answer.slug);
    assert.deepEqual(publishIssues(answer), [], answer.slug);
    assert.ok(authorSlugs.has(answer.author), answer.slug);
    for (const topic of answer.topics)
      assert.ok(topicSlugs.has(topic), `${answer.slug}: ${topic}`);
    // The short answer is what search results quote: 40 to 60 words.
    const words = countWords(answer.shortAnswer);
    assert.ok(
      words >= snippetWords.min && words <= snippetWords.max,
      `${answer.slug} has ${words} words`,
    );
    assert.ok(answerOutline(answer.body).length >= 2, answer.slug);
  }
  // Every topic has at least one answer, so no topic page is empty.
  for (const topic of topicSlugs)
    assert.ok(
      answers.some((answer) => answer.topics.includes(topic)),
      topic,
    );
});

test("the template links to the library from its menu and footer", () => {
  const text = JSON.stringify(siteTemplate);
  assert.ok(text.includes('"/answers"'), "the site links to /answers");
});
