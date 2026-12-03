/*
 * The glossary's pieces (PRD 96) in the answers pages' language: a term's
 * row in the index, a term as a card (related terms, the Glossary block),
 * the A–Z bar and the topic chips. Plain components with router links, so
 * they render the same on the server.
 */
import {
  type GlossaryCard,
  type GlossaryTopicCount,
  glossaryLetter,
  glossaryLetters,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { Marked } from "../answers/ui";
import "./glossary.css";
import { glossaryLink, termLink } from "./paths";

export const letterId = (letter: string) =>
  letter === "#" ? "letter-other" : `letter-${letter.toLowerCase()}`;

/** A term in the index: its name, what else it's called, its definition. */
export function TermRow({
  term,
  words = [],
  language,
}: {
  term: GlossaryCard;
  words?: string[];
  /** On a translated page: the term's page in that language. */
  language?: string | null;
}) {
  return (
    <li>
      <Link {...termLink(term.slug, language)} className="glossary-row">
        <span className="glossary-row-name t-h5">
          <Marked text={term.name} words={words} />
        </span>
        <span className="glossary-row-text">
          {term.aliases.length > 0 && (
            <span className="glossary-row-aka">
              <Marked text={term.aliases.join(", ")} words={words} />
            </span>
          )}
          <span className="t-body">
            <Marked text={term.shortDefinition} words={words} />
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Terms grouped under their letters, each group an anchor for the A–Z bar. */
export function TermsByLetter({
  terms,
  words,
  language,
}: {
  terms: GlossaryCard[];
  words?: string[];
  language?: string | null;
}) {
  const groups = new Map<string, GlossaryCard[]>();
  for (const term of terms) {
    const letter = glossaryLetter(term.name);
    groups.set(letter, [...(groups.get(letter) ?? []), term]);
  }
  return (
    <div className="glossary-groups">
      {glossaryLetters
        .filter((letter) => groups.has(letter))
        .map((letter) => (
          <section
            key={letter}
            id={letterId(letter)}
            aria-labelledby={`${letterId(letter)}-title`}
            className="glossary-group"
          >
            <h2 id={`${letterId(letter)}-title`} className="glossary-letter">
              {letter}
            </h2>
            <ul className="glossary-rows">
              {groups.get(letter)?.map((term) => (
                <TermRow
                  key={term.slug}
                  term={term}
                  words={words}
                  language={language}
                />
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

/** A–Z: each letter jumps to its terms; letters with none are greyed out. */
export function LetterBar({ terms }: { terms: GlossaryCard[] }) {
  const used = new Set(terms.map((term) => glossaryLetter(term.name)));
  return (
    <nav aria-label="Terms by letter" className="glossary-letters">
      <ul>
        {glossaryLetters.map((letter) => (
          <li key={letter}>
            {used.has(letter) ? (
              <a href={`#${letterId(letter)}`} className="glossary-letter-link">
                {letter}
              </a>
            ) : (
              <span
                className="glossary-letter-link"
                aria-disabled="true"
                title={`No terms under ${letter}`}
              >
                {letter}
              </span>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Topics as chips with their counts; "All" shows every term. */
export function GlossaryTopicChips({
  topics,
  total,
  current,
  q,
  language,
}: {
  topics: GlossaryTopicCount[];
  total: number;
  current?: string;
  q?: string;
  /** On a translated index: the chips filter it. */
  language?: string | null;
}) {
  if (topics.length === 0) return null;
  const index = glossaryLink(language);
  return (
    <nav aria-label="Topics" className="answers-chips glossary-chips">
      <Link
        {...index}
        search={{ q }}
        className="answers-chip"
        data-active={current === undefined || undefined}
        aria-current={current === undefined ? "page" : undefined}
      >
        All <span className="answers-count">{total}</span>
      </Link>
      {topics.map((topic) => (
        <Link
          key={topic.slug}
          {...index}
          search={{ q, topic: topic.slug }}
          className="answers-chip"
          data-active={current === topic.slug || undefined}
          aria-current={current === topic.slug ? "page" : undefined}
        >
          {topic.name} <span className="answers-count">{topic.count}</span>
        </Link>
      ))}
    </nav>
  );
}

/** Terms as the blog's cards: related terms, and the Glossary block. */
export function TermCards({
  terms,
  editor = false,
}: {
  terms: GlossaryCard[];
  /** On the canvas: cards don't navigate. */
  editor?: boolean;
}) {
  return (
    <ul
      className="answers-cards"
      data-count={Math.min(terms.length, 3) || undefined}
    >
      {terms.map((term) => {
        const body = (
          <>
            <span className="t-h5">{term.name}</span>
            {term.aliases.length > 0 && (
              <span className="glossary-row-aka">
                {term.aliases.join(", ")}
              </span>
            )}
            <span className="t-body answers-line">{term.shortDefinition}</span>
            <span className="answers-post-more t-body">
              Read the definition <ArrowUpRight aria-hidden="true" size={18} />
            </span>
          </>
        );
        return (
          <li key={term.slug} className="flex">
            {editor ? (
              <span className="answers-post">{body}</span>
            ) : (
              <Link
                to="/glossary/$slug"
                params={{ slug: term.slug }}
                className="answers-post"
              >
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
