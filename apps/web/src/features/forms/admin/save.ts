/*
 * Saving a form as it's edited: changes queue and go in one request after a
 * short pause, one request at a time, each based on the version the last
 * one returned. A save that lost a race with someone else stops and says so
 * instead of overwriting their work.
 */
import type { FormDetail, FormUpdate } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { formOptions, formsQueryKey, updateForm } from "../api";

export type SaveState = "saved" | "waiting" | "saving" | "failed" | "conflict";

export function useFormSave(form: FormDetail) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const base = useRef(form.updatedAt);
  const queued = useRef<FormUpdate | null>(null);
  const flying = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = form.id;

  // Publishing, closing and the like move the version on too.
  useEffect(() => {
    if (!flying.current && !queued.current) base.current = form.updatedAt;
  }, [form.updatedAt]);

  /** Sends what's waiting; says whether everything is saved now. */
  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    if (flying.current) return flying.current.then(() => flush());
    const patch = queued.current;
    if (!patch) return Promise.resolve(true);
    queued.current = null;
    setState("saving");
    const request = updateForm(id, { ...patch, updatedAt: base.current })
      .then((saved) => {
        base.current = saved.updatedAt;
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
          queued.current = null;
          setState("conflict");
          return false;
        }
        // A taken slug drops just the slug, and refused screens (checked in
        // the browser first, so rare) just the screens: sent again they'd
        // fail again, and hold up every later change. Anything else keeps
        // the change to try again.
        const { slug: _slug, ...withoutSlug } = patch;
        const { screens: _screens, ...withoutScreens } = patch;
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
  }, [id, queryClient]);

  const save = useCallback(
    (patch: FormUpdate, delay = 600) => {
      queued.current = { ...queued.current, ...patch };
      setState((current) => (current === "conflict" ? current : "waiting"));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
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

  return { save, flush, state, error };
}
