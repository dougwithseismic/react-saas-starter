/*
 * The template's glossary as the public API serves it (PRD 96), for specs
 * that stub the API: the editors' list of terms, the index, a term's page
 * and the answers they relate to. Like the server, a page comes with the
 * terms it mentions (`mentionedIn`), never the whole glossary.
 */
import {
  type AnswerCard,
  byTermName,
  defaultNextStep,
  type GlossaryCard,
  type GlossaryIndex,
  type GlossaryTermPage,
  type LinkTerm,
  readingMinutes,
  type TermPlanNode,
  templateAnswers,
  templateGlossary,
  termMatcher,
  termsMentioned,
} from "@repo/contracts";

const now = "2026-11-20T10:00:00.000Z";
const author = templateAnswers.authors[0];
if (!author) throw new Error("The template has an author");
export const authorRef = {
  slug: author.slug,
  name: author.name,
  role: author.role,
  photoUrl: author.photoUrl,
};
const topicNames = new Map(
  [...templateAnswers.topics, ...templateGlossary.topics].map((topic) => [
    topic.slug,
    topic.name,
  ]),
);
export const termId = (slug: string) => `term_${slug}`;

/** What /api/glossary-links answers: every term, for the editors. */
export const glossaryLinks: LinkTerm[] = templateGlossary.terms.map((term) => ({
  id: termId(term.slug),
  slug: term.slug,
  name: term.name,
  aliases: term.aliases,
  shortDefinition: term.shortDefinition,
  autoLink: term.autoLink ?? true,
}));

const matcher = termMatcher(glossaryLinks);
/** The terms some Markdown or page trees mention, as the server sends them. */
export const mentionedIn = (content: {
  markdown?: string[];
  pages?: Record<string, TermPlanNode>[];
}) => termsMentioned(matcher, content);

const cards: GlossaryCard[] = templateGlossary.terms
  .map((term) => ({
    slug: term.slug,
    name: term.name,
    aliases: term.aliases,
    shortDefinition: term.shortDefinition,
    topics: term.topics.map((slug) => ({
      slug,
      name: topicNames.get(slug) ?? slug,
    })),
    publishedAt: now,
    updatedAt: now,
  }))
  .sort(byTermName);

/** What /api/glossary answers: every term A–Z, and the topics' counts. */
export const glossaryIndex: GlossaryIndex = {
  terms: cards,
  topics: [
    ...new Set(cards.flatMap((card) => card.topics.map((t) => t.slug))),
  ].map((slug) => ({
    slug,
    name: topicNames.get(slug) ?? slug,
    count: cards.filter((card) => card.topics.some((t) => t.slug === slug))
      .length,
  })),
  total: cards.length,
};

export const answerCards: AnswerCard[] = templateAnswers.answers.map(
  (answer) => ({
    slug: answer.slug,
    question: answer.question,
    shortAnswer: answer.shortAnswer,
    topics: [],
    author: authorRef,
    publishedAt: now,
    updatedAt: now,
    readingMinutes: readingMinutes(answer.shortAnswer, answer.body),
  }),
);

/** What /api/glossary/<slug> answers, or null for a term that isn't there. */
export function glossaryTermPage(slug: string): GlossaryTermPage | null {
  const seed = templateGlossary.terms.find((term) => term.slug === slug);
  const at = cards.findIndex((card) => card.slug === slug);
  const card = cards[at];
  if (!seed || !card) return null;
  const previous = cards[at - 1];
  const next = cards[at + 1];
  return {
    term: {
      ...card,
      id: termId(slug),
      body: seed.body,
      author: { ...authorRef, bio: author?.bio ?? "", links: [] },
      nextStep: seed.nextStep ?? { ...defaultNextStep },
      sources: [],
      publishedAt: now,
      linkSkips: [],
    },
    related: seed.related
      .map((other) => cards.find((item) => item.slug === other))
      .filter((item): item is GlossaryCard => Boolean(item)),
    answers: answerCards.filter((answer) => seed.answers.includes(answer.slug)),
    previous: previous ? { slug: previous.slug, name: previous.name } : null,
    next: next ? { slug: next.slug, name: next.name } : null,
    terms: mentionedIn({ markdown: [seed.body] }),
  };
}

/** A template answer that mentions a term, as /api/answers/<slug> answers. */
export function answerWithTerm(phrase: string) {
  const seed = templateAnswers.answers.find((answer) =>
    answer.body.includes(phrase),
  );
  const card = answerCards.find((item) => item.slug === seed?.slug);
  if (!seed || !card) throw new Error(`No template answer mentions ${phrase}`);
  return {
    slug: seed.slug,
    body: {
      answer: {
        ...card,
        body: seed.body,
        author: { ...authorRef, bio: author?.bio ?? "", links: [] },
        nextStep: { ...defaultNextStep },
        termLinks: true,
        termLinkSkips: [],
      },
      related: [],
      terms: mentionedIn({ markdown: [seed.body] }),
    },
  };
}
