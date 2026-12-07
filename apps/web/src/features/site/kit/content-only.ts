/*
 * Content mode (PRD 83, part B) as the site's blocks see it: a content
 * editor types only in a layer's words, and the server holds each save to
 * the same paths.
 */
import { contentPaths, isContentPath } from "@repo/contracts";
import { createContext, useContext } from "react";

/** Whether the page editor is in content mode. */
export const ContentOnlyContext = createContext(false);

export const useContentOnly = () => useContext(ContentOnlyContext);

/**
 * Whether a content editor may type in a layer's text at a prop path: its
 * words, not a command, an address or a setting shown as text.
 */
export function contentText(
  name: string,
  props: Record<string, unknown>,
  path: string,
) {
  return isContentPath(
    contentPaths({ type: { resolvedName: name }, props }),
    path.split("."),
  );
}
