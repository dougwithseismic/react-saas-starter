/*
 * Article (PRD 39): a guide, post or case study written as Markdown in the
 * page editor. The body renders with the answers' renderer (no raw HTML), on
 * the server like every block. Two or more headings add "On this page":
 * beside the text on wide screens, folded above it on narrower ones.
 */
import { useNode } from "@craftjs/core";
import {
  answerOutline,
  readingMinutes,
  resolvePlanTokens,
} from "@repo/contracts";
import type { MouseEvent } from "react";
import { AnswerMarkdown } from "../../answers/markdown";
import { OnThisPage } from "../../answers/outline";
import "../../answers/answers.css";
import { EText, markdownFieldId, Reveal, useEditing } from "../kit/editable";
import { defineBlock, Kicker } from "../kit/ui";
import { cx, Section, WRAP } from "./pages/shared";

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
  markdown = "",
  contents = true,
  readingTime = true,
}: ArticleProps) {
  const editing = useEditing();
  const { id } = useNode();
  // Plan tokens ("{plan.team.price}") read from billing.ts, as in all site text.
  const body = resolvePlanTokens(markdown.trim());
  const outline = contents ? answerOutline(body) : [];
  const aside = outline.length > 1;

  // In the editor a double-click on the body opens its Markdown box, and
  // links stay put rather than leaving the editor.
  const focusBox = () =>
    requestAnimationFrame(() =>
      document.getElementById(markdownFieldId(id, markdownPath))?.focus(),
    );
  const stayInEditor = (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("a")) event.preventDefault();
  };

  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "pt-24 pb-24 @max-[1280px]/page:pt-16 @max-[1280px]/page:pb-16 @max-[810px]/page:pt-10 @max-[810px]/page:pb-14",
        )}
      >
        {/* In the editor, links (the body's and "On this page") stay put. */}
        <div
          onClickCapture={editing ? stayInEditor : undefined}
          className={cx(
            "mx-auto",
            aside
              ? "grid max-w-[1120px] grid-cols-[minmax(0,720px)_220px] justify-between gap-16 @max-[1280px]/page:max-w-[720px] @max-[1280px]/page:grid-cols-1 @max-[1280px]/page:gap-0"
              : "max-w-[720px]",
          )}
        >
          <article className="min-w-0">
            <Reveal>
              <header>
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <Kicker path="kicker" />
                  {readingTime && body && (
                    <span className="t-sm" style={{ color: "var(--muted)" }}>
                      {readingMinutes("", body)} min read
                    </span>
                  )}
                </div>
                <EText
                  path="title"
                  as="h1"
                  multiline
                  placeholder="Title"
                  className="t-h2 mt-4 @max-[810px]/page:text-[32px]"
                  style={{ color: "var(--ink-2)" }}
                />
                <EText
                  path="lead"
                  as="p"
                  multiline
                  placeholder="A sentence or two that sets the article up"
                  className="t-h5 mt-6 leading-[1.45]"
                  style={{ color: "var(--muted)" }}
                />
              </header>
            </Reveal>
            {aside && (
              <details className="article-fold mt-10 hidden @max-[1280px]/page:block">
                <summary className="t-sm">
                  <span>
                    On this page
                    <span style={{ color: "var(--muted)" }}>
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
              <div
                className="mt-12 @max-[810px]/page:mt-8"
                onDoubleClick={editing ? focusBox : undefined}
              >
                <AnswerMarkdown body={body} />
              </div>
            ) : (
              editing && (
                <button
                  type="button"
                  onDoubleClick={focusBox}
                  className="t-body mt-12 w-full rounded-[4px] border border-dashed px-6 py-10 text-left"
                  style={{ borderColor: "var(--fog)", color: "var(--muted)" }}
                >
                  Write the article in Markdown in the panel on the right; it
                  shows here as you type. Double-click to start.
                </button>
              )
            )}
          </article>
          {aside && (
            <aside className="@max-[1280px]/page:hidden">
              <div className="sticky top-28">
                <OnThisPage items={outline} />
              </div>
            </aside>
          )}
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
