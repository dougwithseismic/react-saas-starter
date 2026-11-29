import {
  type AnswerListView,
  type AnswerStatus,
  adminAnswerListSchema,
  adminAnswerSchema,
  adminAuthorListSchema,
  adminTopicListSchema,
  answerTranslationListSchema,
  answerTranslationSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { adminKey } from "../../admin/queries";

// Under the admin key, so admin-wide invalidation refreshes these too.
export const answersAdminKey = [...adminKey, "answers"] as const;

export const adminAnswersOptions = (search: {
  q?: string;
  status?: AnswerStatus;
  show?: AnswerListView;
}) =>
  queryOptions({
    queryKey: [
      ...answersAdminKey,
      "list",
      search.q ?? "",
      search.status ?? "",
      search.show ?? "",
    ],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.q) params.set("q", search.q);
      if (search.status) params.set("status", search.status);
      if (search.show) params.set("show", search.show);
      const query = params.size ? `?${params}` : "";
      return api(`/api/admin/answers${query}`, adminAnswerListSchema, signal);
    },
    placeholderData: keepPreviousData,
  });

export const adminAnswerOptions = (id: string) =>
  queryOptions({
    queryKey: [...answersAdminKey, "answer", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/answers/${encodeURIComponent(id)}`,
        adminAnswerSchema,
        signal,
      ),
  });

export const adminAuthorsOptions = queryOptions({
  queryKey: [...answersAdminKey, "authors"],
  queryFn: ({ signal }) =>
    api("/api/admin/authors", adminAuthorListSchema, signal),
});

export const adminTopicsOptions = queryOptions({
  queryKey: [...answersAdminKey, "topics"],
  queryFn: ({ signal }) =>
    api("/api/admin/topics", adminTopicListSchema, signal),
});

/* Translations (PRD 60) ------------------------------------------------ */

export const answerTranslationsPath = (answerId: string) =>
  `/api/admin/answers/${encodeURIComponent(answerId)}/translations`;
export const answerTranslationPath = (answerId: string, language: string) =>
  `${answerTranslationsPath(answerId)}/${encodeURIComponent(language)}`;

export const answerTranslationsOptions = (answerId: string) =>
  queryOptions({
    queryKey: [...answersAdminKey, "translations", answerId],
    queryFn: ({ signal }) =>
      api(
        answerTranslationsPath(answerId),
        answerTranslationListSchema,
        signal,
      ),
  });

export const answerTranslationOptions = (answerId: string, language: string) =>
  queryOptions({
    queryKey: [...answersAdminKey, "translations", answerId, language],
    queryFn: ({ signal }) =>
      api(
        answerTranslationPath(answerId, language),
        answerTranslationSchema,
        signal,
      ),
  });
