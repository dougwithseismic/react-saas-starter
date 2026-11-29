/*
 * The pieces the docs pages share: the sidebar with its search, the search
 * results and the cards that lead on. Router links and CSS-only motion, so
 * they render the same on the server.
 */
import {
  type DocSearchResult,
  type DocSection,
  headingId,
  localisedDocPath,
  sitemap,
} from "@repo/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Marked } from "../answers/ui";
import "./docs.css";

export const contactHref: string = sitemap.contact;
export const sectionId = (name: string) => `section-${headingId(name)}`;

/**
 * A search box that opens the docs index with the results. "/" focuses it
 * from anywhere on the page. A plain GET form, so it works before the
 * scripts load.
 */
export function DocsSearchForm({ autoFocusKey = true }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    if (!autoFocusKey) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      // Only the box that's on screen (the sidebar's is hidden on phones).
      if (!input.current?.offsetParent) return;
      event.preventDefault();
      input.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [autoFocusKey]);
  return (
    <search>
      <form
        action="/docs"
        method="get"
        className="docs-search"
        onSubmit={(event) => {
          event.preventDefault();
          const q = input.current?.value.trim();
          void navigate({ to: "/docs", search: { q: q || undefined } });
        }}
      >
        <label htmlFor={id} className="sr-only">
          Search the docs
        </label>
        <Search aria-hidden="true" size={16} className="flex-none" />
        <input
          ref={input}
          id={id}
          name="q"
          type="search"
          placeholder="Search the docs"
          autoComplete="off"
          enterKeyHint="search"
        />
        <span aria-hidden="true" className="docs-key">
          /
        </span>
      </form>
    </search>
  );
}

/** Every doc by section, the one being read marked. */
export function DocsNav({
  sections,
  current,
  language = null,
}: {
  sections: DocSection[];
  current?: string;
  /** On a translation (PRD 60): the docs translated into its language. */
  language?: string | null;
}) {
  return (
    <nav aria-label="All docs" className="docs-nav">
      {sections.map((section) => (
        <div key={section.name}>
          <p className="site-kicker t-sm" style={{ color: "var(--muted)" }}>
            {section.name}
          </p>
          <ul className="t-sm">
            {section.docs.map((doc) => (
              <li key={doc.slug}>
                <Link
                  to={localisedDocPath(language, doc.slug)}
                  aria-current={doc.slug === current ? "page" : undefined}
                >
                  {doc.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** A search result: the doc, the section it sits under, the matching line. */
export function ResultRow({
  result,
  words,
}: {
  result: DocSearchResult;
  words: string[];
}) {
  return (
    <li>
      <Link
        to="/docs/$slug"
        params={{ slug: result.slug }}
        hash={result.heading?.id}
        className="answers-row"
      >
        <span className="flex min-w-0 flex-col gap-2">
          <span className="answers-question t-h5">
            <Marked text={result.title} words={words} />
          </span>
          {result.heading && (
            <span className="t-sm" style={{ color: "var(--muted)" }}>
              Under “<Marked text={result.heading.text} words={words} />”
            </span>
          )}
          <span className="t-body" style={{ color: "var(--muted)" }}>
            <Marked text={result.excerpt} words={words} />
          </span>
        </span>
        <span className="pt-1 @max-[810px]/page:pt-0">
          <span
            className="t-tag whitespace-nowrap rounded-[1px] px-1.5 py-1"
            style={{ background: "var(--ink-2)", color: "var(--lime)" }}
          >
            {result.section}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** A card that leads somewhere: a title, a line and an arrow. */
export function LeadCard({
  kicker,
  title,
  text,
  to,
  external = false,
  back = false,
}: {
  kicker: string;
  title: string;
  text?: string;
  to: string;
  /** Served by the API, not the app: a full page load. */
  external?: boolean;
  /** Leads back (the previous doc): the arrow points left. */
  back?: boolean;
}) {
  const body = (
    <>
      <span className="t-sm" style={{ color: "var(--muted)" }}>
        {kicker}
      </span>
      <span className="t-h6 flex items-center gap-2">
        {back && (
          <ArrowLeft aria-hidden="true" size={18} className="docs-arrow" />
        )}
        {title}
        {!back && (
          <ArrowRight aria-hidden="true" size={18} className="docs-arrow" />
        )}
      </span>
      {text && (
        <span className="t-sm" style={{ color: "var(--muted)" }}>
          {text}
        </span>
      )}
    </>
  );
  return external ? (
    <a href={to} className="docs-card">
      {body}
    </a>
  ) : (
    <Link to={to} className="docs-card" data-back={back || undefined}>
      {body}
    </Link>
  );
}
