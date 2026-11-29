/*
 * What forms read and send (PRD 73): the live definition a Form block shows,
 * the submit post, and the admin's builder, inbox and results. Browser
 * globals are read only in handlers and effects, never while rendering.
 */
import {
  type FormCreate,
  type FormSubmitInput,
  type FormUpdate,
  formClickIdKeys,
  formDetailSchema,
  formListSchema,
  formResultsSchema,
  formSubmitResultSchema,
  okSchema,
  publicFormSchema,
  type SubmissionBulk,
  type SubmissionListQuery,
  type SubmissionWrite,
  submissionListSchema,
  submissionSchema,
} from "@repo/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";

const formsKey = ["admin", "forms"] as const;
const path = (id: string) => `/api/admin/forms/${encodeURIComponent(id)}`;

/** The live form a block shows; prefetched with the page for the server render. */
export const publicFormOptions = (form: string) =>
  queryOptions({
    queryKey: ["public-form", form],
    queryFn: ({ signal }) =>
      api(`/api/forms/${encodeURIComponent(form)}`, publicFormSchema, signal),
    staleTime: 60_000,
    retry: false,
  });

export const formsOptions = queryOptions({
  queryKey: formsKey,
  queryFn: ({ signal }) => api("/api/admin/forms", formListSchema, signal),
});

/** Form names by id, for goals and labels that store a form's id. */
export function useFormNames(enabled = true): Record<string, string> {
  const forms = useQuery({ ...formsOptions, enabled });
  return useMemo(
    () =>
      Object.fromEntries(
        (forms.data?.forms ?? []).map((form) => [form.id, form.name]),
      ),
    [forms.data],
  );
}

export const formOptions = (id: string) =>
  queryOptions({
    queryKey: [...formsKey, id],
    queryFn: ({ signal }) => api(path(id), formDetailSchema, signal),
  });

const queryString = (query: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== "" && value !== null)
      params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
};

export const submissionsOptions = (id: string, query: SubmissionListQuery) =>
  queryOptions({
    queryKey: [...formsKey, id, "submissions", query],
    queryFn: ({ signal }) =>
      api(
        `${path(id)}/submissions${queryString(query)}`,
        submissionListSchema,
        signal,
      ),
    placeholderData: (previous) => previous,
  });

export const submissionOptions = (id: string, submissionId: string) =>
  queryOptions({
    queryKey: [...formsKey, id, "submission", submissionId],
    queryFn: ({ signal }) =>
      api(
        `${path(id)}/submissions/${encodeURIComponent(submissionId)}`,
        submissionSchema,
        signal,
      ),
  });

export const resultsOptions = (id: string, days: number) =>
  queryOptions({
    queryKey: [...formsKey, id, "results", days],
    queryFn: ({ signal }) =>
      api(`${path(id)}/results?days=${days}`, formResultsSchema, signal),
  });

export const formsQueryKey = formsKey;

export const createForm = (input: FormCreate) =>
  post("/api/admin/forms", formDetailSchema, input);
export const updateForm = (id: string, input: FormUpdate) =>
  post(path(id), formDetailSchema, input, "PATCH");
export const formAction = (
  id: string,
  action: "publish" | "close" | "reopen" | "duplicate",
) => post(`${path(id)}/${action}`, formDetailSchema);
export const deleteForm = (id: string) => remove(path(id), okSchema);
export const bulkSubmissions = (id: string, input: SubmissionBulk) =>
  post(
    `${path(id)}/submissions/bulk`,
    z.object({ updated: z.number() }),
    input,
  );
export const addSubmission = (id: string, input: SubmissionWrite) =>
  post(`${path(id)}/submissions`, submissionSchema, input);
export const editSubmission = (
  id: string,
  submissionId: string,
  input: SubmissionWrite,
) =>
  post(
    `${path(id)}/submissions/${submissionId}`,
    submissionSchema,
    input,
    "PATCH",
  );
export const exportUrl = (id: string, query: SubmissionListQuery) => {
  const { page: _page, pageSize: _size, ...rest } = query;
  return `${path(id)}/submissions/export${queryString(rest)}`;
};

export const submitForm = (form: string, input: FormSubmitInput) =>
  post(
    `/api/forms/${encodeURIComponent(form)}/submissions`,
    formSubmitResultSchema,
    input,
  );

/** The ids of the forms a page's Form blocks show, to prefetch with it. */
export function formIdsIn(content: unknown): string[] {
  if (!content || typeof content !== "object") return [];
  const ids = new Set<string>();
  for (const node of Object.values(content as Record<string, unknown>)) {
    const data = node as {
      type?: { resolvedName?: string };
      props?: { formId?: unknown };
    };
    if (
      data?.type?.resolvedName === "Form" &&
      typeof data.props?.formId === "string" &&
      data.props.formId
    )
      ids.add(data.props.formId);
  }
  return [...ids];
}

const clicksKey = "forms:clicks";

/**
 * Ad click ids (gclid, fbclid, msclkid) from the visit's landing address,
 * kept for the tab's session so a form three pages later still has them.
 */
export function clickIds(): Partial<
  Record<(typeof formClickIdKeys)[number], string>
> {
  try {
    const stored = sessionStorage.getItem(clicksKey);
    if (stored) return JSON.parse(stored);
    const params = new URLSearchParams(window.location.search);
    const found: Record<string, string> = {};
    for (const key of formClickIdKeys) {
      const value = params.get(key)?.slice(0, 300);
      if (value) found[key] = value;
    }
    sessionStorage.setItem(clicksKey, JSON.stringify(found));
    return found;
  } catch {
    return {};
  }
}
