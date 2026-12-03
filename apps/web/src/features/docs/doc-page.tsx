/*
 * /docs/<slug> (PRD 40): a doc with every other doc beside it, "On this
 * page" on the right on wide screens, and the docs either side of it at the
 * end. On phones both lists fold above the text. Its ::video lines play
 * library videos (doc-video.tsx), from the entries the doc came with.
 */
import {
  answerOutline,
  docPath,
  docsCopy,
  docsPath,
  localisedDocPath,
  readingMinutes,
} from "@repo/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useMemo } from "react";
import { formatDay } from "../answers/format";
import { AnswerMarkdown } from "../answers/markdown";
import { OnThisPage } from "../answers/outline";
import { AnswersFrame } from "../answers/site-frame";
import { BOTTOM, Breadcrumbs, TOP } from "../answers/ui";
import { useMarkdownTermLinks } from "../glossary/links";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { MediaContext } from "../site/kit/media";
import { docVideoMarkdown } from "./doc-video";
import { docOptions } from "./queries";
import {
  contactHref,
  DocsNav,
  DocsSearchForm,
  LeadCard,
  sectionId,
} from "./ui";

/** A doc at /docs/$slug, or its translation at /$lang/docs/$slug. */
export default function DocPage() {
  const params = useParams({ strict: false });
  const slug = params.slug ?? "";
  const language = params.lang ?? null;
  const { doc, sections, previous, next, alternates, media, terms } =
    useSuspenseQuery(docOptions(slug, language)).data;
  const videos = useMemo(() => ({ entries: media ?? {} }), [media]);
  // Glossary terms the doc mentions link to their definitions (PRD 96):
  // the server sends the ones it mentions, none with a translation.
  const termLinks = useMarkdownTermLinks({ terms: terms ?? null });
  const outline = answerOutline(doc.markdown);
  // A translation's search would search the default language's docs.
  const search = !language;
  return (
    <AnswersFrame
      language={language}
      alternates={alternates}
      inPlace={docPath(slug)}
    >
      <div className={cx(WRAP, TOP, BOTTOM)}>
        <div className="mx-auto grid max-w-[1240px] grid-cols-[208px_minmax(0,720px)_200px] justify-between gap-12 @max-[1280px]/page:grid-cols-[200px_minmax(0,1fr)] @max-[1280px]/page:gap-10 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-0">
          <aside className="@max-[810px]/page:hidden">
            <div className="sticky top-28 flex max-h-[calc(100dvh-8rem)] flex-col gap-7 overflow-y-auto pb-6">
              {search && <DocsSearchForm />}
              <DocsNav
                sections={sections}
                current={doc.slug}
                language={language}
              />
            </div>
          </aside>
          <article className="min-w-0">
            <details className="article-fold mb-8 hidden @max-[810px]/page:block">
              <summary className="t-sm">
                <span>
                  All docs
                  <span style={{ color: "var(--muted)" }}>
                    {" "}
                    · {doc.section}
                  </span>
                </span>
              </summary>
              <div className="flex flex-col gap-7 pt-2 pb-6">
                {search && <DocsSearchForm autoFocusKey={false} />}
                <DocsNav
                  sections={sections}
                  current={doc.slug}
                  language={language}
                />
              </div>
            </details>
            <Breadcrumbs
              trail={[
                { name: docsCopy.kicker, to: docsPath },
                {
                  name: doc.section,
                  to: `${docsPath}#${sectionId(doc.section)}`,
                },
              ]}
            />
            <header className="site-appear mt-6">
              <h1 className="t-h2 text-(--neutral) @max-[810px]/page:text-[32px]">
                {doc.title}
              </h1>
              {doc.summary && (
                <p
                  className="t-h5 mt-5 leading-[1.45]"
                  style={{ color: "var(--muted)" }}
                >
                  {doc.summary}
                </p>
              )}
              <p className="t-sm mt-6" style={{ color: "var(--muted)" }}>
                Updated{" "}
                <time dateTime={doc.updatedAt}>{formatDay(doc.updatedAt)}</time>{" "}
                · {readingMinutes("", doc.markdown)} min read
              </p>
            </header>
            {outline.length > 1 && (
              <details className="article-fold mt-8 hidden @max-[1280px]/page:block">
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
            <div
              className={cx(
                "mt-10 border-(--line) border-t pt-10 @max-[810px]/page:mt-8 @max-[810px]/page:pt-8",
                // The fold above draws the rule on narrower screens.
                outline.length > 1 &&
                  "@max-[1280px]/page:border-t-0 @max-[1280px]/page:pt-0",
              )}
            >
              <MediaContext.Provider value={videos}>
                <AnswerMarkdown
                  body={doc.markdown}
                  extend={docVideoMarkdown}
                  termLinks={termLinks}
                />
              </MediaContext.Provider>
            </div>
            {(previous || next) && (
              <nav
                aria-label="Previous and next docs"
                className="docs-pager mt-16 grid grid-cols-2 gap-4 @max-[810px]/page:mt-12 @max-[810px]/page:grid-cols-1"
              >
                {previous ? (
                  <LeadCard
                    kicker="Previous"
                    title={previous.title}
                    to={localisedDocPath(language, previous.slug)}
                    back
                  />
                ) : (
                  <span className="@max-[810px]/page:hidden" />
                )}
                {next && (
                  <LeadCard
                    kicker="Next"
                    title={next.title}
                    to={localisedDocPath(language, next.slug)}
                  />
                )}
              </nav>
            )}
            <p className="t-sm mt-10" style={{ color: "var(--muted)" }}>
              Something unclear or missing?{" "}
              <Link
                to={contactHref}
                className="font-medium underline decoration-(--fog) underline-offset-4 hover:decoration-(--ink)"
                style={{ color: "var(--ink)" }}
              >
                Ask us
              </Link>{" "}
              and we'll answer, then fix the page.
            </p>
          </article>
          {outline.length > 1 && (
            <aside className="@max-[1280px]/page:hidden">
              <div className="sticky top-28">
                <OnThisPage items={outline} />
              </div>
            </aside>
          )}
        </div>
      </div>
    </AnswersFrame>
  );
}
