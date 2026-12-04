/*
 * /docs (PRD 40): every public doc by section, and a search that lists the
 * matching docs with the line that matched. The search lives in the address,
 * so the server renders a shared search too.
 */
import {
  apiReferencePath,
  type DocSection,
  docsChangesFeedPath,
  docsChangesPath,
  docsCopy,
  sitemap,
} from "@repo/contracts";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowRight, Rss } from "lucide-react";
import { useCallback } from "react";
import { formatDay, plural } from "../answers/format";
import { SearchBox } from "../answers/library-view";
import { AnswersFrame } from "../answers/site-frame";
import { BOTTOM, searchWords, TOP } from "../answers/ui";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { docsIndexOptions, docsSearchOptions } from "./queries";
import { searchable } from "./routes";
import { contactHref, LeadCard, ResultRow, sectionId } from "./ui";

const route = getRouteApi("/docs");

function Sections({ sections }: { sections: DocSection[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-16 gap-y-14 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-y-10">
      {sections.map((section, index) => (
        <section
          key={section.name}
          id={sectionId(section.name)}
          aria-labelledby={`${sectionId(section.name)}-title`}
          className="scroll-mt-28"
        >
          <p className="docs-section-number t-sm">
            {String(index + 1).padStart(2, "0")}
          </p>
          <h2
            id={`${sectionId(section.name)}-title`}
            className="t-h4 mt-2 text-(--neutral)"
          >
            {section.name}
          </h2>
          <ul className="mt-5">
            {section.docs.map((doc) => (
              <li key={doc.slug}>
                <Link
                  to="/docs/$slug"
                  params={{ slug: doc.slug }}
                  className="docs-row"
                >
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <span className="docs-title t-h6 text-(--neutral)">
                      {doc.title}
                    </span>
                    <span className="t-sm" style={{ color: "var(--muted)" }}>
                      {doc.summary}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    size={18}
                    className="docs-arrow mt-1"
                    style={{ color: "var(--muted)" }}
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function DocsIndexPage() {
  const { q } = route.useSearch();
  const navigate = route.useNavigate();
  const term = searchable(q);
  const { sections, updatedAt } = useSuspenseQuery(docsIndexOptions()).data;
  const results = useQuery({
    ...docsSearchOptions(term ?? ""),
    enabled: Boolean(term),
  });
  const onSearch = useCallback(
    (next: string | undefined) =>
      void navigate({ search: { q: next }, replace: true }),
    [navigate],
  );
  const count = sections.reduce((sum, section) => sum + section.docs.length, 0);
  const found = term ? (results.data?.results ?? []) : [];
  const searching = Boolean(term) && (results.isFetching || !results.data);
  const words = searchWords(term);
  return (
    <AnswersFrame>
      <div className={cx(WRAP, TOP, BOTTOM)}>
        <div className="mx-auto max-w-[1120px]">
          <header className="site-appear max-w-[820px]">
            <p className="site-kicker t-sm" style={{ color: "var(--muted)" }}>
              {docsCopy.kicker}
            </p>
            <h1 className="t-h1 mt-5 text-(--neutral) @max-[810px]/page:text-[40px]">
              {docsCopy.title}
            </h1>
            <p
              className="t-lg mt-5 max-w-[620px]"
              style={{ color: "var(--muted)" }}
            >
              {docsCopy.lead}
            </p>
            {updatedAt && (
              <p
                className="t-sm mt-6 flex flex-wrap items-center gap-x-3 gap-y-1"
                style={{ color: "var(--muted)" }}
              >
                <span>
                  Last changed{" "}
                  <time dateTime={updatedAt}>{formatDay(updatedAt)}</time>
                </span>
                <span aria-hidden="true">·</span>
                <Link to={docsChangesPath} className="docs-feed">
                  What changed
                </Link>
                <span aria-hidden="true">·</span>
                <a href={docsChangesFeedPath} className="docs-feed">
                  <Rss aria-hidden="true" size={14} /> RSS
                </a>
              </p>
            )}
          </header>
          {count > 0 && (
            <div
              className="site-appear mt-10 max-w-[720px] @max-[810px]/page:mt-8"
              style={{ "--appear-delay": "0.1s" } as React.CSSProperties}
            >
              <SearchBox
                q={q}
                onSearch={onSearch}
                label={`Search ${plural(count, "doc")}`}
              />
            </div>
          )}
          <div className="mt-14 @max-[810px]/page:mt-10">
            {term ? (
              <section
                aria-label="Search results"
                aria-busy={searching}
                className="max-w-[880px] transition-opacity duration-200"
                style={{ opacity: searching && found.length ? 0.55 : 1 }}
              >
                <p
                  className="t-sm mb-3"
                  style={{ color: "var(--muted)" }}
                  aria-live="polite"
                >
                  {searching && !found.length
                    ? "Searching…"
                    : `${plural(found.length, "doc")} for “${term}”`}
                </p>
                {found.length > 0 ? (
                  <ul>
                    {found.map((result) => (
                      <ResultRow
                        key={result.slug}
                        result={result}
                        words={words}
                      />
                    ))}
                  </ul>
                ) : (
                  !searching && (
                    <div
                      className="flex flex-col items-start gap-5 border-(--line) border-t py-12"
                      role="status"
                    >
                      <div>
                        <p className="t-h4 text-(--neutral)">
                          No docs mention “{term}”
                        </p>
                        <p
                          className="t-body mt-2"
                          style={{ color: "var(--muted)" }}
                        >
                          Try fewer or different words, or browse the sections.
                          If it isn't covered, ask us and we'll add it.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onSearch(undefined)}
                          className="site-btn t-btn"
                          data-variant="dark"
                        >
                          Show every doc
                        </button>
                        <Link
                          to={contactHref}
                          className="site-btn t-btn"
                          data-variant="outline-dark"
                        >
                          Ask a question
                        </Link>
                      </div>
                    </div>
                  )
                )}
              </section>
            ) : count > 0 ? (
              <Sections sections={sections} />
            ) : (
              <div className="border-(--line) border-t py-12">
                <p className="t-h4 text-(--neutral)">No docs yet</p>
                <p className="t-body mt-2" style={{ color: "var(--muted)" }}>
                  The first docs are on their way. Until then, ask us anything.
                </p>
              </div>
            )}
          </div>
          <aside
            aria-label="More help"
            className="mt-20 grid grid-cols-3 gap-4 @max-[1280px]/page:mt-16 @max-[810px]/page:grid-cols-1"
          >
            <LeadCard
              kicker="For developers"
              title="API reference"
              text="Every route, with its request and response, to try in the browser."
              to={apiReferencePath}
              external
            />
            <LeadCard
              kicker="What's new"
              title="Changelog"
              text="What changed and when, newest first."
              to={sitemap.changelog}
            />
            <LeadCard
              kicker="Still stuck?"
              title="Ask a question"
              text="We answer, and add what was missing to the docs."
              to={contactHref}
            />
          </aside>
        </div>
      </div>
    </AnswersFrame>
  );
}
