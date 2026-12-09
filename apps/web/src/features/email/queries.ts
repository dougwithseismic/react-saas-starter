/*
 * Emails in the admin: every email the product sends with a live render,
 * and the brand they're drawn in (PRD 145, part A); account emails'
 * templates, one kind with its default, what sends now and its history
 * (PRD 116, part B). Under the admin key, so admin-wide invalidation
 * refreshes them too.
 */
import {
  type EmailCatalogId,
  type EmailKind,
  emailCatalogSchema,
  emailDesignStateSchema,
  emailRenderedSchema,
  emailTemplateDetailSchema,
  emailTemplateLibrarySchema,
  emailTemplateListSchema,
  emailTemplateVersionWordsSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { adminKey } from "../admin/queries";
import { newsletterKey } from "../newsletter/queries";

export const emailKey = [...adminKey, "email"] as const;

export const emailCatalogApi = "/api/admin/email/catalog";
export const emailDesignApi = "/api/admin/email/design";

export const emailCatalogOptions = queryOptions({
  queryKey: [...emailKey, "catalog"],
  queryFn: ({ signal }) => api(emailCatalogApi, emailCatalogSchema, signal),
});

/** One email with sample values, in the saved design. */
export const emailCatalogPreviewOptions = (id: EmailCatalogId) =>
  queryOptions({
    queryKey: [...emailKey, "catalog", id, "preview"],
    queryFn: ({ signal }) =>
      api(
        `${emailCatalogApi}/${encodeURIComponent(id)}/preview`,
        emailRenderedSchema,
        signal,
      ),
    staleTime: 60_000,
  });

export const emailDesignOptions = queryOptions({
  queryKey: [...emailKey, "design"],
  queryFn: ({ signal }) => api(emailDesignApi, emailDesignStateSchema, signal),
});

/**
 * After the design changes, every render of an email in the saved design is
 * redrawn. The design's own previews carry theirs.
 */
export function refreshEmailRenders() {
  void queryClient.invalidateQueries({ queryKey: [...emailKey, "catalog"] });
  void queryClient.invalidateQueries({ queryKey: emailLibraryKey });
  void queryClient.invalidateQueries({ queryKey: emailTemplatesKey });
  void queryClient.invalidateQueries({
    queryKey: [...newsletterKey, "email-preview"],
  });
}

/*
 * Templates for posts and automation emails (PRD 145, part B): the
 * starting ones and those admins saved, each drawn as a post.
 */
export const emailLibraryKey = [...emailKey, "library"] as const;
export const emailLibraryApi = "/api/admin/email/library";
export const emailLibraryItemApi = (id: string) =>
  `${emailLibraryApi}/${encodeURIComponent(id)}`;

export const emailLibraryOptions = queryOptions({
  queryKey: emailLibraryKey,
  queryFn: ({ signal }) =>
    api(emailLibraryApi, emailTemplateLibrarySchema, signal),
});

/** A template drawn as a post in the brand: by a starter's key or a saved id. */
export const emailLibraryPreviewOptions = (id: string, updatedAt = "") =>
  queryOptions({
    queryKey: [...emailLibraryKey, id, "preview", updatedAt],
    queryFn: ({ signal }) =>
      api(`${emailLibraryItemApi(id)}/preview`, emailRenderedSchema, signal),
    staleTime: 60_000,
  });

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
