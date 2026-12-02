/*
 * The public answers routes' loaders and head tags (PRD 34). The router adds
 * these to its tree; each loader fetches the page and the site's chrome
 * through the API, and `head` describes the page from the loaded data.
 */
import {
  answerPath,
  answerStructuredData,
  answersPath,
  authorPath,
  authorStructuredData,
  hreflangLinks,
  libraryStructuredData,
  ogLocale,
  shortTextPlain,
  snippetOf,
  topicPath,
  topicStructuredData,
} from "@repo/contracts";
import { queryClient } from "../../lib/query-client";
import { siteOrigin } from "../../lib/ssr";
import { answersHead } from "./head";
import { libraryCopy } from "./library-copy";
import {
  answerOptions,
  authorOptions,
  libraryOptions,
  loadAnswers,
  preloadAnswer,
  topicOptions,
} from "./queries";
import type { AnswersSearch } from "./search";

export async function loadLibrary({ q }: AnswersSearch) {
  const [library] = await Promise.all([
    loadAnswers(queryClient.ensureQueryData(libraryOptions({}))),
    q ? queryClient.ensureQueryData(libraryOptions({ q })) : null,
  ]);
  return { library, q };
}
export function libraryHead(data?: Awaited<ReturnType<typeof loadLibrary>>) {
  if (!data) return {};
  const origin = siteOrigin();
  return answersHead({
    origin,
    path: answersPath,
    title: "Answers",
    description: libraryCopy.lead,
    structuredData: libraryStructuredData(
      origin,
      data.library,
      libraryCopy.title,
    ),
    // A search's results are a view of the library, not a page of their own.
    noindex: Boolean(data.q),
  });
}

/**
 * An answer, or with a language its published translation (PRD 60): a 404
 * when there's none.
 */
export const loadAnswer = (
  slug: string,
  language: string | null = null,
  preload = false,
) =>
  loadAnswers(
    preload
      ? preloadAnswer(slug, language)
      : queryClient.ensureQueryData(answerOptions(slug, language)),
    language,
    answerPath(slug),
  );
export function answerHead(data?: Awaited<ReturnType<typeof loadAnswer>>) {
  if (!data) return {};
  const origin = siteOrigin();
  const { answer } = data;
  return answersHead({
    origin,
    path: data.path ?? answerPath(answer.slug),
    // Every language the answer is published in (PRD 60).
    alternates: hreflangLinks(data.alternates ?? []),
    locale: data.language ? ogLocale(data.language) : undefined,
    title: answer.question,
    description: snippetOf(answer.shortAnswer),
    type: "article",
    structuredData: answerStructuredData(origin, data),
  });
}

export async function loadTopic(slug: string, { q }: AnswersSearch) {
  const [topic] = await Promise.all([
    loadAnswers(queryClient.ensureQueryData(topicOptions(slug))),
    q ? queryClient.ensureQueryData(libraryOptions({ q, topic: slug })) : null,
  ]);
  return { topic, q };
}
export function topicHead(data?: Awaited<ReturnType<typeof loadTopic>>) {
  if (!data) return {};
  const origin = siteOrigin();
  const { topic } = data.topic;
  return answersHead({
    origin,
    path: topicPath(topic.slug),
    title: `${topic.name} answers`,
    description: snippetOf(
      shortTextPlain(topic.description, topic.descriptionFormat) ||
        `Answers about ${topic.name.toLowerCase()}.`,
    ),
    structuredData: topicStructuredData(origin, data.topic),
    noindex: Boolean(data.q),
  });
}

export const loadAuthor = (slug: string) =>
  loadAnswers(queryClient.ensureQueryData(authorOptions(slug)));
export function authorHead(data?: Awaited<ReturnType<typeof loadAuthor>>) {
  if (!data) return {};
  const origin = siteOrigin();
  const { author } = data;
  return answersHead({
    origin,
    path: authorPath(author.slug),
    title: author.role ? `${author.name}, ${author.role}` : author.name,
    description: snippetOf(
      shortTextPlain(author.bio, author.bioFormat) ||
        `Answers written by ${author.name}.`,
    ),
    type: "profile",
    image: author.photoUrl || undefined,
    structuredData: authorStructuredData(origin, data),
  });
}
