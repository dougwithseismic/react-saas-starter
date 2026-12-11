import assert from "node:assert/strict";
import test from "node:test";
import {
  answerAddress,
  answerFields,
  answerFieldValue,
  answerPageSlugs,
  dataField,
  dataSourceIds,
  defaultNextStep,
  emptyFieldsIn,
  fieldToken,
  fieldValue,
  glossaryPageSlugs,
  glossaryTermAddress,
  isAnswerPageSlug,
  isGlossaryPageSlug,
  pageHasAddress,
  resolveFieldTokens,
  type SiteAnswer,
  type SiteTerm,
  siteTemplate,
  templateContent,
  termFields,
  termFieldValue,
} from "@repo/contracts";

const sampleAnswer: SiteAnswer = {
  answer: {
    slug: "how-long-ab-test",
    question: "How long should an A/B test run?",
    shortAnswer: "Run an A/B test for at least one full week.",
    body: "## Sample size\n\nPick the sample size first.",
    topics: [
      { slug: "experiments", name: "Experiments" },
      { slug: "pricing", name: "Pricing" },
    ],
    author: {
      slug: "sam-rivera",
      name: "Sam Rivera",
      role: "Product Lead",
      photoUrl: "/media/sam.webp",
      bio: "Writes about **experiments** and pricing.",
      bioFormat: "markdown",
      links: [],
    },
    publishedAt: "2026-11-12T10:00:00.000Z",
    updatedAt: "2026-11-18T14:30:00.000Z",
    readingMinutes: 3,
    nextStep: { ...defaultNextStep },
    sources: [{ title: "Source", url: "https://example.com" }],
    termLinks: true,
    termLinkSkips: [],
  },
  related: [],
  path: "/answers/how-long-ab-test",
};

const sampleTerm: SiteTerm = {
  term: {
    id: "term-1",
    slug: "monthly-recurring-revenue",
    name: "Monthly recurring revenue",
    aliases: ["MRR", "Recurring revenue"],
    shortDefinition: "Predictable subscription revenue earned each month.",
    body: "## Calculation\n\nAdd active subscriptions.",
    topics: [{ slug: "billing", name: "Billing" }],
    author: {
      slug: "sam-rivera",
      name: "Sam Rivera",
      role: "Product Lead",
      photoUrl: "/media/sam.webp",
      bio: "Product lead.",
      links: [],
    },
    publishedAt: "2026-11-10T10:00:00.000Z",
    updatedAt: "2026-11-15T12:00:00.000Z",
    nextStep: { ...defaultNextStep },
    sources: [],
    linkSkips: [],
  },
  related: [],
  answers: [],
  previous: null,
  next: null,
};

test("answer and term sources are registered in data-fields with all fields", () => {
  assert.ok(dataSourceIds.includes("answer"));
  assert.ok(dataSourceIds.includes("term"));
  for (const field of answerFields) {
    assert.ok(dataField("answer", field.key), `missing answer.${field.key}`);
  }
  for (const field of termFields) {
    assert.ok(dataField("term", field.key), `missing term.${field.key}`);
  }
});

test("answerFieldValue and resolveFieldTokens fill every answer field", () => {
  assert.equal(
    answerFieldValue(sampleAnswer, "question"),
    "How long should an A/B test run?",
  );
  assert.equal(
    answerFieldValue(sampleAnswer, "shortAnswer"),
    "Run an A/B test for at least one full week.",
  );
  assert.equal(answerFieldValue(sampleAnswer, "slug"), "how-long-ab-test");
  assert.equal(answerFieldValue(sampleAnswer, "readingTime"), "3 min read");
  assert.equal(
    answerFieldValue(sampleAnswer, "topics"),
    "Experiments, Pricing",
  );
  assert.equal(answerFieldValue(sampleAnswer, "topic"), "Experiments");
  assert.equal(
    answerFieldValue(sampleAnswer, "topicUrl"),
    "/topics/experiments",
  );
  assert.equal(answerFieldValue(sampleAnswer, "author"), "Sam Rivera");
  assert.equal(answerFieldValue(sampleAnswer, "authorRole"), "Product Lead");
  assert.equal(
    answerFieldValue(sampleAnswer, "authorBio"),
    "Writes about experiments and pricing.",
  );
  assert.equal(
    answerFieldValue(sampleAnswer, "authorPhoto"),
    "/media/sam.webp",
  );
  assert.equal(
    answerFieldValue(sampleAnswer, "authorUrl"),
    "/authors/sam-rivera",
  );
  assert.equal(answerFieldValue(sampleAnswer, "updatedAt"), "18 Nov 2026");
  assert.equal(
    answerFieldValue(sampleAnswer, "url"),
    "/answers/how-long-ab-test",
  );
  assert.equal(answerFieldValue(sampleAnswer, "unknown"), undefined);

  assert.equal(
    resolveFieldTokens(
      `${fieldToken("answer", "question")} (${fieldToken("answer", "readingTime")})`,
      { answer: sampleAnswer },
    ),
    "How long should an A/B test run? (3 min read)",
  );

  // An answer with no author leaves author fields empty (layer hides on site).
  const noAuthor: SiteAnswer = {
    ...sampleAnswer,
    answer: { ...sampleAnswer.answer, author: null, topics: [] },
  };
  assert.equal(
    fieldValue({ source: "answer", key: "author" }, { answer: noAuthor }),
    "",
  );
  assert.equal(
    emptyFieldsIn("By {answer.author}", { answer: noAuthor }).length,
    1,
  );
  // No field ever exposes the body (locked answers stay sealed).
  assert.equal(dataField("answer", "body"), undefined);
});

test("termFieldValue and resolveFieldTokens fill every glossary term field", () => {
  assert.equal(termFieldValue(sampleTerm, "name"), "Monthly recurring revenue");
  assert.equal(
    termFieldValue(sampleTerm, "shortDefinition"),
    "Predictable subscription revenue earned each month.",
  );
  assert.equal(termFieldValue(sampleTerm, "aliases"), "MRR, Recurring revenue");
  assert.equal(termFieldValue(sampleTerm, "slug"), "monthly-recurring-revenue");
  assert.equal(termFieldValue(sampleTerm, "topics"), "Billing");
  assert.equal(
    termFieldValue(sampleTerm, "topicUrl"),
    "/glossary?topic=billing",
  );
  assert.equal(termFieldValue(sampleTerm, "author"), "Sam Rivera");
  assert.equal(termFieldValue(sampleTerm, "authorRole"), "Product Lead");
  assert.equal(termFieldValue(sampleTerm, "authorPhoto"), "/media/sam.webp");
  assert.equal(termFieldValue(sampleTerm, "updatedAt"), "15 Nov 2026");
  assert.equal(
    termFieldValue(sampleTerm, "url"),
    "/glossary/monthly-recurring-revenue",
  );
  // Translated term links within its language.
  const frTerm: SiteTerm = { ...sampleTerm, language: "fr" };
  assert.equal(
    termFieldValue(frTerm, "url"),
    "/fr/glossary/monthly-recurring-revenue",
  );
  assert.equal(
    termFieldValue(frTerm, "topicUrl"),
    "/fr/glossary?topic=billing",
  );
  // Term without aliases leaves aliases empty so "Also called {term.aliases}" hides.
  const plain: SiteTerm = {
    ...sampleTerm,
    term: { ...sampleTerm.term, aliases: [] },
  };
  assert.equal(
    emptyFieldsIn("Also called {term.aliases}", { term: plain }).length,
    1,
  );
});

test("answerAddress, glossaryTermAddress, system page slugs and template pages", () => {
  assert.deepEqual(answerAddress("/answers/how-long-ab-test"), {
    slug: "how-long-ab-test",
    language: null,
  });
  assert.deepEqual(answerAddress("/fr/answers/how-long-ab-test"), {
    slug: "how-long-ab-test",
    language: "fr",
  });
  assert.equal(answerAddress("/answers"), null);
  assert.equal(answerAddress("/answers/rss.xml"), null);
  assert.equal(answerAddress("/zz/answers/how-long-ab-test"), null);

  assert.deepEqual(glossaryTermAddress("/glossary/mrr"), {
    slug: "mrr",
    language: null,
  });
  assert.deepEqual(glossaryTermAddress("/fr/glossary/mrr"), {
    slug: "mrr",
    language: "fr",
  });
  assert.equal(glossaryTermAddress("/glossary"), null);
  assert.equal(glossaryTermAddress("/zz/glossary/mrr"), null);

  assert.equal(isAnswerPageSlug(answerPageSlugs.answer), true);
  assert.equal(isGlossaryPageSlug(glossaryPageSlugs.term), true);
  assert.equal(pageHasAddress(answerPageSlugs.answer), false);
  assert.equal(pageHasAddress(glossaryPageSlugs.term), false);

  const answerTpl = siteTemplate.find(
    (page) => page.slug === answerPageSlugs.answer,
  );
  const termTpl = siteTemplate.find(
    (page) => page.slug === glossaryPageSlugs.term,
  );
  assert.ok(answerTpl, "siteTemplate includes answers/answer");
  assert.ok(termTpl, "siteTemplate includes glossary/term");
  const answerNodes = JSON.stringify(templateContent(answerTpl));
  assert.ok(answerNodes.includes("{answer.question}"));
  assert.ok(answerNodes.includes("{answer.shortAnswer}"));
  assert.ok(answerNodes.includes("AnswerBody"));
  const termNodes = JSON.stringify(templateContent(termTpl));
  assert.ok(termNodes.includes("{term.name}"));
  assert.ok(termNodes.includes("{term.shortDefinition}"));
  assert.ok(termNodes.includes("TermBody"));
});
