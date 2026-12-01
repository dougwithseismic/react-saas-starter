/*
 * The cursor keeps its place across the Markdown switch (PRD 97). A marker
 * character goes where the cursor is, the text is read (or written) with it,
 * and where the marker comes out is the cursor's place on the other side.
 * Where the marker would change the text (between the two `*` of `**`, in a
 * link's address), it goes before or after the marks, then at the start
 * of the cursor's line or block, and failing that the cursor goes the same
 * share of the way in.
 */
import type { Node as ProseNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { Dialect } from "./dialect";

/** A private-use character: never in real text, kept as text by the dialect. */
const marker = "";

/** The share of the way through, from one side to the other. */
const share = (at: number, from: number, to: number) =>
  Math.round((to * at) / Math.max(1, from));

/**
 * Where the Markdown cursor at `offset` lands in `doc`, the document that
 * `markdown` opens as.
 */
export function docPosition(
  dialect: Dialect,
  markdown: string,
  offset: number,
  doc: ProseNode,
): number {
  const at = (where: number): number | null => {
    try {
      const marked = doc.type.schema.nodeFromJSON(
        dialect.parse(
          markdown.slice(0, where) + marker + markdown.slice(where),
        ),
      );
      // The marker mustn't have changed what the text is.
      if (
        marked.childCount !== doc.childCount ||
        marked.textContent.replace(marker, "") !== doc.textContent
      )
        return null;
      let found: number | null = null;
      marked.descendants((node, pos) => {
        if (found !== null) return false;
        const index = node.isText ? (node.text ?? "").indexOf(marker) : -1;
        if (index >= 0) found = pos + index;
        return true;
      });
      return found;
    } catch {
      return null;
    }
  };
  const line = markdown.lastIndexOf("\n", offset - 1) + 1;
  // After the line's own marks: "## ", "> ", "- [ ] ", "1. ".
  const content =
    line +
    (/^[ \t]*(?:(?:#{1,6}|>|[-*+](?:[ \t]+\[[ xX]\])?|\d{1,9}[.)])[ \t]+)*/.exec(
      markdown.slice(line),
    )?.[0].length ?? 0);
  // Before, then after, the emphasis or code marks the cursor is among:
  // the marker counts as a letter, so one side can stop `**` opening.
  let back = offset;
  while (back > content && /[*_~`]/.test(markdown[back - 1] ?? "")) back--;
  let ahead = offset;
  while (/[*_~`]/.test(markdown[ahead] ?? "")) ahead++;
  for (const where of new Set([offset, back, ahead, content])) {
    const found = at(where);
    if (found !== null) return found;
  }
  return share(offset, markdown.length, doc.content.size);
}

/**
 * Where the visual editor's cursor lands in `markdown`, the Markdown its
 * document writes.
 */
export function markdownOffset(
  dialect: Dialect,
  state: EditorState,
  markdown: string,
): number {
  const { from, $from } = state.selection;
  const at = (pos: number): number | null => {
    try {
      const marked = dialect.serialize(
        state.tr.insertText(marker, pos).doc.toJSON(),
      );
      const index = marked.indexOf(marker);
      if (
        index < 0 ||
        marked.slice(0, index) + marked.slice(index + 1) !== markdown
      )
        return null;
      return index;
    } catch {
      return null;
    }
  };
  const start = $from.parent.isTextblock ? $from.start() : from;
  return (
    at(from) ??
    (start !== from ? at(start) : null) ??
    share(from, state.doc.content.size, markdown.length)
  );
}
