/*
 * Article (PRD 39): a guide, post or case study written as Markdown in the
 * page editor, laid out as the reference's blog post: the dark hero with the
 * kicker and reading time, the title and the lead, then the text in a
 * 1060px column. The body renders with the answers' renderer (no raw HTML),
 * on the server like every block. Two or more headings add "On this page":
 * beside the text on wide screens, folded above it below 992px.
 */
import { useNode } from "@craftjs/core";
import {
  answerOutline,
  readingMinutes,
  resolvePlanTokens,
} from "@repo/contracts";
import { type MouseEvent, useDeferredValue, useMemo } from "react";
import { AnswerMarkdown, LiveMarkdown } from "../../answers/markdown";
import { OnThisPage } from "../../answers/outline";
import { useMarkdownTermLinks, useTermPlan } from "../../glossary/links";
import "../../answers/answers.css";
import { EText, markdownFieldId, useEditing } from "../kit/editable";
import { defineBlock } from "../kit/ui";
import { HeroBadge, Section } from "./pages/shared";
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
};

const markdownPath = "markdown";

function ArticleView({
  kicker,
  markdown = "",
  contents = true,
  readingTime = true,
}: ArticleProps) {
  const editing = useEditing();
  const { id } = useNode();
  // In the editor the text changes as the author types: the canvas renders
  // it a section at a time (LiveMarkdown), in a render typing can interrupt.
  const live = useDeferredValue(markdown);
  const source = editing ? live : markdown;
  // Plan tokens ("{plan.team.price}") read from billing.ts, as in all site text.
  const body = useMemo(() => resolvePlanTokens(source.trim()), [source]);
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

  // In the editor a double-click on the body puts the cursor in its text
  // field in the panel (which loads on demand, so it may take a few frames),
  // and links stay put rather than leaving the editor.
  const focusBox = (tries = 30) =>
    requestAnimationFrame(() => {
      const field = document.getElementById(markdownFieldId(id, markdownPath));
      if (field) field.focus();
      else if (tries > 0) focusBox(tries - 1);
    });
  const stayInEditor = (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("a")) event.preventDefault();
  };

  return (
    <Section className="bg-white">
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
              <HeroBadge />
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
      <div className="mk-section">
        <div className="site-wrap">
          {/* In the editor, links (the body's and "On this page") stay put. */}
          <div
            onClickCapture={editing ? stayInEditor : undefined}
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
              {body ? (
                // biome-ignore lint/a11y/noStaticElementInteractions: an editor-only shortcut; the panel's Markdown box is the keyboard route
                <div onDoubleClick={editing ? () => focusBox() : undefined}>
                  {editing ? (
                    <LiveMarkdown body={body} termLinks={termLinks} />
                  ) : (
                    <AnswerMarkdown body={body} termLinks={termLinks} />
                  )}
                </div>
              ) : (
                editing && (
                  <button
                    type="button"
                    onDoubleClick={() => focusBox()}
                    className="t-body w-full rounded-[8px] border border-dashed px-6 py-10 text-left"
                    style={{
                      borderColor: "var(--stroke)",
                      color: "var(--disable)",
                    }}
                  >
                    Write the article in the panel on the right; it shows here
                    as you type. Double-click to start.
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
