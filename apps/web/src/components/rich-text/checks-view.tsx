/*
 * The writing checks in the editor's footer (PRD 97 part B): the word count
 * and reading time, then what to look at, quietly, each a button that puts
 * the cursor on it. Read again after each pause, never while typing.
 */
import type { HeadingLevel } from "@repo/contracts";
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { AlertTriangle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type WritingCheck, writingReport } from "./checks";

/** Checks shown before "N more". */
const shownChecks = 2;

export function WritingChecks({
  editor,
  levels,
  paused,
  checkLink,
}: {
  editor: Editor;
  levels: readonly HeadingLevel[];
  /** Changes after each pause, when the text is read again. */
  paused: number;
  checkLink?: (href: string, signal: AbortSignal) => Promise<string | null>;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after each pause
  const report = useMemo(
    () => writingReport(editor.state.doc, levels),
    [editor, levels, paused],
  );
  // What's wrong with each site address, asked once per address.
  const problems = useRef(new Map<string, string | null>());
  const [checked, setChecked] = useState(0);
  useEffect(() => {
    if (!checkLink) return;
    const controller = new AbortController();
    const unknown = report.siteLinks.filter(
      (link) => !problems.current.has(link.href),
    );
    if (!unknown.length) return;
    Promise.all(
      unknown.map(async ({ href }) => {
        const problem = await checkLink(href, controller.signal).catch(
          () => null,
        );
        if (!controller.signal.aborted) problems.current.set(href, problem);
      }),
    ).then(() => {
      if (!controller.signal.aborted) setChecked((count) => count + 1);
    });
    return () => controller.abort();
  }, [report, checkLink]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `checked` says new answers are in
  const all = useMemo<WritingCheck[]>(() => {
    const links = report.siteLinks.flatMap(({ href, pos }) => {
      const problem = problems.current.get(href);
      if (!problem) return [];
      return [
        {
          key: `link-${pos}`,
          kind: "link" as const,
          message: /isn't published/.test(problem)
            ? `A link goes to ${href}, which isn't published`
            : `A link goes to ${href}, which has no page`,
          pos,
        },
      ];
    });
    return [...report.checks, ...links].sort((a, b) => a.pos - b.pos);
  }, [report, checked]);
  const [open, setOpen] = useState(false);
  const shown = open ? all : all.slice(0, shownChecks);

  const jump = (check: WritingCheck) => {
    const { state, view } = editor;
    const node = state.doc.nodeAt(check.pos);
    if (!node) return;
    const selection = node.isText
      ? TextSelection.create(state.doc, check.pos, check.pos + node.nodeSize)
      : node.isAtom
        ? NodeSelection.create(state.doc, check.pos)
        : TextSelection.create(state.doc, check.pos + 1);
    view.dispatch(state.tr.setSelection(selection));
    view.focus();
    const at = view.domAtPos(check.pos + (node.isText ? 0 : 1)).node;
    const element = at instanceof Element ? at : at.parentElement;
    element?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of results, not a form
    <span className="rich-text-checks" role="group" aria-label="Writing checks">
      <span className="rich-text-checks-stats">
        {report.words.toLocaleString("en-GB")}{" "}
        {report.words === 1 ? "word" : "words"} · {report.minutes} min read
      </span>
      {all.length === 0 ? (
        <span className="rich-text-checks-ok">No writing issues</span>
      ) : (
        <>
          {shown.map((check) => (
            <button
              key={check.key}
              type="button"
              className="rich-text-check"
              data-kind={check.kind}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => jump(check)}
              title={`${check.message}. Go there`}
            >
              <AlertTriangle aria-hidden className="size-3 shrink-0" />
              <span className="truncate">{check.message}</span>
            </button>
          ))}
          {all.length > shownChecks && (
            <button
              type="button"
              className="rich-text-check-more"
              aria-expanded={open}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? "Fewer" : `${all.length - shownChecks} more`}
            </button>
          )}
        </>
      )}
    </span>
  );
}
