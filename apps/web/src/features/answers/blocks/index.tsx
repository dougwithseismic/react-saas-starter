/*
 * An answer's page in pieces (PRD 159, part A), for Insert → Answers:
 *
 * - AnswerBody: the Markdown explanation with glossary auto-linking, library
 *   videos, optional "On this page" outline, and the paywall lock when sealed.
 * - AnswerSources: numbered sources list (hidden when empty or sealed).
 * - AnswerTopics: "Filed under" topic chips linking to /topics/<slug>.
 * - AnswerAuthor: byline (with date & reading time) or full author card.
 * - AnswerNextStep: the answer's next step CTA card (or site default).
 * - AnswerRelated: related answers list.
 *
 * Each shows the page's answer (at /answers/<slug> or previewed in the
 * editor); anywhere else the editor shows the sample with a note, and the
 * site draws nothing.
 */
import type { UserComponent } from "@craftjs/core";
import {
  answerOutline,
  type answerPieceBlockNames,
  authorPath,
  hiddenNote,
  type SiteAnswer,
  topicPath,
} from "@repo/contracts";
import { type ReactNode, useContext, useMemo } from "react";
import { docVideoMarkdown, docVideoPreview } from "../../docs/doc-video";
import { EventNote } from "../../events/blocks/shared";
import { useMarkdownTermLinks } from "../../glossary/links";
import { ShortText } from "../../markdown/short-text";
import { SiteLink, useEditing } from "../../site/kit/editable";
import { MediaContext } from "../../site/kit/media";
import { usePageData } from "../../site/kit/page-data";
import { PiecePlaced } from "../../site/kit/piece-placed";
import { defineBlock } from "../../site/kit/ui";
import { PagePaywallsContext } from "../../site/paywall/context";
import "../answers.css";
import { formatDay, updatedLater } from "../format";
import { AnswerLock } from "../locked";
import { AnswerMarkdown } from "../markdown";
import { OnThisPage } from "../outline";
import { AnswerList, Avatar, NextStepCard } from "../ui";
import { sampleAnswer } from "./sample";

function usePieceAnswer(): {
  page: SiteAnswer | null;
  note: ReactNode;
} {
  const editing = useEditing();
  const own = usePageData()?.answer ?? null;
  if (own)
    return {
      page: own,
      note:
        editing && own.preview ? (
          <EventNote warn>
            This answer is a draft: visitors can't open it yet.
          </EventNote>
        ) : null,
    };
  if (!editing) return { page: null, note: null };
  return {
    page: sampleAnswer,
    note: (
      <EventNote>
        This shows a sample answer. Put it on the Answer page to show each
        answer there.
      </EventNote>
    ),
  };
}

/* Answer body ------------------------------------------------------------- */

export type AnswerBodyProps = {
  outline?: boolean;
};

function AnswerBodyView({ outline: showOutline = true }: AnswerBodyProps) {
  const editing = useEditing();
  const { page, note } = usePieceAnswer();
  const outer = useContext(MediaContext);
  const sitePaywalls = useContext(PagePaywallsContext);
  const termLinks = useMarkdownTermLinks({
    auto: page?.answer.termLinks ?? true,
    skip: page?.answer.termLinkSkips ?? [],
  });
  const media = useMemo(
    () =>
      page?.media
        ? { ...outer, entries: { ...outer.entries, ...page.media } }
        : outer,
    [outer, page?.media],
  );
  if (!page) return null;
  const { answer } = page;
  const items = showOutline ? answerOutline(answer.body) : [];
  const aside = showOutline && items.length > 1;
  const language = page.language ?? null;
  const lockPage = sitePaywalls
    ? { ...page, paywalls: [...sitePaywalls.paywalls] }
    : page;
  const empty = !answer.body.trim() && !page.paywalled;
  if (empty && !editing) return null;
  const hidden = empty
    ? hiddenNote(["has no explanation"], "answer")
    : undefined;
  return (
    <PiecePlaced className="answers" note={note} hidden={hidden}>
      <div className="mk-article" data-aside={aside || undefined}>
        <div className="min-w-0">
          {aside && (
            <details className="article-fold mk-article-fold answers-fold">
              <summary>On this page</summary>
              <OnThisPage items={items} bare />
            </details>
          )}
          {!editing && page.paywalled && (
            <AnswerLock
              page={lockPage}
              language={language}
              reopen={sitePaywalls?.reopen}
            />
          )}
          {editing && page.paywalled && (
            <EventNote>
              This answer has a members-only lock: visitors without access see
              its paywall here.
            </EventNote>
          )}
          {answer.body.trim() && (
            <div className="answers-body-wrap">
              <MediaContext.Provider value={media}>
                <AnswerMarkdown
                  body={answer.body}
                  extend={editing ? docVideoPreview : docVideoMarkdown}
                  termLinks={termLinks}
                />
              </MediaContext.Provider>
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

export const AnswerBody = defineBlock(AnswerBodyView, {
  label: "Answer body",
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

function AnswerSourcesView() {
  const editing = useEditing();
  const { page, note } = usePieceAnswer();
  if (!page) return null;
  const sources = page.sealed ? [] : page.answer.sources;
  if (sources.length === 0 && !editing) return null;
  const hidden =
    sources.length === 0 ? hiddenNote(["has no sources"], "answer") : undefined;
  return (
    <PiecePlaced narrow className="answers" note={note} hidden={hidden}>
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

export const AnswerSources = defineBlock(AnswerSourcesView, {
  label: "Sources",
  fields: [],
});

/* Topics ------------------------------------------------------------------ */

function AnswerTopicsView() {
  const editing = useEditing();
  const { page, note } = usePieceAnswer();
  if (!page) return null;
  const { topics } = page.answer;
  if (topics.length === 0 && !editing) return null;
  const hidden =
    topics.length === 0 ? hiddenNote(["has no topics"], "answer") : undefined;
  return (
    <PiecePlaced narrow className="answers" note={note} hidden={hidden}>
      {topics.length > 0 ? (
        <div className="answers-filed">
          <span>Filed under</span>
          {topics.map((item) => (
            <SiteLink
              key={item.slug}
              href={topicPath(item.slug)}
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

export const AnswerTopics = defineBlock(AnswerTopicsView, {
  label: "Topics",
  fields: [],
});

/* Author ------------------------------------------------------------------ */

export type AnswerAuthorProps = {
  look?: "byline" | "card";
  tone?: "light" | "dark";
};

function AnswerAuthorView({
  look = "byline",
  tone = "light",
}: AnswerAuthorProps) {
  const editing = useEditing();
  const { page, note } = usePieceAnswer();
  if (!page) return null;
  const { answer } = page;
  const author = answer.author;
  const updated = updatedLater(answer.publishedAt, answer.updatedAt);
  if (look === "card") {
    if (!author && !editing) return null;
    const hidden = !author
      ? hiddenNote(["has no author"], "answer")
      : undefined;
    return (
      <PiecePlaced narrow className="answers" note={note} hidden={hidden}>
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
              <SiteLink href={authorPath(author.slug)} className="answers-more">
                More from {author.name.split(" ")[0]}
              </SiteLink>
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
    <PiecePlaced narrow className="answers" note={note}>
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
    </PiecePlaced>
  );
}

export const AnswerAuthor = defineBlock(AnswerAuthorView, {
  label: "Author",
  fields: [
    {
      type: "choice",
      key: "look",
      label: "Look",
      options: [
        ["byline", "Byline, with date and reading time"],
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

/* Next step --------------------------------------------------------------- */

function AnswerNextStepView() {
  const { page, note } = usePieceAnswer();
  if (!page) return null;
  return (
    <PiecePlaced narrow className="answers" note={note}>
      <NextStepCard step={page.answer.nextStep} />
    </PiecePlaced>
  );
}

export const AnswerNextStep = defineBlock(AnswerNextStepView, {
  label: "Next step",
  fields: [],
});

/* Related answers --------------------------------------------------------- */

export type AnswerRelatedProps = {
  heading?: string;
};

function AnswerRelatedView({
  heading = "Related answers",
}: AnswerRelatedProps) {
  const editing = useEditing();
  const { page, note } = usePieceAnswer();
  if (!page) return null;
  const { related } = page;
  if (related.length === 0 && !editing) return null;
  const hidden =
    related.length === 0
      ? hiddenNote(["has no related answers"], "answer")
      : undefined;
  return (
    <PiecePlaced className="answers" note={note} hidden={hidden}>
      {related.length > 0 ? (
        <section aria-labelledby="related">
          <h2 id="related" className="t-h4 mb-4 text-(--neutral)">
            {heading}
          </h2>
          <AnswerList answers={related} language={page.language ?? null} />
        </section>
      ) : (
        <p className="t-sm text-(--grey)">{hidden}</p>
      )}
    </PiecePlaced>
  );
}

export const AnswerRelated = defineBlock(AnswerRelatedView, {
  label: "Related answers",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});

export const answerPieceBlocks: Record<
  (typeof answerPieceBlockNames)[number],
  UserComponent<never>
> = {
  AnswerBody: AnswerBody as UserComponent<never>,
  AnswerSources: AnswerSources as UserComponent<never>,
  AnswerTopics: AnswerTopics as UserComponent<never>,
  AnswerAuthor: AnswerAuthor as UserComponent<never>,
  AnswerNextStep: AnswerNextStep as UserComponent<never>,
  AnswerRelated: AnswerRelated as UserComponent<never>,
};
