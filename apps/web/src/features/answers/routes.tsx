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
  libraryStructuredData,
  snippetOf,
  topicPath,
  topicStructuredData,
} from "@repo/contracts";
import { queryClient } from "../../lib/query-client";
import { answersHead } from "./head";
import { libraryCopy } from "./library-copy";
import {
  answerOptions,
  authorOptions,
  libraryOptions,
  loadAnswers,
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
  return answersHead({
    origin: data.library.origin,
    path: answersPath,
    title: "Answers",
    description: libraryCopy.lead,
    structuredData: libraryStructuredData(data.library, libraryCopy.title),
    // A search's results are a view of the library, not a page of their own.
    noindex: Boolean(data.q),
  });
}

export const loadAnswer = (slug: string) =>
  loadAnswers(queryClient.ensureQueryData(answerOptions(slug)));
export function answerHead(data?: Awaited<ReturnType<typeof loadAnswer>>) {
  if (!data) return {};
  const { answer } = data;
  return answersHead({
    origin: data.origin,
    path: answerPath(answer.slug),
    title: answer.question,
    description: snippetOf(answer.shortAnswer),
    type: "article",
    image: answer.author?.photoUrl || undefined,
    structuredData: answerStructuredData(data),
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
  const { topic } = data.topic;
  return answersHead({
    origin: data.topic.origin,
    path: topicPath(topic.slug),
    title: `${topic.name} answers`,
    description: snippetOf(
      topic.description || `Answers about ${topic.name.toLowerCase()}.`,
    ),
    structuredData: topicStructuredData(data.topic),
    noindex: Boolean(data.q),
  });
}

export const loadAuthor = (slug: string) =>
  loadAnswers(queryClient.ensureQueryData(authorOptions(slug)));
export function authorHead(data?: Awaited<ReturnType<typeof loadAuthor>>) {
  if (!data) return {};
  const { author } = data;
  return answersHead({
    origin: data.origin,
    path: authorPath(author.slug),
    title: author.role ? `${author.name}, ${author.role}` : author.name,
    description: snippetOf(author.bio || `Answers written by ${author.name}.`),
    type: "profile",
    image: author.photoUrl || undefined,
    structuredData: authorStructuredData(data),
  });
}
