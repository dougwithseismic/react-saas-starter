/*
 * Account emails' templates in the admin (PRD 116, part B): the list and
 * one kind with its default, what sends now and its history. Under the
 * admin key, so admin-wide invalidation refreshes them too.
 */
import {
  type EmailKind,
  emailTemplateDetailSchema,
  emailTemplateListSchema,
  emailTemplateVersionWordsSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { adminKey } from "../admin/queries";

export const emailTemplatesKey = [...adminKey, "email-templates"] as const;

export const emailTemplatesApi = "/api/admin/email/templates";
export const templateApi = (kind: EmailKind) =>
  `${emailTemplatesApi}/${encodeURIComponent(kind)}`;

export const emailTemplatesOptions = queryOptions({
  queryKey: emailTemplatesKey,
  queryFn: ({ signal }) =>
    api(emailTemplatesApi, emailTemplateListSchema, signal),
});

export const emailTemplateOptions = (kind: EmailKind) =>
  queryOptions({
    queryKey: [...emailTemplatesKey, kind],
    queryFn: ({ signal }) =>
      api(templateApi(kind), emailTemplateDetailSchema, signal),
  });

/** One saved version's words, read when it's loaded into the editor. */
export const emailTemplateVersionOptions = (kind: EmailKind, version: number) =>
  queryOptions({
    queryKey: [...emailTemplatesKey, kind, "version", version],
    queryFn: ({ signal }) =>
      api(
        `${templateApi(kind)}/versions/${version}`,
        emailTemplateVersionWordsSchema,
        signal,
      ),
    staleTime: Number.POSITIVE_INFINITY,
  });
