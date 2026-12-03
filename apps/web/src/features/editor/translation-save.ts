/*
 * Saving a translation's draft from the editor (PRD 54). Each write is
 * checked against the draft this tab's canvas came from, so a newer draft
 * written elsewhere (an agent's save_page_translation) is never saved over
 * or published unseen: the write is refused and the editor offers it.
 */
import { type PageTranslation, pageTranslationSchema } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import {
  adminKey,
  translationOptions,
  translationPath,
} from "../admin/queries";

// The draft this tab's canvas came from, per translation: the one it
// loaded last, or a newer one its own checked writes made since.
const known = new Map<string, number>();
// Each translation's writes, one at a time, so each is checked against
// the draft the one before it made.
const turns = new Map<string, Promise<unknown>>();
const id = (pageId: string, language: string) => `${pageId}:${language}`;

/**
 * Notes the draft a save of this tab's made, which the server checked
 * against the one before: only ever newer than the one noted.
 */
export function knowDraft(pageId: string, language: string, updatedAt: string) {
  const at = new Date(updatedAt).getTime();
  known.set(
    id(pageId, language),
    Math.max(at, known.get(id(pageId, language)) ?? 0),
  );
}

/**
 * Notes the server's draft this tab's canvas loaded (first, or on a reload),
 * as it is: an older one than noted (a restore, or a clock that went back)
 * is what the canvas holds now, so the next save is checked against it.
 */
export function loadDraft(pageId: string, language: string, updatedAt: string) {
  known.set(id(pageId, language), new Date(updatedAt).getTime());
}

/**
 * The draft this tab's canvas came from, as its writes' `baseUpdatedAt`: a
 * draft saved elsewhere since is refused with CONFLICT.
 */
export function heldDraft(pageId: string, language: string) {
  const at = known.get(id(pageId, language));
  return at === undefined ? undefined : new Date(at).toISOString();
}

/** Whether a fetched draft is newer than the one on this tab's canvas. */
export function isNewerDraft(
  pageId: string,
  language: string,
  updatedAt: string,
) {
  return new Date(updatedAt).getTime() > (known.get(id(pageId, language)) ?? 0);
}

/** Runs `work` after the translation's writes already sent. */
function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const next = (turns.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(work);
  const settled = next.catch(() => undefined);
  turns.set(key, settled);
  void settled.then(() => {
    if (turns.get(key) === settled) turns.delete(key);
  });
  return next;
}

/** A change to a draft; the server checks it against the translation schema. */
export type TranslationChange = {
  title?: string;
  description?: string;
  content?: Record<string, unknown>;
};

export function useTranslationSave(pageId: string, language: string) {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const key = translationOptions(pageId, language).queryKey;
    // Refused because the draft changed elsewhere: the newer one is
    // fetched, and the editor offers it (or loads it, with nothing unsaved).
    const checked = async (write: () => Promise<PageTranslation>) => {
      try {
        return await inTurn(id(pageId, language), write);
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === "CONFLICT")
          void queryClient.invalidateQueries({ queryKey: key, exact: true });
        throw cause;
      }
    };
    return {
      /**
       * Saves part of the draft (its content, title or description), only
       * over the draft this tab holds, as a page's autosave saves. The
       * server checked that, so the saved draft is this canvas's now.
       */
      save: (input: TranslationChange) =>
        checked(async () => {
          const saved = await post(
            translationPath(pageId, language),
            pageTranslationSchema,
            { ...input, baseUpdatedAt: heldDraft(pageId, language) },
            "PATCH",
          );
          knowDraft(pageId, language, saved.updatedAt);
          queryClient.setQueryData(key, saved);
          return saved;
        }),
      /**
       * Publishes the draft this tab holds, refused if it changed since.
       * Not noted as this canvas's: a publish moves the draft on only when
       * it turns a deleted component's instance into layers, which the
       * canvas still has as the instance.
       */
      publish: async () => {
        const saved = await checked(() =>
          post(
            `${translationPath(pageId, language)}/publish`,
            pageTranslationSchema,
            { baseUpdatedAt: heldDraft(pageId, language) },
          ),
        );
        queryClient.setQueryData(key, saved);
        void queryClient.invalidateQueries({ queryKey: adminKey });
        return saved;
      },
    };
  }, [pageId, language, queryClient]);
}
