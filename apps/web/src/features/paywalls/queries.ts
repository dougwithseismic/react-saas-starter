/*
 * Members-only content in the admin panel (PRD 94): the paywalls, what's
 * locked, a paywall's results, and setting a page's or a folder's access
 * and the site's default paywall. Access takes effect at once, so every
 * change refreshes the pages list and the overlays list with it.
 */
import {
  type AnalyticsWindow,
  defaultPaywallInputSchema,
  folderAccessInputSchema,
  lockedPageListSchema,
  type PageAccessSetting,
  type PaywallSummary,
  pageAccessStateSchema,
  paywallListSchema,
  paywallResultsSchema,
} from "@repo/contracts";
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api, post } from "../../lib/api";
import { adminKey, pagesKey } from "../admin/queries";

export const paywallsKey = [...adminKey, "paywalls"] as const;

/** Every paywall, with the default and its last 7 days. */
export const paywallsOptions = queryOptions({
  queryKey: paywallsKey,
  queryFn: ({ signal }) =>
    api("/api/admin/paywalls", paywallListSchema, signal),
});

/**
 * What visitors see instead of a draft paywall until it's published, as
 * the server picks it: the default when that's published, else the first
 * published paywall, else the plain members-only message.
 */
export function standInWords(
  paywalls: readonly PaywallSummary[],
  draft: string,
) {
  const live = paywalls.filter(
    (paywall) => paywall.status === "published" && paywall.id !== draft,
  );
  const shown = live.find((paywall) => paywall.isDefault) ?? live[0];
  return shown ? shown.title : "a plain members-only message";
}

/** The pages a lock decides, the folders that set access, and the default. */
export const lockedPagesOptions = queryOptions({
  queryKey: [...paywallsKey, "locked"],
  queryFn: ({ signal }) =>
    api("/api/admin/paywalls/locked", lockedPageListSchema, signal),
});

/** A paywall's results over a window. */
export const paywallResultsOptions = (id: string, days: AnalyticsWindow) =>
  queryOptions({
    queryKey: [...paywallsKey, id, "results", days],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/paywalls/${encodeURIComponent(id)}/results?days=${days}`,
        paywallResultsSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/** What a change to access refreshes: the pages, the paywalls, the overlays. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: pagesKey }),
      queryClient.invalidateQueries({ queryKey: paywallsKey }),
      queryClient.invalidateQueries({ queryKey: [...adminKey, "overlays"] }),
    ]);
}

/** Sets a page's access, or with null makes it follow its folder again. */
export function useSetPageAccess(pageId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (access: PageAccessSetting | null) =>
      post(
        `/api/admin/pages/${encodeURIComponent(pageId)}/access`,
        pageAccessStateSchema,
        { access },
        "PUT",
      ),
    onSuccess: () => void refresh(),
  });
}

/** Sets a folder's access, or removes it with null. */
export function useSetFolderAccess(folder: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (access: PageAccessSetting | null) =>
      post(
        "/api/admin/page-folders/access",
        folderAccessInputSchema,
        { folder, access },
        "PUT",
      ),
    onSuccess: () => void refresh(),
  });
}

/** Makes a paywall the site's default, or with null the first published. */
export function useSetDefaultPaywall() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (paywall: string | null) =>
      post(
        "/api/admin/paywalls/default",
        defaultPaywallInputSchema,
        { paywall },
        "PUT",
      ),
    onSuccess: () => void refresh(),
  });
}
