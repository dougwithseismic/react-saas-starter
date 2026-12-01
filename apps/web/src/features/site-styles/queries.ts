/*
 * Site styles in the browser (PRD 77, part B). The editor's Styles tab
 * edits the draft here: each change shows on the canvas at once, and is
 * saved a moment later, so dragging through a colour sends one request.
 */
import {
  type GoogleFontInput,
  type SiteStyles,
  type SiteStylesState,
  siteFontSchema,
  siteStylesStateSchema,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, post } from "../../lib/api";

export const siteStylesKey = ["admin", "site", "styles"] as const;
export const siteStylesPath = "/api/admin/site/styles";

export const siteStylesOptions = queryOptions({
  queryKey: siteStylesKey,
  queryFn: ({ signal }) => api(siteStylesPath, siteStylesStateSchema, signal),
});

/** How long the draft waits for more changes before it's saved. */
const saveDelay = 400;

/**
 * The draft styles and what changes them. `update` shows a change on the
 * canvas at once and saves it after a pause; publish and discard wait for
 * that save first.
 */
export function useSiteStylesDraft() {
  const client = useQueryClient();
  const { data, error } = useQuery(siteStylesOptions);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<SiteStyles | null>(null);
  const flushing = useRef<Promise<void> | null>(null);
  // Why the last save failed, until one succeeds: publish and discard stop.
  const failed = useRef<string | null>(null);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    await flushing.current;
    const styles = pending.current;
    if (!styles) return;
    pending.current = null;
    setSaving(true);
    const run = post(siteStylesPath, siteStylesStateSchema, styles, "PUT")
      .then((saved) => {
        failed.current = null;
        setSaveError(null);
        // A later change keeps showing until it's saved too.
        if (!pending.current) client.setQueryData(siteStylesKey, saved);
      })
      .catch((reason: unknown) => {
        // Kept to try again with the next change, publish or discard.
        if (!pending.current) pending.current = styles;
        failed.current =
          reason instanceof Error ? reason.message : "The styles weren't saved";
        setSaveError(failed.current);
      })
      .finally(() => setSaving(false));
    flushing.current = run;
    await run;
  }, [client]);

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
    if (failed.current) throw new Error(failed.current);
  }, [flush]);

  const publish = useMutation({
    mutationFn: async () => {
      await saved();
      return post(`${siteStylesPath}/publish`, siteStylesStateSchema);
    },
    onSuccess: (state) => client.setQueryData(siteStylesKey, state),
  });
  const discard = useMutation({
    // What's waiting is thrown away with the rest of the draft.
    mutationFn: async () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      await flushing.current;
      pending.current = null;
      failed.current = null;
      setSaveError(null);
      return post(`${siteStylesPath}/discard`, siteStylesStateSchema);
    },
    onSuccess: (state) => client.setQueryData(siteStylesKey, state),
  });
  return {
    state: data,
    loadError: error,
    update,
    saving,
    saveError,
    publish,
    discard,
  };
}

/** Copies a Google family into the library; the caller adds it to the draft. */
export const addGoogleFont = (input: GoogleFontInput) =>
  post("/api/admin/site/fonts/google", siteFontSchema, input);
