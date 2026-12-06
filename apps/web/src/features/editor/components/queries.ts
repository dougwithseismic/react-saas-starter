/*
 * Reusable components (PRD 78) for the page editor: the list (every
 * component's draft and where it's used), one component (as Explore's view
 * and frames draw it, PRD 109), its versions, and the writes. A write puts the saved component in the cache, so the page's
 * instances and the Insert panel show it at once.
 */
import {
  type ComponentCreate,
  type ComponentList,
  type ComponentUpdate,
  componentDeletedSchema,
  componentListSchema,
  componentVersionListSchema,
  componentVersionSchema,
  nothingElsewhere,
  restoredComponentSchema,
  type SiteComponent,
  siteComponentSchema,
} from "@repo/contracts";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { api, post, remove } from "../../../lib/api";
import { adminKey, pagesKey } from "../../admin/queries";
import { experimentsKey } from "../../experiments/queries";
import { formsQueryKey } from "../../forms/api";
import { mediaKey } from "../../media/queries";
import { noteRestoredMedia } from "../../media/restored";

export const componentsKey = [...adminKey, "components"] as const;
const path = (id: string) => `/api/admin/components/${encodeURIComponent(id)}`;

export const componentsOptions = queryOptions({
  queryKey: componentsKey,
  queryFn: ({ signal }) =>
    api("/api/admin/components", componentListSchema, signal),
});

/** One component's draft. */
export const componentOptions = (id: string) =>
  queryOptions({
    queryKey: [...componentsKey, "one", id],
    queryFn: ({ signal }) => api(path(id), siteComponentSchema, signal),
  });

export const componentVersionsOptions = (id: string) =>
  queryOptions({
    queryKey: [...componentsKey, id, "versions"],
    queryFn: ({ signal }) =>
      api(`${path(id)}/versions`, componentVersionListSchema, signal),
  });

export const componentVersionOptions = (id: string, versionId: string) =>
  queryOptions({
    queryKey: [...componentsKey, id, "versions", versionId],
    queryFn: ({ signal }) =>
      api(
        `${path(id)}/versions/${encodeURIComponent(versionId)}`,
        componentVersionSchema,
        signal,
      ),
    staleTime: Number.POSITIVE_INFINITY,
  });

/**
 * The saved component, in its own query and in the list (keeping where
 * it's used, and the components it's inside, as of the list's last read).
 */
export function keepComponent(queryClient: QueryClient, saved: SiteComponent) {
  queryClient.setQueryData(componentOptions(saved.id).queryKey, saved);
  queryClient.setQueryData<ComponentList>(componentsKey, (list) => {
    if (!list) return list;
    const found = list.components.some((each) => each.id === saved.id);
    return {
      components: found
        ? list.components.map((each) =>
            each.id === saved.id
              ? {
                  ...saved,
                  usage: each.usage,
                  elsewhere: each.elsewhere,
                  inside: each.inside,
                }
              : each,
          )
        : [
            ...list.components,
            { ...saved, usage: [], elsewhere: nothingElsewhere, inside: [] },
          ].sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

export async function createComponent(
  queryClient: QueryClient,
  input: ComponentCreate,
) {
  const saved = await post("/api/admin/components", siteComponentSchema, input);
  keepComponent(queryClient, saved);
  return saved;
}

export async function updateComponent(
  queryClient: QueryClient,
  id: string,
  change: ComponentUpdate,
) {
  const saved = await post(path(id), siteComponentSchema, change, "PATCH");
  keepComponent(queryClient, saved);
  return saved;
}

/**
 * Publishes the draft (with the draft variants named, and the draft forms
 * its layers show); live pages change.
 */
export async function publishComponent(
  queryClient: QueryClient,
  id: string,
  variants: string[],
  forms: string[] = [],
) {
  const saved = await post(`${path(id)}/publish`, siteComponentSchema, {
    ...(variants.length ? { variants } : {}),
    ...(forms.length ? { forms } : {}),
  });
  keepComponent(queryClient, saved);
  void queryClient.invalidateQueries({ queryKey: componentsKey });
  if (forms.length)
    void queryClient.invalidateQueries({ queryKey: formsQueryKey });
  return saved;
}

/**
 * Detach all and delete: every page, split test, audience and template
 * that used it changes.
 */
export async function deleteComponent(queryClient: QueryClient, id: string) {
  const deleted = await remove(path(id), componentDeletedSchema);
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: componentsKey }),
    queryClient.invalidateQueries({ queryKey: pagesKey }),
    queryClient.invalidateQueries({ queryKey: experimentsKey }),
  ]);
  return deleted;
}

export async function restoreComponentVersion(
  queryClient: QueryClient,
  id: string,
  versionId: string,
) {
  // The component, and what became of the version's files (PRD 131):
  // replaced since, back from the bin, or deleted and missing.
  const { media, ...saved } = await post(
    `${path(id)}/versions/${encodeURIComponent(versionId)}/restore`,
    restoredComponentSchema,
  );
  keepComponent(queryClient, saved);
  noteRestoredMedia(media);
  // A file that came back from the bin is in the library again.
  if (media?.unbinned.length)
    void queryClient.invalidateQueries({ queryKey: mediaKey });
  return saved;
}

export const componentPresencePath = (id: string) => `${path(id)}/presence`;
