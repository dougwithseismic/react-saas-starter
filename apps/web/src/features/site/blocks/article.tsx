/*
 * Article (PRD 39): a guide, post or case study written as Markdown in the
 * page editor, laid out as the reference's blog post: the dark hero with the
 * kicker and reading time, the title and the lead, then the text in a
 * 1060px column. The body renders with the answers' renderer (no raw HTML),
 * on the server like every block. Two or more headings add "On this page":
 * beside the text on wide screens, folded above it below 992px. Library
 * videos (`::video` lines, PRD 97 part B) play as the docs play them. With
 * its title and lead turned off it carries on from the Article above it,
 * with no hero: the part of a guide behind a lock, say (PRD 106).
 *
 * In the editor a double-click on the body opens it in place (PRD 97 part
 * B): the rich text editor in the page's own styles, the cursor where the
 * click was, passing the text on a beat after each pause, so each pause is
 * one undo step on the page. Escape, Done or choosing another layer closes it.
 */
import { useNode } from "@craftjs/core";
import {
  answerOutline,
  emptyFieldsIn,
  hiddenNote,
  readingMinutes,
  resolveFieldTokens,
  shownWords,
} from "@repo/contracts";
import {
  type MouseEvent,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import { AnswerMarkdown, LiveMarkdown } from "../../answers/markdown";
import { OnThisPage } from "../../answers/outline";
import { docVideoMarkdown, docVideoPreview } from "../../docs/doc-video";
import { useMarkdownTermLinks, useTermPlan } from "../../glossary/links";
import "../../answers/answers.css";
import {
  canvasEditing,
  canvasEditingKey,
  useCanvasEditors,
  useOpenOnCanvas,
} from "../kit/canvas-text";
import {
  EText,
  focusPanelField,
  markdownFieldId,
  useBlockProp,
  useEditing,
} from "../kit/editable";
import { usePageData } from "../kit/page-data";
import { defineBlock } from "../kit/ui";
import { Section } from "./pages/shared";
import "./marketing.css";

export type ArticleProps = {
  kicker?: string;
  title?: string;
  lead?: string;
  /** The body, in Markdown. */
  markdown?: string;
  /** "On this page" when there are two or more headings; on unless turned off. */
  contents?: boolean;
  /** "N min read" by the kicker; on unless turned off. */
  readingTime?: boolean;
  /** The hero with the title and lead; on unless turned off. */
  hero?: boolean;
};

const markdownPath = "markdown";

function ArticleView({
  kicker,
  markdown = "",
  contents = true,
  readingTime = true,
  hero = true,
}: ArticleProps) {
  const editing = useEditing();
  const { id, selected } = useNode((node) => ({
    selected: node.events.selected,
  }));
  const [, setMarkdown] = useBlockProp<string>(markdownPath);
  // Open in place on the canvas, once the canvas's editors have loaded.
  const canvas = useCanvasEditors();
  const openKey = canvasEditingKey(id, markdownPath);
  const inPlace = useOpenOnCanvas(openKey) && editing && canvas !== null;
  const [focusAt, setFocusAt] = useState<{ x: number; y: number }>();
  // Choosing another layer closes it, as does removing this one.
  useEffect(() => {
    if (!selected) canvasEditing.release(openKey);
  }, [selected, openKey]);
  useEffect(() => () => canvasEditing.release(openKey), [openKey]);
  // In the editor the text changes as the author types: the canvas renders
  // it a section at a time (LiveMarkdown), in a render typing can interrupt.
  const live = useDeferredValue(markdown);
  const source = editing ? live : markdown;
  // Plan tokens ("{plan.team.price}") read from billing.ts, as in all site
  // text; the link checks read the same (shownWords).
  // and the page's fields (PRD 155): an event's description as Markdown.
  const data = usePageData();
  const body = useMemo(
    () =>
      resolveFieldTokens(
        shownWords(source, { markdown: true }),
        data,
        "markdown",
      ),
    [source, data],
  );
  const outline = useMemo(
    () => (contents ? answerOutline(body) : []),
    [contents, body],
  );
  const minutes = useMemo(() => readingMinutes("", body), [body]);
  const aside = outline.length > 1;
  // The glossary terms this article links, as the page's plan counted them
  // (PRD 96): the first mention on the page, within the page's cap.
  const only = useTermPlan()?.plan.markdown.get(id) ?? null;
  const termLinks = useMarkdownTermLinks({
    auto: Boolean(only?.length),
    only: only ?? [],
  });

  // Without the canvas's editors, a double-click on the body puts the
  // cursor in its text field in the panel. Links stay put rather than
  // leaving the editor.
  const focusBox = () => focusPanelField(markdownFieldId(id, markdownPath));
  const openInPlace = (event?: MouseEvent) => {
    if (!canvas) {
      focusBox();
      return;
    }
    // From the keyboard (detail 0) the cursor starts at the top.
    setFocusAt(
      event?.detail ? { x: event.clientX, y: event.clientY } : undefined,
    );
    canvasEditing.set(openKey);
  };
  const stayInEditor = (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("a")) event.preventDefault();
  };
  // Only fields its page's item leaves empty ("{product.description}" on a
  // product with none, PRD 156): no empty band on the site, and the reason
  // in the editor, as a layer bound to an empty field.
  const lacks = body.trim() ? [] : emptyFieldsIn(source, data);
  if (lacks.length && !hero && !editing) return null;

  return (
    <Section className="bg-white">
      {hero && (
        <header className="pages-hero">
          <div className="site-wrap">
            <div className="mk-hero-wrap site-appear site-appear-grow">
              {(editing || kicker || (readingTime && body)) && (
                <p className="mk-crumbs">
                  <EText path="kicker" placeholder="Kicker" />
                  {(editing || kicker) && readingTime && body && (
                    <span aria-hidden="true" className="mk-crumbs-dot" />
                  )}
                  {readingTime && body && <span>{minutes} min read</span>}
                </p>
              )}
              <div className="mk-hero-title">
                <EText
                  path="title"
                  as="h1"
                  multiline
                  placeholder="Title"
                  className="t-hero"
                />
              </div>
              <EText
                path="lead"
                as="p"
                multiline
                placeholder="A sentence or two that sets the article up"
                className="t-lg mk-hero-text"
              />
            </div>
          </div>
        </header>
      )}
      <div className={hero ? "mk-section" : "mk-section mk-section-after"}>
        <div className="site-wrap">
          {/* In the editor, links (the body's and "On this page") stay put. */}
          <div
            onClickCapture={editing && !inPlace ? stayInEditor : undefined}
            className="mk-article"
            data-aside={aside || undefined}
          >
            <article className="min-w-0">
              {aside && (
                <details className="article-fold mk-article-fold">
                  <summary>
                    <span>
                      On this page
                      <span style={{ color: "var(--disable)" }}>
                        {" "}
                        · {outline.length} sections
                      </span>
                    </span>
                  </summary>
                  <OnThisPage items={outline} bare />
                </details>
              )}
              {inPlace && canvas ? (
                <canvas.Article
                  id={`${markdownFieldId(id, markdownPath)}-canvas`}
                  value={markdown}
                  onChange={(next) => setMarkdown(next, 0)}
                  onDone={() => canvasEditing.release(openKey)}
                  focusAt={focusAt}
                />
              ) : body ? (
                // biome-ignore lint/a11y/noStaticElementInteractions: an editor-only shortcut; the panel's Markdown box is the keyboard route
                <div
                  onDoubleClick={
                    editing ? (event) => openInPlace(event) : undefined
                  }
                >
                  {editing ? (
                    <LiveMarkdown
                      body={body}
                      termLinks={termLinks}
                      extend={docVideoPreview}
                    />
                  ) : (
                    <AnswerMarkdown
                      body={body}
                      termLinks={termLinks}
                      extend={docVideoMarkdown}
                    />
                  )}
                </div>
              ) : lacks.length ? (
                editing && (
                  <p className="t-body" data-field-hidden>
                    {hiddenNote(lacks)}
                  </p>
                )
              ) : (
                editing && (
                  <button
                    type="button"
                    onClick={(event) => {
                      // Enter or Space; a click only selects the block.
                      if (event.detail === 0) openInPlace(event);
                    }}
                    onDoubleClick={(event) => openInPlace(event)}
                    className="t-body w-full rounded-[8px] border border-dashed px-6 py-10 text-left"
                    style={{
                      borderColor: "var(--stroke)",
                      color: "var(--disable)",
                    }}
                  >
                    {canvas
                      ? "Double-click to write the article here, or in the panel on the right."
                      : "Write the article in the panel on the right; it shows here as you type. Double-click to start."}
                  </button>
                )
              )}
            </article>
            {aside && (
              <aside>
                <div className="mk-article-aside">
                  <OnThisPage items={outline} />
                </div>
              </aside>
            )}
          </div>
        </div>
      </div>
    </Section>
  );
}

export const Article = defineBlock(ArticleView, {
  label: "Article",
  fields: [
    { type: "text", key: "kicker", label: "Kicker" },
    { type: "text", key: "title", label: "Title", multiline: true },
    { type: "text", key: "lead", label: "Lead", multiline: true },
    {
      type: "toggle",
      key: "hero",
      label: "Title and lead",
      fallback: true,
    },
    { type: "toggle", key: "contents", label: "On this page", fallback: true },
    {
      type: "toggle",
      key: "readingTime",
      label: "Reading time",
      fallback: true,
    },
    { type: "markdown", key: markdownPath, label: "Article" },
  ],
});
