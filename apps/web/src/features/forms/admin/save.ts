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

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    if (flying.current) return flying.current.then(() => flush());
    const patch = queued.current;
    if (!patch) return Promise.resolve();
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
          return;
        }
        // A taken slug drops just the slug; anything else keeps the change
        // to try again.
        const { slug: _slug, ...rest } = patch;
        const keep =
          reason instanceof ApiError && reason.status === 409 ? rest : patch;
        queued.current = { ...keep, ...queued.current };
        setState("failed");
      });
    flying.current = request;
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
