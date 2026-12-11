/*
 * The public answers routes' loaders and head tags (PRD 34). The router adds
 * these to its tree; each loader fetches the page and the site's chrome
 * through the API, and `head` describes the page from the loaded data.
 */
import {
  type AnswerPage,
  answerPath,
  answerStructuredData,
  answersPath,
  authorPath,
  authorStructuredData,
  hreflangLinks,
  libraryStructuredData,
  localisedAnswerPath,
  ogLocale,
  shortTextPlain,
  snippetOf,
  topicPath,
  topicStructuredData,
} from "@repo/contracts";
import { queryClient } from "../../lib/query-client";
import { siteOrigin } from "../../lib/ssr";
import { siteHead } from "../site/head";
import { ensureSiteOrNull, loadSite, type SiteResult } from "../site/queries";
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

export type AnswerRouteData =
  | { kind: "site"; site: NonNullable<SiteResult>; pathname: string }
  | { kind: "answer"; page: AnswerPage };

/**
 * An answer, or with a language its published translation (PRD 60): drawn
 * from the published Answer system page (`answers/answer`, PRD 159 part A)
 * when live, falling back cleanly to `AnswerView` when unpublished. A 404
 * when no published answer (or translation) exists.
 */
export async function loadAnswer(
  slug: string,
  language: string | null = null,
  location?: { pathname: string; searchStr: string },
  preload = false,
): Promise<AnswerRouteData> {
  const pathname = location?.pathname ?? localisedAnswerPath(language, slug);
  const site = await ensureSiteOrNull(pathname, preload).catch(() => null);
  if (site?.answer) {
    const drawn = preload
      ? site
      : await loadSite(pathname, location?.searchStr ?? "");
    if (drawn?.answer) return { kind: "site", site: drawn, pathname };
  }
  const page = await loadAnswers(
    preload
      ? preloadAnswer(slug, language)
      : queryClient.ensureQueryData(answerOptions(slug, language)),
    language,
    answerPath(slug),
  );
  return { kind: "answer", page };
}
export function answerHead(data?: AnswerRouteData) {
  if (!data) return {};
  if (data.kind === "site") return siteHead(data.site, data.pathname);
  const { page } = data;
  const origin = siteOrigin();
  const { answer } = page;
  return answersHead({
    origin,
    path: page.path ?? answerPath(answer.slug),
    // Every language the answer is published in (PRD 60).
    alternates: hreflangLinks(page.alternates ?? []),
    locale: page.language ? ogLocale(page.language) : undefined,
    title: answer.question,
    description: snippetOf(answer.shortAnswer),
    type: "article",
    structuredData: answerStructuredData(origin, page),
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
