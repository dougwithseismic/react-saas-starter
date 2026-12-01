/*
 * The Glossary block (PRD 96): a few terms as cards (the latest, one
 * topic's, or ones picked by hand) with a link to /glossary, or every term
 * A–Z in two columns. Like Answer cards, a page block like any other; the
 * page's loader fetches the glossary when a page has one, so it renders on
 * the server. Visitors never see it empty, loading or failed; the editor
 * says why it is.
 */
import { type GlossaryCard, glossaryLetter } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Section } from "../site/blocks/pages/shared";
import { MarketingHead } from "../site/blocks/solutions";
import { ELink, Reveal, useEditing } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { glossaryIndexOptions } from "./queries";
import { TermCards } from "./ui";
import "../answers/answers.css";
import "./glossary.css";

export type GlossaryBlockProps = {
  kicker?: string;
  title?: string;
  /** "cards": a few terms; "list": every term, A–Z */
  show?: "cards" | "list";
  /** Which terms the cards show */
  pick?: "latest" | "topic" | "picked";
  /** a topic's address, for pick "topic" */
  topic?: string;
  count?: number;
  /** For pick "picked": the terms' addresses, in order */
  terms?: { slug?: string }[];
  link?: { label?: string; href?: string };
};

/** The terms the block shows, from the whole published glossary. */
export function blockTerms(
  all: GlossaryCard[],
  {
    show = "cards",
    pick = "latest",
    topic = "",
    count = 3,
    terms = [],
  }: GlossaryBlockProps,
) {
  if (show === "list") return all;
  const limit = Math.min(Math.max(1, count), 12);
  if (pick === "picked")
    return terms
      .map((item) => all.find((term) => term.slug === item.slug))
      .filter((term): term is GlossaryCard => Boolean(term))
      .slice(0, 12);
  const from =
    pick === "topic" && topic.trim()
      ? all.filter((term) =>
          term.topics.some((item) => item.slug === topic.trim()),
        )
      : all;
  // Latest: the most recently published first.
  return [...from]
    .sort(
      (a, b) =>
        b.publishedAt.localeCompare(a.publishedAt) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, limit);
}

/** Why the editor's block is empty, in a sentence. */
function emptyReason(total: number, props: GlossaryBlockProps) {
  if (total === 0)
    return "No published terms yet. Write some in Admin → Glossary; visitors won't see this section until there are some.";
  if (props.show !== "list" && props.pick === "picked")
    return "No terms picked. Add them under Terms in the panel; visitors won't see this section until there are some.";
  if (props.show !== "list" && props.pick === "topic")
    return props.topic?.trim()
      ? `No published terms in “${props.topic}”. Visitors won't see this section until there are some.`
      : "Type a topic's address in the panel, such as “pricing”.";
  return "Nothing to show yet.";
}

function GlossaryBlockView(props: GlossaryBlockProps) {
  const editing = useEditing();
  const { data, isPending, isError } = useQuery(glossaryIndexOptions({}));
  const all = data?.terms ?? [];
  const terms = blockTerms(all, props);
  // Loading, failed or empty, visitors see no section at all.
  if (!editing && terms.length === 0) return null;
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead text={false}>
          <ELink
            path="link"
            variant="outline-dark"
            className="mk-btn answers-cards-link"
          />
        </MarketingHead>
        {terms.length === 0 ? (
          editing &&
          !isPending && (
            <p className="answers-card t-body p-8" data-testid="glossary-empty">
              {isError && !data
                ? "The glossary couldn't load. The terms show here once it does."
                : emptyReason(data?.total ?? 0, props)}
            </p>
          )
        ) : props.show === "list" ? (
          <ul className="glossary-block-list" aria-label="Terms A to Z">
            {terms.map((term, index) => {
              const letter = glossaryLetter(term.name);
              const body = (
                <>
                  <span className="t-h6">{term.name}</span>
                  <span className="t-sm text-(--dark-text)">
                    {term.aliases[0] ?? letter}
                  </span>
                </>
              );
              return (
                <li key={term.slug}>
                  <Reveal delay={Math.min(index, 8) * 0.03}>
                    {editing ? (
                      <span>{body}</span>
                    ) : (
                      <Link to="/glossary/$slug" params={{ slug: term.slug }}>
                        {body}
                      </Link>
                    )}
                  </Reveal>
                </li>
              );
            })}
          </ul>
        ) : (
          <TermCards terms={terms} editor={editing} />
        )}
      </div>
    </Section>
  );
}

export const glossaryBlockDefaults: GlossaryBlockProps = {
  kicker: "Glossary",
  title: "The words we use, in plain English.",
  show: "cards",
  pick: "latest",
  topic: "",
  count: 3,
  terms: [],
  link: { label: "Every term", href: "/glossary" },
};

export const GlossaryBlock = defineBlock(GlossaryBlockView, {
  label: "Glossary",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    {
      type: "choice",
      key: "show",
      label: "Show",
      options: [
        ["cards", "A few"],
        ["list", "All, A–Z"],
      ],
    },
    {
      type: "choice",
      key: "pick",
      label: "Cards",
      options: [
        ["latest", "Latest"],
        ["topic", "A topic"],
        ["picked", "Picked"],
      ],
    },
    { type: "text", key: "topic", label: "Topic address" },
    { type: "number", key: "count", label: "Terms", min: 1, max: 12 },
    {
      type: "list",
      key: "terms",
      label: "Terms",
      title: "slug",
      fields: [{ type: "term", key: "slug", label: "Term" }],
      make: () => ({ slug: "" }),
      max: 12,
    },
    { type: "link", key: "link", label: "Button" },
  ],
});
