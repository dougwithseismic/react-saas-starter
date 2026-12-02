/*
 * The library's body, shared by /answers and /topics/<slug>: the dark hero
 * with a search box that updates the address as you type (the server
 * searches), then the topics as the blog's tags and the matching answers as
 * rows.
 */
import {
  type AnswerCard,
  answersFeedPath,
  type TopicCount,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { Rss, Search, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { plural } from "./format";
import {
  AnswerList,
  AnswersHero,
  contactHref,
  Roll,
  searchWords,
  TopicChips,
} from "./ui";

export function SearchBox({
  q,
  onSearch,
  label,
  dark = false,
}: {
  q?: string;
  onSearch: (q: string | undefined) => void;
  label: string;
  /** On the dark hero: the blog newsletter's black field. */
  dark?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState(q ?? "");
  // Follow the address (back, a shared link) without undoing what's being
  // typed: the box may hold a trailing space or more than the address yet.
  useEffect(
    () => setValue((value) => (value.trim() === (q ?? "") ? value : (q ?? ""))),
    [q],
  );
  // A pause in typing updates the address, and the address the results.
  useEffect(() => {
    if (value.trim() === (q ?? "")) return;
    const timer = setTimeout(() => onSearch(value.trim() || undefined), 250);
    return () => clearTimeout(timer);
  }, [value, q, onSearch]);
  return (
    <search className="answers-search pl-5" data-dark={dark || undefined}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search
        aria-hidden="true"
        size={20}
        className="answers-search-icon mr-3 flex-none"
      />
      <input
        id={id}
        type="search"
        value={value}
        placeholder={label}
        autoComplete="off"
        enterKeyHint="search"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSearch(value.trim() || undefined);
          if (event.key === "Escape" && value) setValue("");
        }}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear the search"
          onClick={() => {
            setValue("");
            onSearch(undefined);
          }}
          className="answers-search-clear mr-2 flex size-10 flex-none items-center justify-center"
        >
          <X aria-hidden="true" size={18} />
        </button>
      )}
    </search>
  );
}

function NoMatches({
  q,
  onClear,
  topics,
}: {
  q: string;
  onClear: () => void;
  topics: TopicCount[];
}) {
  return (
    <div className="answers-empty" role="status">
      <div>
        <p className="t-h4">No answers match “{q}”</p>
        <p className="t-body mt-2 text-(--dark-text)">
          Try fewer or different words
          {topics.length > 0 ? ", or browse a topic below." : "."} If your
          question isn't here yet, ask us and we'll answer it.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onClear}
          className="site-btn mk-btn"
          data-variant="accent"
        >
          Show every answer
        </button>
        <Link
          to={contactHref}
          className="site-btn mk-btn"
          data-variant="outline-dark"
        >
          <Roll>Ask a question</Roll>
        </Link>
      </div>
      {topics.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {topics.map((topic) => (
            <li key={topic.slug}>
              <Link
                to="/topics/$slug"
                params={{ slug: topic.slug }}
                className="answers-chip"
              >
                {topic.name}{" "}
                <span className="answers-count">{topic.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LibraryView({
  kicker,
  title,
  lead,
  leadFormat,
  crumbs,
  q,
  onSearch,
  answers,
  topics,
  total,
  count,
  current,
  searching,
}: {
  kicker: string;
  title: string;
  lead: string;
  /** The topic description's format: "markdown" once formatted. */
  leadFormat?: string | null;
  crumbs?: ReactNode;
  q?: string;
  onSearch: (q: string | undefined) => void;
  answers: AnswerCard[];
  topics: TopicCount[];
  /** Published answers in the library, for the "All" chip */
  total: number;
  /** Answers in this view before searching */
  count: number;
  current?: string;
  /** New results are on their way */
  searching: boolean;
}) {
  const words = searchWords(q);
  return (
    <div>
      <AnswersHero
        crumbs={crumbs ?? <p className="mk-crumbs">{kicker}</p>}
        title={title}
        lead={lead}
        leadFormat={leadFormat}
      >
        {count > 0 && (
          <div className="answers-hero-search">
            <SearchBox
              q={q}
              onSearch={onSearch}
              dark
              label={
                current ? `Search ${title.toLowerCase()}` : "Search answers"
              }
            />
          </div>
        )}
      </AnswersHero>
      <div className="mk-section site-wrap">
        <div className="answers-column">
          {count > 0 && (
            <TopicChips topics={topics} total={total} current={current} />
          )}
          <section
            aria-label="Answers"
            aria-busy={searching}
            className="transition-opacity duration-200"
            style={{ opacity: searching ? 0.55 : 1 }}
          >
            {count > 0 && (
              <p className="answers-tally" aria-live="polite">
                <span>
                  {q
                    ? `${plural(answers.length, "answer")} for “${q}”`
                    : plural(count, "answer")}
                </span>
                <a href={answersFeedPath} className="answers-rss">
                  <Rss aria-hidden="true" size={14} /> RSS
                </a>
              </p>
            )}
            {count === 0 ? (
              <div className="answers-empty">
                <p className="t-h4">No answers yet</p>
                <p className="t-body mt-2 text-(--dark-text)">
                  The first answers are on their way. Until then, ask us
                  anything.
                </p>
                <Link
                  to={contactHref}
                  className="site-btn mk-btn"
                  data-variant="accent"
                >
                  <Roll>Ask a question</Roll>
                </Link>
              </div>
            ) : answers.length === 0 && q ? (
              <NoMatches
                q={q}
                onClear={() => onSearch(undefined)}
                topics={current ? [] : topics}
              />
            ) : (
              <AnswerList
                answers={answers}
                words={words}
                showTopic={!current}
              />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
