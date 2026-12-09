/*
 * Site styles in the browser (PRD 77, part B). The editor's Styles tab
 * edits the draft here: each change shows on the canvas at once, and is
 * saved a moment later, so dragging through a colour sends one request.
 *
 * Every save names the draft it was made on (`baseUpdatedAt`) and the next
 * builds on the version its answer gives, one at a time across the tab, so
 * the tab's own saves never refuse each other. One refused because someone
 * else changed the styles first stops saving and says so, and Reload
 * fetches their version to carry on from: nothing of theirs is written
 * over, and the tab stays as it was until then.
 */
import {
  type GoogleFontInput,
  type SiteStyles,
  type SiteStylesSave,
  type SiteStylesState,
  siteFontSchema,
  siteStylesStateSchema,
  siteStylesUsageSchema,
} from "@repo/contracts";
import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api, post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";

export const siteStylesKey = ["admin", "site", "styles"] as const;
export const siteStylesPath = "/api/admin/site/styles";

export const siteStylesOptions = queryOptions({
  queryKey: siteStylesKey,
  queryFn: ({ signal }) => api(siteStylesPath, siteStylesStateSchema, signal),
});

/**
 * Where the site's own colours are used, asked afresh each time: the
 * Styles tab checks before removing one.
 */
export const siteStylesUsageOptions = queryOptions({
  queryKey: ["admin", "site", "styles-usage"] as const,
  queryFn: ({ signal }) =>
    api(`${siteStylesPath}/usage`, siteStylesUsageSchema, signal),
  staleTime: 0,
});

/** How long the draft waits for more changes before it's saved. */
const saveDelay = 400;

export const stylesConflictMessage =
  "Someone else changed the site's styles. Reload to see their version.";

/**
 * What every editor of the draft in a tab shares (the Styles tab, the
 * design workspace's tokens): the version its saves build on (undefined
 * until the styles load), the save in flight, each editor's change waiting
 * to be saved, and whether someone else's save came first.
 */
type Saves = {
  base: string | null | undefined;
  flying: Promise<void> | null;
  waiting: Set<{ current: SiteStyles | null }>;
  conflict: boolean;
  listeners: Set<() => void>;
};
const shared = new WeakMap<QueryClient, Saves>();
function savesOf(client: QueryClient) {
  let saves = shared.get(client);
  if (!saves) {
    saves = {
      base: undefined,
      flying: null,
      waiting: new Set(),
      conflict: false,
      listeners: new Set(),
    };
    shared.set(client, saves);
  }
  return saves;
}
function setConflict(saves: Saves, conflict: boolean) {
  if (saves.conflict === conflict) return;
  saves.conflict = conflict;
  for (const listener of saves.listeners) listener();
}
/** Waits until no save is on its way. */
async function settled(saves: Saves) {
  while (saves.flying) await saves.flying;
}

/**
 * The draft styles and what changes them. `update` shows a change on the
 * canvas at once and saves it after a pause; publish and discard wait for
 * that save first.
 */
export function useSiteStylesDraft() {
  const client = useQueryClient();
  const saves = savesOf(client);
  const { data, error } = useQuery(siteStylesOptions);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<SiteStyles | null>(null);
  // Known to the tab's other editors of the draft, so none of them takes up
  // a version from the server while this one has a change waiting.
  useEffect(() => {
    saves.waiting.add(pending);
    return () => {
      saves.waiting.delete(pending);
    };
  }, [saves]);
  // Why the last save failed, until one succeeds: publish and discard stop.
  const failed = useRef<string | null>(null);
  const conflict = useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        saves.listeners.add(listener);
        return () => saves.listeners.delete(listener);
      },
      [saves],
    ),
    () => saves.conflict,
    () => false,
  );
  // Reloaded, here or by another editor of the draft: saving goes on.
  useEffect(() => {
    if (conflict || failed.current !== stylesConflictMessage) return;
    failed.current = null;
    setSaveError(null);
  }, [conflict]);

  // The version moves with the tab's own saves, from their answers. A
  // different one fetched from the server (a refetch, another tab) is shown
  // now, so with nothing waiting the next change builds on it; with a
  // change waiting, that save is refused rather than writing over it. An
  // older copy (a slow fetch) changes nothing.
  const version = data?.updatedAt;
  useEffect(() => {
    if (version === undefined) return;
    if (saves.base === undefined) {
      saves.base = version;
      return;
    }
    if (version === saves.base) return;
    if ([...saves.waiting].some((waiting) => waiting.current)) return;
    if (saves.flying || saves.conflict) return;
    if (version !== null && saves.base !== null && version < saves.base) return;
    saves.base = version;
  }, [version, saves]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    await settled(saves);
    const styles = pending.current;
    if (!styles || saves.conflict) return;
    pending.current = null;
    setSaving(true);
    const body: SiteStylesSave =
      saves.base === undefined
        ? styles
        : { ...styles, baseUpdatedAt: saves.base };
    const run: Promise<void> = post(
      siteStylesPath,
      siteStylesStateSchema,
      body,
      "PUT",
    )
      .then((saved) => {
        saves.base = saved.updatedAt;
        failed.current = null;
        setSaveError(null);
        // A later change keeps showing until it's saved too.
        if (!pending.current) client.setQueryData(siteStylesKey, saved);
      })
      .catch((reason: unknown) => {
        if (reason instanceof ApiError && reason.status === 409) {
          // Someone else's save came first: theirs stays, and nothing more
          // is sent until the admin reloads it.
          failed.current = stylesConflictMessage;
          setSaveError(stylesConflictMessage);
          setConflict(saves, true);
          return;
        }
        // Kept to try again with the next change, publish or discard.
        if (!pending.current) pending.current = styles;
        failed.current =
          reason instanceof Error ? reason.message : "The styles weren't saved";
        setSaveError(failed.current);
      })
      .finally(() => {
        setSaving(false);
        if (saves.flying === run) saves.flying = null;
      });
    saves.flying = run;
    await run;
  }, [client, saves]);

  const update = useCallback(
    (next: SiteStyles) => {
      client.setQueryData<SiteStylesState>(siteStylesKey, (state) =>
        state
          ? {
              ...state,
              draft: next,
              changed: JSON.stringify(next) !== JSON.stringify(state.published),
            }
          : state,
      );
      pending.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), saveDelay);
    },
    [client, flush],
  );

  // Leaving the editor saves what's waiting.
  useEffect(
    () => () => {
      if (pending.current) void flush();
    },
    [flush],
  );

  /** Saves what's waiting, or says why it couldn't. */
  const saved = useCallback(async () => {
    await flush();
    if (saves.conflict) throw new Error(stylesConflictMessage);
    if (failed.current) throw new Error(failed.current);
  }, [flush, saves]);

  /** What a publish, discard or reload brings back: the stored draft. */
  const settle = useCallback(
    (state: SiteStylesState) => {
      saves.base = state.updatedAt;
      client.setQueryData(siteStylesKey, state);
    },
    [client, saves],
  );

  const publish = useMutation({
    mutationFn: async () => {
      await saved();
      return post(`${siteStylesPath}/publish`, siteStylesStateSchema);
    },
    onSuccess: settle,
  });
  /** What's waiting is thrown away with the rest of the draft. */
  const forget = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    await settled(saves);
    pending.current = null;
    failed.current = null;
    setSaveError(null);
  }, [saves]);
  const discard = useMutation({
    mutationFn: async () => {
      await forget();
      return post(`${siteStylesPath}/discard`, siteStylesStateSchema);
    },
    onSuccess: (state) => {
      settle(state);
      setConflict(saves, false);
    },
  });
  /**
   * After a conflict: the stored draft, someone else's, to carry on from.
   * Changes made here since it was refused go.
   */
  const reload = useMutation({
    mutationFn: async () => {
      await forget();
      return client.fetchQuery({ ...siteStylesOptions, staleTime: 0 });
    },
    onSuccess: (state) => {
      settle(state);
      setConflict(saves, false);
    },
  });
  return {
    state: data,
    loadError: error,
    update,
    saving,
    saveError,
    conflict,
    reload,
    publish,
    discard,
  };
}

/** Copies a Google family into the library; the caller adds it to the draft. */
export const addGoogleFont = (input: GoogleFontInput) =>
  post("/api/admin/site/fonts/google", siteFontSchema, input);
