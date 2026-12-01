/*
 * The answer editor's save loop. A draft answer saves itself a moment after
 * each change, like the page editor; a published answer is live, so its
 * edits wait for Update (or ⌘S) and the page warns before leaving.
 *
 * Every save sends the updatedAt it last saw. When the answer changed
 * elsewhere meanwhile (an agent redrafted it, PRD 59), the server answers
 * CONFLICT and the editor stops saving until it's reloaded.
 */
import {
  type AdminAnswer,
  type AnswerSource,
  type AnswerUpdate,
  adminAnswerSchema,
  answerUpdateSchema,
  type NextStep,
} from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import type { SaveState } from "../../editor/autosave";
import { adminAnswerOptions, answersAdminKey } from "./queries";

export type AnswerDraft = {
  question: string;
  slug: string;
  shortAnswer: string;
  body: string;
  authorId: string | null;
  topicIds: string[];
  nextStep: NextStep | null;
  sources: AnswerSource[];
  // The glossary (PRD 96): term links in the explanation, and the terms not.
  termLinks: boolean;
  termLinkSkips: string[];
};

export const draftOf = (answer: AdminAnswer): AnswerDraft => ({
  question: answer.question,
  slug: answer.slug,
  shortAnswer: answer.shortAnswer,
  body: answer.body,
  authorId: answer.authorId,
  topicIds: answer.topicIds,
  nextStep: answer.nextStep,
  sources: answer.sources,
  termLinks: answer.termLinks,
  termLinkSkips: answer.termLinkSkips,
});

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** A source row left blank while it's being added isn't saved. */
export const filledSources = (sources: AnswerSource[]) =>
  sources.filter((source) => source.title.trim() || source.url.trim());

/** Only the fields that changed, so a save never overwrites the rest. */
function changes(draft: AnswerDraft, saved: AnswerDraft): AnswerUpdate {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(draft) as (keyof AnswerDraft)[])
    if (!same(draft[key], saved[key]))
      out[key] = key === "sources" ? filledSources(draft.sources) : draft[key];
  return out as AnswerUpdate;
}

export function useAnswerDraft(answer: AdminAnswer) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => draftOf(answer));
  const [saved, setSaved] = useState(() => draftOf(answer));
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const latest = useRef(draft);
  latest.current = draft;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  // The version this editor last saw: what it opened, saved or published.
  const base = useRef(answer.updatedAt);
  const inflight = useRef<Promise<AdminAnswer | null> | null>(null);
  const dirty = !same(draft, saved);
  const live = answer.status === "published";

  /** Take a result the editor caused (publish, unpublish) as the new base. */
  const adopt = useCallback((result: AdminAnswer) => {
    base.current = result.updatedAt;
  }, []);
  /** The version on screen, which publishing checks hasn't moved. */
  const version = useCallback(() => base.current, []);

  const save = useCallback(async (): Promise<AdminAnswer | null> => {
    if (inflight.current) await inflight.current.catch(() => null);
    const snapshot = latest.current;
    const patch = changes(snapshot, savedRef.current);
    if (Object.keys(patch).length === 0) {
      setState("saved");
      return null;
    }
    const parsed = answerUpdateSchema.safeParse({
      ...patch,
      baseUpdatedAt: base.current,
    });
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Check the answer";
      setError(message);
      setState("error");
      // Callers that act on the saved answer (publish) must not go ahead.
      throw new Error(message);
    }
    setState("saving");
    const request = post(
      `/api/admin/answers/${encodeURIComponent(answer.id)}`,
      adminAnswerSchema,
      parsed.data,
      "PATCH",
    )
      .then((result) => {
        base.current = result.updatedAt;
        queryClient.setQueryData(
          adminAnswerOptions(answer.id).queryKey,
          result,
        );
        void queryClient.invalidateQueries({
          queryKey: answersAdminKey,
          predicate: (query) => query.queryKey[2] === "list",
        });
        setSaved(snapshot);
        savedRef.current = snapshot;
        setError(null);
        setState(same(latest.current, snapshot) ? "saved" : "pending");
        return result;
      })
      .catch((cause: Error) => {
        if (cause instanceof ApiError && cause.status === 409)
          setConflict(true);
        setError(cause.message);
        setState("error");
        throw cause;
      })
      .finally(() => {
        inflight.current = null;
      });
    inflight.current = request;
    return request;
  }, [answer.id, queryClient]);

  // Drafts save a moment after typing stops; published answers wait.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a save changing `state` must not restart the timer
  useEffect(() => {
    if (!dirty) {
      if (state === "pending") setState("saved");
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

  // ⌘S / Ctrl+S saves now, whether the answer is live or not.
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
    (patch: Partial<AnswerDraft>) =>
      setDraft((prev) => ({ ...prev, ...patch })),
    [],
  );
  return {
    draft,
    update,
    dirty,
    live,
    state,
    error,
    conflict,
    save,
    adopt,
    version,
  };
}
