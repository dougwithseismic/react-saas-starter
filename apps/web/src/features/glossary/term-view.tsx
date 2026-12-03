/*
 * A term as visitors read it (PRD 96): the dark hero with the breadcrumb,
 * the term as the page's only h1 and what else it's called; the short
 * definition first, on the answers' pastel card, then the explanation with
 * "On this page" beside it; sources, topics, related terms and answers,
 * the author, the next step, and the terms before and after it A–Z. The
 * editor's preview renders this same view from the draft.
 */
import {
  answerOutline,
  type GlossaryTermPage,
  glossaryIndexPath,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { formatDay, updatedLater } from "../answers/format";
import { AnswerMarkdown } from "../answers/markdown";
import { OnThisPage } from "../answers/outline";
import {
  AnswerList,
  AnswersHero,
  Avatar,
  HeroCrumbs,
  NextStepCard,
} from "../answers/ui";
import { ShortText } from "../markdown/short-text";
import { useMarkdownTermLinks } from "./links";
import { glossaryLink, termLink } from "./paths";
import { TermRow } from "./ui";

export function TermView({
  page,
  preview = false,
  draft = false,
  onSkipTerm,
}: {
  page: GlossaryTermPage;
  /** In the editor: no motion */
  preview?: boolean;
  /** In the editor, not published yet: no date. */
  draft?: boolean;
  /** In the editor: a term's card offers "Don't link this term here". */
  onSkipTerm?: (termId: string) => void;
}) {
  const { term, related, answers, previous, next } = page;
  // A translation (part B) links within its language: the index, topics,
  // related terms, answers and the pager.
  const language = page.language ?? null;
  const outline = answerOutline(term.body);
  const aside = outline.length > 1;
  const author = term.author;
  const updated = updatedLater(term.publishedAt, term.updatedAt);
  // Other terms its explanation mentions link to them; never to itself.
  const termLinks = useMarkdownTermLinks({
    skip: term.linkSkips,
    current: term.id,
    onSkip: onSkipTerm,
  });
  return (
    <article className="glossary">
      <AnswersHero
        flat={preview}
        crumbs={
          <HeroCrumbs
            trail={[{ name: "Glossary", to: glossaryIndexPath(language) }]}
          />
        }
        title={term.name || "Untitled term"}
        titleClass="t-h2"
      >
        {term.aliases.length > 0 && (
          <p className="t-lg glossary-aka">
            Also called{" "}
            {term.aliases.map((alias, index) => (
              <span key={alias}>
                {index > 0 && ", "}
                <strong>{alias}</strong>
              </span>
            ))}
          </p>
        )}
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
            {draft ? (
              <span>Not published yet</span>
            ) : (
              <span>
                {updated ? "Updated " : "Published "}
                <time dateTime={updated ? term.updatedAt : term.publishedAt}>
                  {formatDay(updated ? term.updatedAt : term.publishedAt)}
                </time>
              </span>
            )}
          </div>
        </div>
      </AnswersHero>
      <div className="mk-section site-wrap">
        <div className="mk-article" data-aside={aside || undefined}>
          <div className="min-w-0">
            <div className="answers-short" data-snippet>
              <p className="t-h6">Definition</p>
              <p className="t-lg answers-short-text">
                {term.shortDefinition || "The short definition goes here."}
              </p>
            </div>
            {aside && (
              <details className="article-fold mk-article-fold answers-fold">
                <summary>On this page</summary>
                <OnThisPage items={outline} bare />
              </details>
            )}
            {term.body.trim() && (
              <div className="answers-body-wrap">
                <AnswerMarkdown body={term.body} termLinks={termLinks} />
              </div>
            )}
            {term.sources.length > 0 && (
              <section aria-label="Sources" className="answers-sources">
                <h2 className="t-h6">Sources</h2>
                <ol>
                  {term.sources.map((source) => (
                    <li key={source.url}>
                      <a href={source.url} target="_blank" rel="noreferrer">
                        {source.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {term.topics.length > 0 && (
              <div className="answers-filed">
                <span>Filed under</span>
                {term.topics.map((item) => (
                  <Link
                    key={item.slug}
                    {...glossaryLink(language)}
                    search={{ topic: item.slug }}
                    className="answers-chip"
                  >
                    {item.name}
                  </Link>
                ))}
              </div>
            )}
            {related.length > 0 && (
              <section aria-labelledby="related-terms" className="answers-gap">
                <h2 id="related-terms" className="t-h4 mb-4 text-(--neutral)">
                  Related terms
                </h2>
                <ul className="glossary-rows">
                  {related.map((item) => (
                    <TermRow key={item.slug} term={item} language={language} />
                  ))}
                </ul>
              </section>
            )}
            {answers.length > 0 && (
              <section
                aria-labelledby="related-answers"
                className="answers-gap"
              >
                <h2 id="related-answers" className="t-h4 mb-4 text-(--neutral)">
                  Related answers
                </h2>
                <AnswerList answers={answers} language={language} />
              </section>
            )}
            <div className="answers-gap">
              <NextStepCard step={term.nextStep} />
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
                </div>
              </section>
            )}
            {(previous || next) && (
              <nav aria-label="Terms A to Z" className="glossary-pager">
                {previous ? (
                  <Link
                    {...termLink(previous.slug, language)}
                    className="glossary-pager-link"
                    rel="prev"
                  >
                    <span className="glossary-pager-label">
                      <ArrowLeft aria-hidden="true" size={16} /> Previous
                    </span>
                    <span className="t-h6">{previous.name}</span>
                  </Link>
                ) : (
                  <span />
                )}
                {next && (
                  <Link
                    {...termLink(next.slug, language)}
                    className="glossary-pager-link"
                    data-next
                    rel="next"
                  >
                    <span className="glossary-pager-label">
                      Next <ArrowRight aria-hidden="true" size={16} />
                    </span>
                    <span className="t-h6">{next.name}</span>
                  </Link>
                )}
              </nav>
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
