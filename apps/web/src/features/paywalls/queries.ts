/*
 * Members-only content in the admin panel (PRD 94): the paywalls, what's
 * locked, a paywall's results, Admin → Paywalls' overview (part B), and
 * setting a page's, a folder's or an answer's access, the free reads a
 * month and the site's default paywall. Access takes effect at once, so
 * every change refreshes the pages list and the overlays list with it.
 */
import {
  type AnalyticsWindow,
  type AnswerAccess,
  answerAccessInputSchema,
  defaultPaywallInputSchema,
  folderAccessInputSchema,
  lockedPageListSchema,
  type MeterSettings,
  meterSettingsSchema,
  type PageAccessSetting,
  type PageUnlockInput,
  type PaywallSummary,
  pageAccessStateSchema,
  pageUnlockSavedSchema,
  pageUnlockStateSchema,
  paywallListSchema,
  paywallOverviewSchema,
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
import { refreshStore } from "../store/queries";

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

/**
 * Admin → Paywalls (part B): everything locked with its lead-ins, the free
 * reads a month and their use, and what paywalls earned in 30 days.
 */
export const paywallOverviewOptions = queryOptions({
  queryKey: [...paywallsKey, "overview"],
  queryFn: ({ signal }) =>
    api("/api/admin/paywalls/overview", paywallOverviewSchema, signal),
});

/**
 * The free reads a month on their own (part B), for the access dialogs'
 * words: much less than the overview.
 */
export const meterSettingsOptions = queryOptions({
  queryKey: [...paywallsKey, "meter"],
  queryFn: ({ signal }) =>
    api("/api/admin/paywalls/meter", meterSettingsSchema, signal),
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

/**
 * What a change to access refreshes: the pages, the paywalls, the
 * overlays and the answers.
 */
function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: pagesKey }),
      queryClient.invalidateQueries({ queryKey: paywallsKey }),
      queryClient.invalidateQueries({ queryKey: [...adminKey, "overlays"] }),
      queryClient.invalidateQueries({ queryKey: [...adminKey, "answers"] }),
    ]);
}

/** Sets who can read an answer's explanation, or opens it with null. */
export function useSetAnswerAccess(answerId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (access: AnswerAccess | null) =>
      post(
        `/api/admin/answers/${encodeURIComponent(answerId)}/access`,
        answerAccessInputSchema,
        { access },
        "PUT",
      ),
    onSuccess: () => void refresh(),
  });
}

/** Sets the free reads a month (0 turns them off). */
export function useSetMeter() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (settings: MeterSettings) =>
      post("/api/admin/paywalls/meter", meterSettingsSchema, settings, "PUT"),
    onSuccess: () => void refresh(),
  });
}

/** Sets a page's access, or with null makes it follow its folder again. */
export function useSetPageAccess(pageId: string) {
  const refresh = useRefresh();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (access: PageAccessSetting | null) =>
      post(
        `/api/admin/pages/${encodeURIComponent(pageId)}/access`,
        pageAccessStateSchema,
        { access },
        "PUT",
      ),
    onSuccess: () => {
      void refresh();
      // A lock that stops naming the page's own product (part C) takes it
      // off sale: only a page with one changes the store.
      if (queryClient.getQueryData(pageUnlockOptions(pageId).queryKey)?.unlock)
        refreshStore();
    },
  });
}

/**
 * "Unlock this page" (part C): the page's own store product, whether the
 * page is sold now, how many bought it, and the store's currency.
 */
export const pageUnlockOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...paywallsKey, "unlock", pageId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/pages/${encodeURIComponent(pageId)}/unlock`,
        pageUnlockStateSchema,
        signal,
      ),
  });

/**
 * Sells a page once at a price and locks it to its buyers, at once. The
 * store's products change with it.
 */
export function useSetPageUnlock(pageId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: PageUnlockInput) =>
      post(
        `/api/admin/pages/${encodeURIComponent(pageId)}/unlock`,
        pageUnlockSavedSchema,
        input,
        "PUT",
      ),
    onSuccess: () => {
      void refresh();
      refreshStore();
    },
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
