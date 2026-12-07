/*
 * The page editor for a content editor (PRD 83, part B): the words and
 * pictures of the layers there are, nothing else. Layers selects but never
 * moves, renames, hides or locks; the canvas selects but never drags; the
 * fields shown are the layer's content paths. The server holds every save
 * to the same allow-list (`contentEditorSaveIssue`), so these only spare the
 * person a refusal.
 */
import { createContext, useContext } from "react";

/** Whether the editor is in content mode. */
export const ContentOnlyContext = createContext(false);

export const useContentOnly = () => useContext(ContentOnlyContext);

/**
 * The editor's shortcuts that change a page's structure or styles, which a
 * content editor's keys leave alone.
 */
export const structuralShortcuts: ReadonlySet<string> = new Set([
  "delete",
  "duplicate",
  "group",
  "ungroup",
  "lock",
  "hide",
  "copyStyle",
  "pasteStyle",
  "rename",
  "createComponent",
  "detach",
  "moveUp",
  "moveDown",
  "cut",
  "paste",
  "palette",
]);
