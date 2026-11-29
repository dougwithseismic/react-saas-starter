/*
 * The library's body, shared by /answers and /topics/<slug>: a search box
 * that updates the address as you type (the server searches), topic chips
 * with counts and the matching answers as rows.
 */
import {
  type AnswerCard,
  answersFeedPath,
  type TopicCount,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { Rss, Search, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { plural } from "./format";
import {
  AnswerList,
  BOTTOM,
  contactHref,
  searchWords,
  TOP,
  TopicChips,
} from "./ui";

export function SearchBox({
  q,
  onSearch,
  label,
}: {
  q?: string;
  onSearch: (q: string | undefined) => void;
  label: string;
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
    <search className="answers-search pl-5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search
        aria-hidden="true"
        size={20}
        className="mr-3 flex-none"
        style={{ color: "var(--muted)" }}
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
          className="mr-2 flex size-10 flex-none items-center justify-center rounded-full hover:bg-(--paper)"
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
    <div
      className="flex flex-col items-start gap-5 border-(--line) border-t py-12"
      role="status"
    >
      <div>
        <p className="t-h4">No answers match “{q}”</p>
        <p className="t-body mt-2" style={{ color: "var(--muted)" }}>
          Try fewer or different words
          {topics.length > 0 ? ", or browse a topic below." : "."} If your
          question isn't here yet, ask us and we'll answer it.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onClear}
          className="site-btn t-btn"
          data-variant="dark"
        >
          Show every answer
        </button>
        <Link
          to={contactHref}
          className="site-btn t-btn"
          data-variant="outline-dark"
        >
          Ask a question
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
    <div className={cx(WRAP, TOP, BOTTOM)}>
      <div className="mx-auto max-w-[960px]">
        {crumbs}
        <header className={cx("site-appear", crumbs ? "mt-6" : undefined)}>
          <p className="site-kicker t-sm" style={{ color: "var(--muted)" }}>
            {kicker}
          </p>
          <h1 className="t-h1 mt-5 max-w-[820px] @max-[810px]/page:text-[40px]">
            {title}
          </h1>
          <p
            className="t-lg mt-5 max-w-[620px]"
            style={{ color: "var(--muted)" }}
          >
            {lead}
          </p>
        </header>
        {count > 0 && (
          <div
            className="site-appear mt-10 flex flex-col gap-5 @max-[810px]/page:mt-8"
            style={{ "--appear-delay": "0.1s" } as React.CSSProperties}
          >
            <SearchBox
              q={q}
              onSearch={onSearch}
              label={
                current ? `Search ${title.toLowerCase()}` : "Search answers"
              }
            />
            <TopicChips topics={topics} total={total} current={current} />
          </div>
        )}
        <section
          aria-label="Answers"
          aria-busy={searching}
          className="mt-12 transition-opacity duration-200 @max-[810px]/page:mt-8"
          style={{ opacity: searching ? 0.55 : 1 }}
        >
          {count > 0 && (
            <p
              className="t-sm mb-3 flex items-center justify-between"
              style={{ color: "var(--muted)" }}
              aria-live="polite"
            >
              <span>
                {q
                  ? `${plural(answers.length, "answer")} for “${q}”`
                  : plural(count, "answer")}
              </span>
              <a
                href={answersFeedPath}
                className="flex items-center gap-1.5 hover:text-(--ink)"
              >
                <Rss aria-hidden="true" size={14} /> RSS
              </a>
            </p>
          )}
          {count === 0 ? (
            <div className="border-(--line) border-t py-12">
              <p className="t-h4">No answers yet</p>
              <p className="t-body mt-2" style={{ color: "var(--muted)" }}>
                The first answers are on their way. Until then, ask us anything.
              </p>
              <Link
                to={contactHref}
                className="site-btn t-btn mt-5"
                data-variant="dark"
              >
                Ask a question
              </Link>
            </div>
          ) : answers.length === 0 && q ? (
            <NoMatches
              q={q}
              onClear={() => onSearch(undefined)}
              topics={current ? [] : topics}
            />
          ) : (
            <AnswerList answers={answers} words={words} showTopic={!current} />
          )}
        </section>
      </div>
    </div>
  );
}
