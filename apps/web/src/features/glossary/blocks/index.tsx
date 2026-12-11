/*
 * A glossary term's page in pieces (PRD 159, part A), for Insert → Glossary:
 *
 * - TermBody: the Markdown explanation with glossary auto-linking (excluding
 *   the term itself) and optional "On this page" outline.
 * - TermSources: numbered sources list (hidden when empty).
 * - TermTopics: "Filed under" topic chips linking to /glossary?topic=<slug>.
 * - TermAuthor: byline (with published/updated date) or full author card.
 * - TermRelated: related terms and related answers.
 * - TermNextStep: next step CTA card and optional A–Z previous/next pager.
 *
 * Each shows the page's term (at /glossary/<slug> or previewed in the
 * editor); anywhere else the editor shows the sample with a note, and the
 * site draws nothing.
 */
import type { UserComponent } from "@craftjs/core";
import {
  answerOutline,
  authorPath,
  glossaryIndexPath,
  type glossaryPieceBlockNames,
  glossaryTermPath,
  hiddenNote,
  type SiteTerm,
} from "@repo/contracts";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import "../../answers/answers.css";
import { formatDay, updatedLater } from "../../answers/format";
import { AnswerMarkdown } from "../../answers/markdown";
import { OnThisPage } from "../../answers/outline";
import { AnswerList, Avatar, NextStepCard } from "../../answers/ui";
import { EventNote } from "../../events/blocks/shared";
import { ShortText } from "../../markdown/short-text";
import { SiteLink, useEditing } from "../../site/kit/editable";
import { usePageData } from "../../site/kit/page-data";
import { PiecePlaced } from "../../site/kit/piece-placed";
import { defineBlock } from "../../site/kit/ui";
import "../glossary.css";
import { useMarkdownTermLinks } from "../links";
import { TermRow } from "../ui";
import { sampleTerm } from "./sample";

function usePieceTerm(): {
  page: SiteTerm | null;
  note: ReactNode;
} {
  const editing = useEditing();
  const own = usePageData()?.term ?? null;
  if (own)
    return {
      page: own,
      note:
        editing && own.preview ? (
          <EventNote warn>
            This term is a draft: visitors can't open it and mentions don't link
            to it yet.
          </EventNote>
        ) : null,
    };
  if (!editing) return { page: null, note: null };
  return {
    page: sampleTerm,
    note: (
      <EventNote>
        This shows a sample glossary term. Put it on the Glossary term page to
        show each term there.
      </EventNote>
    ),
  };
}

/* Term explanation -------------------------------------------------------- */

export type TermBodyProps = {
  outline?: boolean;
};

function TermBodyView({ outline: showOutline = true }: TermBodyProps) {
  const editing = useEditing();
  const { page, note } = usePieceTerm();
  const termLinks = useMarkdownTermLinks({
    skip: page?.term.linkSkips ?? [],
    current: page?.term.id,
  });
  if (!page) return null;
  const { term } = page;
  const items = showOutline ? answerOutline(term.body) : [];
  const aside = showOutline && items.length > 1;
  const empty = !term.body.trim();
  if (empty && !editing) return null;
  const hidden = empty ? hiddenNote(["has no explanation"], "term") : undefined;
  return (
    <PiecePlaced className="glossary" note={note} hidden={hidden}>
      <div className="mk-article" data-aside={aside || undefined}>
        <div className="min-w-0">
          {aside && (
            <details className="article-fold mk-article-fold answers-fold">
              <summary>On this page</summary>
              <OnThisPage items={items} bare />
            </details>
          )}
          {term.body.trim() && (
            <div className="answers-body-wrap">
              <AnswerMarkdown body={term.body} termLinks={termLinks} />
            </div>
          )}
        </div>
        {aside && (
          <aside>
            <div className="mk-article-aside">
              <OnThisPage items={items} />
            </div>
          </aside>
        )}
      </div>
    </PiecePlaced>
  );
}

export const TermBody = defineBlock(TermBodyView, {
  label: "Term explanation",
  fields: [
    {
      type: "toggle",
      key: "outline",
      label: "On this page outline",
      fallback: true,
    },
  ],
});

/* Sources ----------------------------------------------------------------- */

function TermSourcesView() {
  const editing = useEditing();
  const { page, note } = usePieceTerm();
  if (!page) return null;
  const { sources } = page.term;
  if (sources.length === 0 && !editing) return null;
  const hidden =
    sources.length === 0 ? hiddenNote(["has no sources"], "term") : undefined;
  return (
    <PiecePlaced narrow className="glossary" note={note} hidden={hidden}>
      {sources.length > 0 ? (
        <section aria-label="Sources" className="answers-sources">
          <h2 className="t-h6">Sources</h2>
          <ol>
            {sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                </a>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <p className="t-sm text-(--grey)">{hidden}</p>
      )}
    </PiecePlaced>
  );
}

export const TermSources = defineBlock(TermSourcesView, {
  label: "Sources",
  fields: [],
});

/* Topics ------------------------------------------------------------------ */

function TermTopicsView() {
  const editing = useEditing();
  const { page, note } = usePieceTerm();
  if (!page) return null;
  const { topics } = page.term;
  const language = page.language ?? null;
  if (topics.length === 0 && !editing) return null;
  const hidden =
    topics.length === 0 ? hiddenNote(["has no topics"], "term") : undefined;
  return (
    <PiecePlaced narrow className="glossary" note={note} hidden={hidden}>
      {topics.length > 0 ? (
        <div className="answers-filed">
          <span>Filed under</span>
          {topics.map((item) => (
            <SiteLink
              key={item.slug}
              href={`${glossaryIndexPath(language)}?topic=${encodeURIComponent(item.slug)}`}
              className="answers-chip"
            >
              {item.name}
            </SiteLink>
          ))}
        </div>
      ) : (
        <p className="t-sm text-(--grey)">{hidden}</p>
      )}
    </PiecePlaced>
  );
}

export const TermTopics = defineBlock(TermTopicsView, {
  label: "Topics",
  fields: [],
});

/* Author ------------------------------------------------------------------ */

export type TermAuthorProps = {
  look?: "byline" | "card";
  tone?: "light" | "dark";
};

function TermAuthorView({ look = "byline", tone = "light" }: TermAuthorProps) {
  const editing = useEditing();
  const { page, note } = usePieceTerm();
  if (!page) return null;
  const { term } = page;
  const author = term.author;
  const updated = updatedLater(term.publishedAt, term.updatedAt);
  if (look === "card") {
    if (!author && !editing) return null;
    const hidden = !author ? hiddenNote(["has no author"], "term") : undefined;
    return (
      <PiecePlaced narrow className="glossary" note={note} hidden={hidden}>
        {author ? (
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
        ) : (
          <p className="t-sm text-(--grey)">{hidden}</p>
        )}
      </PiecePlaced>
    );
  }
  const dark = tone === "dark";
  return (
    <PiecePlaced narrow className="glossary" note={note}>
      <div
        className="answers-byline"
        style={
          dark
            ? { color: "rgba(255, 255, 255, 0.8)" }
            : { color: "var(--grey)" }
        }
      >
        {author && <Avatar author={author} size={48} />}
        <div className="answers-byline-text">
          {author && (
            <span>
              <SiteLink
                href={authorPath(author.slug)}
                className="answers-byline-name"
                style={dark ? { color: "#ffffff" } : { color: "var(--ink)" }}
                rel="author"
              >
                {author.name}
              </SiteLink>
              {author.role && <span> · {author.role}</span>}
            </span>
          )}
          {page.preview ? (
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
    </PiecePlaced>
  );
}

export const TermAuthor = defineBlock(TermAuthorView, {
  label: "Author",
  fields: [
    {
      type: "choice",
      key: "look",
      label: "Look",
      options: [
        ["byline", "Byline, with date"],
        ["card", "Author card, with bio"],
      ],
    },
    {
      type: "choice",
      key: "tone",
      label: "Text colour",
      options: [
        ["light", "Dark text (on light background)"],
        ["dark", "Light text (on dark hero)"],
      ],
    },
  ],
});

/* Related terms and answers ----------------------------------------------- */

export type TermRelatedProps = {
  show?: "both" | "terms" | "answers";
};

function TermRelatedView({ show = "both" }: TermRelatedProps) {
  const editing = useEditing();
  const { page, note } = usePieceTerm();
  if (!page) return null;
  const language = page.language ?? null;
  const terms = show === "answers" ? [] : page.related;
  const answers = show === "terms" ? [] : page.answers;
  const empty = terms.length === 0 && answers.length === 0;
  if (empty && !editing) return null;
  const hidden = empty
    ? hiddenNote(["has no related terms or answers"], "term")
    : undefined;
  return (
    <PiecePlaced className="glossary" note={note} hidden={hidden}>
      {empty ? (
        <p className="t-sm text-(--grey)">{hidden}</p>
      ) : (
        <div className="flex flex-col gap-8">
          {terms.length > 0 && (
            <section aria-labelledby="related-terms">
              <h2 id="related-terms" className="t-h4 mb-4 text-(--neutral)">
                Related terms
              </h2>
              <ul className="glossary-rows">
                {terms.map((item) => (
                  <TermRow key={item.slug} term={item} language={language} />
                ))}
              </ul>
            </section>
          )}
          {answers.length > 0 && (
            <section aria-labelledby="related-answers">
              <h2 id="related-answers" className="t-h4 mb-4 text-(--neutral)">
                Related answers
              </h2>
              <AnswerList answers={answers} language={language} />
            </section>
          )}
        </div>
      )}
    </PiecePlaced>
  );
}

export const TermRelated = defineBlock(TermRelatedView, {
  label: "Related terms & answers",
  fields: [
    {
      type: "choice",
      key: "show",
      label: "Show",
      options: [
        ["both", "Related terms and answers"],
        ["terms", "Related terms only"],
        ["answers", "Related answers only"],
      ],
    },
  ],
});

/* Next step & A–Z pager --------------------------------------------------- */

export type TermNextStepProps = {
  pager?: boolean;
};

function TermNextStepView({ pager = true }: TermNextStepProps) {
  const { page, note } = usePieceTerm();
  if (!page) return null;
  const { term, previous, next } = page;
  const language = page.language ?? null;
  return (
    <PiecePlaced className="glossary" note={note}>
      <div className="flex flex-col gap-6">
        <NextStepCard step={term.nextStep} />
        {pager && (previous || next) && (
          <nav aria-label="Terms A to Z" className="glossary-pager">
            {previous ? (
              <SiteLink
                href={glossaryTermPath(previous.slug, language)}
                className="glossary-pager-link"
                rel="prev"
              >
                <span className="glossary-pager-label">
                  <ArrowLeft aria-hidden="true" size={16} /> Previous
                </span>
                <span className="t-h6">{previous.name}</span>
              </SiteLink>
            ) : (
              <span />
            )}
            {next && (
              <SiteLink
                href={glossaryTermPath(next.slug, language)}
                className="glossary-pager-link"
                data-next
                rel="next"
              >
                <span className="glossary-pager-label">
                  Next <ArrowRight aria-hidden="true" size={16} />
                </span>
                <span className="t-h6">{next.name}</span>
              </SiteLink>
            )}
          </nav>
        )}
      </div>
    </PiecePlaced>
  );
}

export const TermNextStep = defineBlock(TermNextStepView, {
  label: "Next step",
  fields: [
    {
      type: "toggle",
      key: "pager",
      label: "Previous and next term pager",
      fallback: true,
    },
  ],
});

export const glossaryPieceBlocks: Record<
  (typeof glossaryPieceBlockNames)[number],
  UserComponent<never>
> = {
  TermBody: TermBody as UserComponent<never>,
  TermSources: TermSources as UserComponent<never>,
  TermTopics: TermTopics as UserComponent<never>,
  TermAuthor: TermAuthor as UserComponent<never>,
  TermRelated: TermRelated as UserComponent<never>,
  TermNextStep: TermNextStep as UserComponent<never>,
};
