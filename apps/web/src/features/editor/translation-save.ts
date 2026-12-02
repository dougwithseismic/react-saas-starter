/*
 * Saving a translation's draft from the editor (PRD 54). Each save is
 * remembered, so a newer draft written elsewhere (an agent's
 * save_page_translation) can be told apart from this tab's own.
 */
import { type PageTranslation, pageTranslationSchema } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { post } from "../../lib/api";
import {
  adminKey,
  translationOptions,
  translationPath,
} from "../admin/queries";

// The newest draft this tab has loaded or written, per translation.
const known = new Map<string, number>();
const id = (pageId: string, language: string) => `${pageId}:${language}`;

/** Notes a draft version this tab has on its canvas. */
export function knowDraft(pageId: string, language: string, updatedAt: string) {
  const at = new Date(updatedAt).getTime();
  known.set(
    id(pageId, language),
    Math.max(at, known.get(id(pageId, language)) ?? 0),
  );
}

/**
 * The newest draft this tab has loaded or written, as its autosave's
 * `baseUpdatedAt`: a draft saved elsewhere since is refused with CONFLICT.
 */
export function heldDraft(pageId: string, language: string) {
  const at = known.get(id(pageId, language));
  return at === undefined ? undefined : new Date(at).toISOString();
}

/** Whether a fetched draft is newer than anything this tab wrote or loaded. */
export function isNewerDraft(
  pageId: string,
  language: string,
  updatedAt: string,
) {
  return new Date(updatedAt).getTime() > (known.get(id(pageId, language)) ?? 0);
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
    const store = (saved: PageTranslation) => {
      knowDraft(pageId, language, saved.updatedAt);
      queryClient.setQueryData(
        translationOptions(pageId, language).queryKey,
        saved,
      );
      return saved;
    };
    return {
      /**
       * Saves part of the draft: its content, title or description. With
       * `checked`, only over the draft this tab holds (the canvas's
       * autosave), as a page's autosave saves.
       */
      save: async (input: TranslationChange, { checked = false } = {}) =>
        store(
          await post(
            translationPath(pageId, language),
            pageTranslationSchema,
            {
              ...input,
              ...(checked
                ? { baseUpdatedAt: heldDraft(pageId, language) }
                : {}),
            },
            "PATCH",
          ),
        ),
      /** Publishes the draft as it is. */
      publish: async () => {
        const saved = store(
          await post(
            `${translationPath(pageId, language)}/publish`,
            pageTranslationSchema,
          ),
        );
        void queryClient.invalidateQueries({ queryKey: adminKey });
        return saved;
      },
    };
  }, [pageId, language, queryClient]);
}
