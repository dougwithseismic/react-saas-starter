/*
 * The term editor's save loop (PRD 96), as the answer editor's: a draft
 * saves itself a moment after each change; a published term is live, so
 * its edits wait for Update (or ⌘S) and the page warns before leaving.
 * Every save sends the updatedAt it last saw, so an agent's redraft (or a
 * second tab) isn't overwritten: the server answers CONFLICT instead.
 */
import {
  type AdminGlossaryTerm,
  type AnswerSource,
  adminGlossaryTermSchema,
  type GlossaryUpdate,
  glossaryUpdateSchema,
  type NextStep,
} from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { filledSources } from "../../answers/admin/draft";
import type { SaveState } from "../../editor/autosave";
import { adminTermOptions, glossaryAdminKey, termPath } from "./queries";

export type TermDraft = {
  name: string;
  slug: string;
  aliases: string[];
  shortDefinition: string;
  body: string;
  autoLink: boolean;
  authorId: string | null;
  topicIds: string[];
  relatedTermIds: string[];
  relatedAnswerIds: string[];
  nextStep: NextStep | null;
  sources: AnswerSource[];
  linkSkips: string[];
};

export const termDraftOf = (term: AdminGlossaryTerm): TermDraft => ({
  name: term.name,
  slug: term.slug,
  aliases: term.aliases,
  shortDefinition: term.shortDefinition,
  body: term.body,
  autoLink: term.autoLink,
  authorId: term.authorId,
  topicIds: term.topicIds,
  relatedTermIds: term.relatedTermIds,
  relatedAnswerIds: term.relatedAnswerIds,
  nextStep: term.nextStep,
  sources: term.sources,
  linkSkips: term.linkSkips,
});

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Only the fields that changed, so a save never overwrites the rest. */
function changes(draft: TermDraft, saved: TermDraft): GlossaryUpdate {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(draft) as (keyof TermDraft)[])
    if (!same(draft[key], saved[key]))
      out[key] =
        key === "sources"
          ? filledSources(draft.sources)
          : key === "aliases"
            ? draft.aliases.map((alias) => alias.trim()).filter(Boolean)
            : draft[key];
  return out as GlossaryUpdate;
}

// The server's refusals of a name, alias or address another term has: the
// writer changes it and goes on, unlike an edit made elsewhere meanwhile.
const takenCodes: ReadonlySet<string> = new Set(["NAME_TAKEN", "SLUG_TAKEN"]);

export function useTermDraft(term: AdminGlossaryTerm) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => termDraftOf(term));
  const [saved, setSaved] = useState(() => termDraftOf(term));
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [conflict, setConflict] = useState(false);
  const latest = useRef(draft);
  latest.current = draft;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const base = useRef(term.updatedAt);
  const inflight = useRef<Promise<AdminGlossaryTerm | null> | null>(null);
  const dirty = !same(draft, saved);
  const live = term.status === "published";

  const adopt = useCallback((result: AdminGlossaryTerm) => {
    base.current = result.updatedAt;
  }, []);
  const version = useCallback(() => base.current, []);

  const save = useCallback(async (): Promise<AdminGlossaryTerm | null> => {
    if (inflight.current) await inflight.current.catch(() => null);
    const snapshot = latest.current;
    const patch = changes(snapshot, savedRef.current);
    if (Object.keys(patch).length === 0) {
      setState("saved");
      return null;
    }
    const parsed = glossaryUpdateSchema.safeParse({
      ...patch,
      baseUpdatedAt: base.current,
    });
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Check the term";
      setError(message);
      setTaken(false);
      setState("error");
      throw new Error(message);
    }
    setState("saving");
    const request = post(
      termPath(term.id),
      adminGlossaryTermSchema,
      parsed.data,
      "PATCH",
    )
      .then((result) => {
        base.current = result.updatedAt;
        queryClient.setQueryData(adminTermOptions(term.id).queryKey, result);
        void queryClient.invalidateQueries({
          queryKey: glossaryAdminKey,
          predicate: (query) => query.queryKey[2] === "list",
        });
        setSaved(snapshot);
        savedRef.current = snapshot;
        setError(null);
        setTaken(false);
        setState(same(latest.current, snapshot) ? "saved" : "pending");
        return result;
      })
      .catch((cause: Error) => {
        const refused =
          cause instanceof ApiError && takenCodes.has(cause.code ?? "");
        if (cause instanceof ApiError && cause.status === 409 && !refused)
          setConflict(true);
        setTaken(refused);
        setError(cause.message);
        setState("error");
        throw cause;
      })
      .finally(() => {
        inflight.current = null;
      });
    inflight.current = request;
    return request;
  }, [term.id, queryClient]);

  // Drafts save a moment after typing stops; published terms wait.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a save changing `state` must not restart the timer
  useEffect(() => {
    if (!dirty) {
      // Back where it was saved: a refusal of the edits undone is moot.
      if (state === "pending" || (state === "error" && !conflict)) {
        setState("saved");
        setError(null);
        setTaken(false);
      }
      return;
    }
    if (state !== "error" && state !== "saving") setState("pending");
    if (live || conflict) return;
    const timer = setTimeout(() => void save().catch(() => undefined), 800);
    return () => clearTimeout(timer);
  }, [draft, dirty, live, conflict, save]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ⌘S / Ctrl+S saves now, whether the term is live or not.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save().catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  const update = useCallback(
    (patch: Partial<TermDraft>) => setDraft((prev) => ({ ...prev, ...patch })),
    [],
  );
  return {
    draft,
    update,
    dirty,
    live,
    state,
    error,
    /** The error is a name, alias or address another term has. */
    taken: state === "error" && taken,
    conflict,
    save,
    adopt,
    version,
  };
}
