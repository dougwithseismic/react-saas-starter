/*
 * The server's side of the link refusal (PRD 97 part B): a javascript:
 * address and the like, in an Article's Markdown or a formatted text's
 * words, is refused wherever a tree is written, with a 400 that says which
 * link and what to use instead. The check itself is `unsafeContentLink` in
 * contracts; these put it in front of the writes that don't go through a
 * request schema (`pageContentInputSchema` and the form and experiment
 * input schemas built on it).
 */
import {
  parseFieldKey,
  setTextAt,
  type TextTree,
  type TextTreeNode,
  unsafeContentLink,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";

type Tree = Record<string, { props?: Record<string, unknown> } | undefined>;

/** Throws a 400 when `content` holds a link the site refuses. */
export function refuseUnsafeLinks(content: Tree | null | undefined) {
  if (!content) return;
  const issue = unsafeContentLink(content);
  if (issue) throw new HTTPException(400, { message: issue });
}

/**
 * The first link the site refuses among rewritten fields ("<node>:<path>"
 * keys), each read as its block reads it (an Article's Markdown, a
 * formatted text's inline Markdown), or null. Only the blocks the fields
 * belong to are read, so an old link elsewhere on the page doesn't stop an
 * edit that never touched it.
 */
export function unsafeFieldLink(
  tree: TextTree,
  fields: readonly { key: string; text: string }[],
  /**
   * A text's format where it isn't its block's own: a translation takes
   * the page's with the words.
   */
  formatOf?: (key: string) => string | undefined,
): string | null {
  const touched: Record<string, TextTreeNode> = {};
  for (const { key, text } of fields) {
    const field = parseFieldKey(key);
    const node = field && tree[field.nodeId];
    if (!field || !node) continue;
    touched[field.nodeId] ??= structuredClone(node);
    setTextAt(touched, key, text);
    // A block's format belongs to its `text`.
    const props = touched[field.nodeId]?.props;
    if (
      formatOf &&
      props &&
      field.path.length === 1 &&
      field.path[0] === "text"
    ) {
      const format = formatOf(key);
      if (format) props.format = format;
      else delete props.format;
    }
  }
  return unsafeContentLink(touched);
}
