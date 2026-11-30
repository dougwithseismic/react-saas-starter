/*
 * Saving a form as it's edited: changes queue and go in one request after a
 * short pause, one request at a time, each based on the version the last
 * one returned. A save that lost a race with someone else stops and says so
 * instead of overwriting their work, and so does a newer version arriving
 * from anywhere but this tab (a refetch after an agent or another tab
 * saved): the builder holds an older copy, and saving it would undo theirs.
 */
import type { FormDetail, FormUpdate } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { formOptions, formsQueryKey, updateForm } from "../api";

export type SaveState = "saved" | "waiting" | "saving" | "failed" | "conflict";

const conflict = "Someone else changed this form. Reload to see their version.";

// The versions this tab wrote, per form: its saves, publishes, closes,
// reopens and renames. Saves build only on these.
const written = new Map<string, Set<string>>();

/** Notes a version this tab wrote, before it reaches the cache. */
export function wroteVersion(form: Pick<FormDetail, "id" | "updatedAt">) {
  const versions = written.get(form.id) ?? new Set<string>();
  versions.add(form.updatedAt);
  // Only the latest few matter.
  const oldest = versions.values().next().value;
  if (versions.size > 50 && oldest) versions.delete(oldest);
  written.set(form.id, versions);
}

export function useFormSave(form: FormDetail) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const base = useRef(form.updatedAt);
  const queued = useRef<FormUpdate | null>(null);
  const flying = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Once someone else's version is known, nothing more is sent.
  const stopped = useRef(false);
  const id = form.id;

  const stop = useCallback((message: string) => {
    clearTimeout(timer.current);
    queued.current = null;
    stopped.current = true;
    setError(message);
    setState("conflict");
  }, []);

  // The version saves build on moves only with this tab's own writes. One
  // from anywhere else means the builder is behind: its next save would
  // overwrite that work, so it stops here and offers a reload. (ISO times
  // sort as text; an older copy from a slow refetch changes nothing.)
  useEffect(() => {
    const version = form.updatedAt;
    if (version <= base.current) return;
    if (written.get(id)?.has(version)) {
      if (!flying.current) base.current = version;
      return;
    }
    stop(conflict);
  }, [form.updatedAt, id, stop]);

  /** Sends what's waiting; says whether everything is saved now. */
  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    if (flying.current) return flying.current.then(() => flush());
    if (stopped.current) return Promise.resolve(false);
    const patch = queued.current;
    if (!patch) return Promise.resolve(true);
    queued.current = null;
    setState("saving");
    const request = updateForm(id, { ...patch, updatedAt: base.current })
      .then((saved) => {
        base.current = saved.updatedAt;
        wroteVersion(saved);
        queryClient.setQueryData(formOptions(id).queryKey, saved);
        void queryClient.invalidateQueries({
          queryKey: formsQueryKey,
          exact: true,
        });
        setError(null);
        flying.current = null;
        if (queued.current) return flush();
        setState("saved");
        return true;
      })
      .catch((reason: unknown) => {
        flying.current = null;
        const message =
          reason instanceof Error ? reason.message : "The change wasn't saved.";
        setError(message);
        if (
          reason instanceof ApiError &&
          reason.status === 409 &&
          message.startsWith("Someone else")
        ) {
          stop(message);
          return false;
        }
        // A taken slug drops just the slug, and refused screens or a
        // refused layout (checked in the browser first, so rare) just
        // those: sent again they'd fail again, and hold up every later
        // change. Anything else keeps the change to try again.
        const { slug: _slug, ...withoutSlug } = patch;
        const { screens: _screens, layout: _layout, ...withoutScreens } = patch;
        const status = reason instanceof ApiError ? reason.status : 0;
        const keep =
          status === 409
            ? withoutSlug
            : status === 400
              ? withoutScreens
              : patch;
        const next = { ...keep, ...queued.current };
        queued.current = Object.keys(next).length ? next : null;
        setState("failed");
        return false;
      });
    flying.current = request.then(() => undefined);
    return request;
  }, [id, queryClient, stop]);

  const save = useCallback(
    (patch: FormUpdate, delay = 600) => {
      if (stopped.current) return;
      queued.current = { ...queued.current, ...patch };
      setState("waiting");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
    },
    [flush],
  );

  /**
   * A publish, close or reopen from this tab, in turn with the saves: it
   * waits for those before it, and those after build on what it returns.
   * Publishing needs everything saved first; says whether it ran.
   */
  const run = useCallback(
    async (
      action: () => Promise<FormDetail>,
      { needsSaved = false } = {},
    ): Promise<boolean> => {
      const saved = await flush();
      if (needsSaved && !saved) return false;
      const done = action().then(
        (result) => {
          wroteVersion(result);
          base.current = result.updatedAt;
          return true;
        },
        () => false,
      );
      flying.current = done.then(() => {
        flying.current = null;
      });
      return done;
    },
    [flush],
  );

  // Leaving with a change still waiting asks first.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queued.current || flying.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      clearTimeout(timer.current);
    };
  }, []);

  // Sends anything waiting when the page closes inside the app.
  useEffect(() => () => void flush(), [flush]);

  return { save, flush, run, state, error };
}
