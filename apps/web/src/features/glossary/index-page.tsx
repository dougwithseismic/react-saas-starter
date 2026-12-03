/*
 * /glossary (PRD 96): the dark hero with a search that filters as you type
 * (the search goes in ?q=, and the page asks not to be indexed while one is
 * on), topic chips with their counts, the A–Z bar with empty letters greyed
 * out, then every term under its letter with its short definition; with a
 * search, the best matches first instead. The whole glossary is loaded
 * once; search and topics filter it in the page with the server's own
 * rules, so aliases match ("MRR" finds its term). At /<code>/glossary
 * (part B) it lists the terms translated into that language, linking to
 * their translations.
 */
import { searchGlossary, termKey } from "@repo/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { analytics } from "../../lib/analytics";
import { plural } from "../answers/format";
import { SearchBox } from "../answers/library-view";
import { AnswersFrame } from "../answers/site-frame";
import { AnswersHero, contactHref, Roll, searchWords } from "../answers/ui";
import { glossaryCopy, glossaryIntro } from "./copy";
import { glossaryLink } from "./paths";
import { glossaryIndexOptions } from "./queries";
import { glossarySearch } from "./search";
import { GlossaryTopicChips, LetterBar, TermRow, TermsByLetter } from "./ui";

export default function GlossaryIndexPage() {
  // Either /glossary or /$lang/glossary: both read ?q= and ?topic=.
  const language = useParams({ strict: false }).lang ?? null;
  const { q, topic } = glossarySearch.parse(useSearch({ strict: false }));
  const navigate = useNavigate();
  const index = useSuspenseQuery(glossaryIndexOptions({}, language)).data;
  // Whether this visitor typed a search: one that came in the address (a
  // shared link, back) isn't theirs.
  const typed = useRef(false);
  const onSearch = useCallback(
    (next: string | undefined) => {
      typed.current = true;
      void navigate({
        to: ".",
        search: ((search: Record<string, unknown>) => ({
          ...search,
          q: next,
        })) as never,
        replace: true,
      });
    },
    [navigate],
  );
  const known = index.topics.some((item) => item.slug === topic);
  const inTopic = useMemo(
    () =>
      known
        ? index.terms.filter((term) =>
            term.topics.some((item) => item.slug === topic),
          )
        : index.terms,
    [index.terms, topic, known],
  );
  const terms = useMemo(() => searchGlossary(inTopic, q), [inTopic, q]);
  const words = searchWords(q);
  const searching = termKey(q ?? "").length > 0;
  const found = useRef(terms.length);
  found.current = terms.length;

  // What visitors look for, once they stop typing: the ones that found
  // nothing are the terms to write next (Admin → Glossary). Only what they
  // typed, written the way the glossary compares names, so "MRR" and
  // "mrr" count as one; a topic chip isn't a new search.
  useEffect(() => {
    const key = termKey(q ?? "");
    if (!typed.current || key.length < 2) return;
    const timer = setTimeout(
      () =>
        analytics.track("glossary_searched", {
          q: key.slice(0, 100),
          results: found.current,
        }),
      1200,
    );
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <AnswersFrame language={language} alternates={index.alternates}>
      <div className="glossary">
        <AnswersHero
          crumbs={<p className="mk-crumbs">{glossaryCopy.kicker}</p>}
          title={glossaryCopy.heading}
          lead={glossaryIntro(index.total)}
        >
          {index.total > 0 && (
            <div className="answers-hero-search">
              <SearchBox
                q={q}
                onSearch={onSearch}
                dark
                label={glossaryCopy.search}
              />
            </div>
          )}
        </AnswersHero>
        <div className="mk-section site-wrap">
          <div className="answers-column">
            {index.total === 0 ? (
              <div className="answers-empty">
                <p className="t-h4">No terms yet</p>
                <p className="t-body mt-2 text-(--dark-text)">
                  Definitions of the words this site uses are on their way.
                  Until then, ask us what anything means.
                </p>
                <Link
                  to={contactHref}
                  className="site-btn mk-btn"
                  data-variant="accent"
                >
                  <Roll>Ask a question</Roll>
                </Link>
              </div>
            ) : (
              <>
                <GlossaryTopicChips
                  topics={index.topics}
                  total={index.total}
                  current={known ? topic : undefined}
                  q={q}
                  language={language}
                />
                {!searching && <LetterBar terms={terms} />}
                <p className="answers-tally" aria-live="polite">
                  <span>
                    {q
                      ? `${plural(terms.length, "term")} for “${q}”`
                      : plural(terms.length, "term")}
                  </span>
                </p>
                {terms.length === 0 ? (
                  <div className="answers-empty" role="status">
                    <div>
                      <p className="t-h4">No terms match “{q}”</p>
                      <p className="t-body mt-2 text-(--dark-text)">
                        Try fewer letters or another word
                        {known ? ", or look in every topic" : ""}. If it's a
                        term you expected here, ask us and we'll define it.
                      </p>
                    </div>
                    <div>
                      <Link
                        {...glossaryLink(language)}
                        className="site-btn mk-btn"
                        data-variant="accent"
                      >
                        <Roll>Show every term</Roll>
                      </Link>
                      <Link
                        to={contactHref}
                        className="site-btn mk-btn"
                        data-variant="outline-dark"
                      >
                        <Roll>Ask us</Roll>
                      </Link>
                    </div>
                  </div>
                ) : searching ? (
                  // The best matches first: names that start with it, then
                  // names that hold it, then the rest.
                  <ul className="glossary-rows" aria-label="Matching terms">
                    {terms.map((term) => (
                      <TermRow
                        key={term.slug}
                        term={term}
                        words={words}
                        language={language}
                      />
                    ))}
                  </ul>
                ) : (
                  <TermsByLetter
                    terms={terms}
                    words={words}
                    language={language}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </AnswersFrame>
  );
}
