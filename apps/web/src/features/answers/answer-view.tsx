/*
 * An answer as visitors read it, as the reference's blog post: the dark hero
 * with the breadcrumb, the question and the byline, then the highlighted
 * short answer, the body with "On this page" beside it on wide screens
 * (folded above it below 992px), topics, the next step, the author and
 * related answers. The editor's live preview renders this same view from the
 * draft. A locked answer (PRD 94, part B) shows its paywall in place of the
 * explanation for a visitor its rule doesn't pass.
 */
import { type AnswerPage, answerOutline } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { useContext, useMemo } from "react";
import { docVideoMarkdown, docVideoPreview } from "../docs/doc-video";
import { useMarkdownTermLinks } from "../glossary/links";
import { ShortText } from "../markdown/short-text";
import { MediaContext } from "../site/kit/media";
import { formatDay, updatedLater } from "./format";
import { AnswerLock } from "./locked";
import { AnswerMarkdown } from "./markdown";
import { OnThisPage } from "./outline";
import {
  AnswerList,
  AnswersHero,
  Avatar,
  HeroCrumbs,
  libraryCrumb,
  NextStepCard,
  topicCrumb,
} from "./ui";

export function AnswerView({
  page,
  preview = false,
  language = null,
  onSkipTerm,
}: {
  page: AnswerPage;
  /** In the editor: no motion, links don't leave the editor */
  preview?: boolean;
  /** A translation's language (PRD 60): related answers link to theirs. */
  language?: string | null;
  /** In the editor: a term's card offers "Don't link this term here". */
  onSkipTerm?: (termId: string) => void;
}) {
  const { answer, related } = page;
  const outline = answerOutline(answer.body);
  const topic = answer.topics[0];
  const author = answer.author;
  const updated = updatedLater(answer.publishedAt, answer.updatedAt);
  const aside = outline.length > 1;
  // Glossary terms it mentions link to their definitions (PRD 96), unless
  // the answer turns them off.
  const termLinks = useMarkdownTermLinks({
    auto: answer.termLinks,
    skip: answer.termLinkSkips,
    onSkip: onSkipTerm,
  });
  // Its library videos (PRD 97 part B): the entries the page came with, and
  // in the editor's preview those it fetches as they show.
  const outer = useContext(MediaContext);
  const media = useMemo(
    () =>
      page.media
        ? { ...outer, entries: { ...outer.entries, ...page.media } }
        : outer,
    [outer, page.media],
  );
  return (
    <article>
      <AnswersHero
        flat={preview}
        crumbs={
          <HeroCrumbs
            trail={[libraryCrumb, ...(topic ? [topicCrumb(topic)] : [])]}
          />
        }
        title={answer.question || "Untitled question"}
        titleClass="t-h2"
      >
        <div className="answers-byline">
          {author && <Avatar author={author} size={48} />}
          <div className="answers-byline-text">
            {author && (
              <span>
                <Link
                  to="/authors/$slug"
                  params={{ slug: author.slug }}
                  className="answers-byline-name"
                  rel="author"
                >
                  {author.name}
                </Link>
                {author.role && <span> · {author.role}</span>}
              </span>
            )}
            <span>
              {updated ? (
                <>
                  Updated{" "}
                  <time dateTime={answer.updatedAt}>
                    {formatDay(answer.updatedAt)}
                  </time>
                </>
              ) : (
                <>
                  Published{" "}
                  <time dateTime={answer.publishedAt}>
                    {formatDay(answer.publishedAt)}
                  </time>
                </>
              )}{" "}
              · {answer.readingMinutes} min read
            </span>
          </div>
        </div>
      </AnswersHero>
      <div className="mk-section site-wrap">
        <div className="mk-article" data-aside={aside || undefined}>
          <div className="min-w-0">
            <div className="answers-short" data-snippet>
              <p className="t-h6">Short answer</p>
              <p className="t-lg answers-short-text">
                {answer.shortAnswer || "The short answer goes here."}
              </p>
            </div>
            {aside && (
              <details className="article-fold mk-article-fold answers-fold">
                <summary>On this page</summary>
                <OnThisPage items={outline} bare />
              </details>
            )}
            {!preview && page.paywalled && (
              <AnswerLock page={page} language={language} />
            )}
            {answer.body.trim() && (
              <div className="answers-body-wrap">
                <MediaContext.Provider value={media}>
                  <AnswerMarkdown
                    body={answer.body}
                    extend={preview ? docVideoPreview : docVideoMarkdown}
                    termLinks={termLinks}
                  />
                </MediaContext.Provider>
              </div>
            )}
            {/* Sealed, they go with the explanation (none are sent). */}
            {!page.sealed && answer.sources.length > 0 && (
              <section aria-label="Sources" className="answers-sources">
                <h2 className="t-h6">Sources</h2>
                <ol>
                  {answer.sources.map((source) => (
                    <li key={source.url}>
                      <a href={source.url} target="_blank" rel="noreferrer">
                        {source.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {answer.topics.length > 0 && (
              <div className="answers-filed">
                <span>Filed under</span>
                {answer.topics.map((item) => (
                  <Link
                    key={item.slug}
                    to="/topics/$slug"
                    params={{ slug: item.slug }}
                    className="answers-chip"
                  >
                    {item.name}
                  </Link>
                ))}
              </div>
            )}
            <div className="answers-gap">
              <NextStepCard step={answer.nextStep} />
            </div>
            {author && (
              <section
                aria-label="About the author"
                className="answers-card answers-author"
              >
                <Avatar author={author} size={64} />
                <div className="flex min-w-0 flex-col gap-2">
                  <p className="t-h5 text-(--neutral)">{author.name}</p>
                  {author.role && (
                    <p className="t-sm text-(--grey)">{author.role}</p>
                  )}
                  {author.bio && (
                    <ShortText
                      text={author.bio}
                      format={author.bioFormat}
                      className="t-body text-(--dark-text)"
                    />
                  )}
                  <Link
                    to="/authors/$slug"
                    params={{ slug: author.slug }}
                    className="answers-more"
                  >
                    More from {author.name.split(" ")[0]}
                  </Link>
                </div>
              </section>
            )}
            {related.length > 0 && (
              <section aria-labelledby="related" className="answers-gap">
                <h2 id="related" className="t-h4 mb-4 text-(--neutral)">
                  Related answers
                </h2>
                <AnswerList answers={related} language={language} />
              </section>
            )}
          </div>
          {aside && (
            <aside>
              <div className="mk-article-aside">
                <OnThisPage items={outline} />
              </div>
            </aside>
          )}
        </div>
      </div>
    </article>
  );
}
