import { languageTag } from "@repo/contracts";
import { useEffect } from "react";

// `<html lang>` as the template has it, read once before a page first
// changes it (a server-rendered translation keeps it in data-template-lang).
let templateLang: string | undefined;

/**
 * Sets `<html lang>` to the page's language (PRD 54, PRD 60) for the
 * browser and screen readers; leaving the page puts the template's back.
 */
export function useDocumentLanguage(language: string | null | undefined) {
  useEffect(() => {
    if (!language) return;
    const root = document.documentElement;
    templateLang ??= root.dataset.templateLang ?? root.lang;
    root.lang = languageTag(language);
    return () => {
      // The app's own pages go back to the template's language.
      root.lang = templateLang ?? "";
    };
  }, [language]);
}
