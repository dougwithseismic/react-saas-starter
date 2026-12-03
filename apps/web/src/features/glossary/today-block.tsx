/*
 * Term of the day (PRD 96, part B): one published term a day, the same for
 * every visitor, with a link to its page. The server picks it for the date
 * in the site's time zone and the page's loader fetches it, so it renders on
 * the server and hydration shows the same term. Visitors never see it
 * empty, loading or failed; the editor says why it is.
 */
import type { GlossaryTodayCard } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { Section } from "../site/blocks/pages/shared";
import { MarketingHead } from "../site/blocks/solutions";
import { EText, useEditing } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { glossaryTodayOptions } from "./queries";
import "../answers/answers.css";
import "./glossary.css";
import "./today.css";

export type TermOfTheDayProps = {
  kicker?: string;
  title?: string;
  /** A topic's address: only its terms take a turn. Blank is every term. */
  topic?: string;
  linkLabel?: string;
};

export const termOfTheDayDefaults = {
  kicker: "Glossary",
  title: "Term of the day",
  topic: "",
  linkLabel: "Read the full definition",
} satisfies TermOfTheDayProps;

/** "Thursday 3 December", for a "2026-12-03" date: the same everywhere. */
export function todayWords(date: string) {
  const at = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(at);
}

/**
 * The day's term as a card: its name, what else it's called, its short
 * definition and a link to its page; the whole card is the link's target.
 * Plain, with a router link, so other glossary pages can show it too.
 */
export function TermOfTheDayCard({
  term,
  date,
  label = "Read the full definition",
  editor = false,
}: {
  term: GlossaryTodayCard;
  /** The day it's for ("2026-12-03"), shown above the name. */
  date?: string;
  /** The link's words: text, or the block's editable label. */
  label?: ReactNode;
  /** On the canvas: the card doesn't navigate. */
  editor?: boolean;
}) {
  const day = date ? todayWords(date) : "";
  const link = (
    <>
      {label}
      <ArrowUpRight aria-hidden="true" size={18} />
    </>
  );
  return (
    <article className="glossary-today" data-testid="glossary-today">
      <div className="glossary-today-body">
        {day && (
          <p className="glossary-today-date">
            <time dateTime={date}>{day}</time>
          </p>
        )}
        <h3 className="t-h3 glossary-today-name">{term.name}</h3>
        {term.aliases.length > 0 && (
          <p className="glossary-row-aka">
            Also called {term.aliases.join(", ")}
          </p>
        )}
        <p className="t-lg glossary-today-text">{term.shortDefinition}</p>
      </div>
      {editor ? (
        <span className="glossary-today-link t-body">{link}</span>
      ) : (
        <Link
          to="/glossary/$slug"
          params={{ slug: term.slug }}
          className="glossary-today-link t-body"
        >
          {link}
          <span className="sr-only">: {term.name}</span>
        </Link>
      )}
    </article>
  );
}

/** Why the editor's block is empty, in a sentence. */
function emptyReason(topic: string) {
  return topic
    ? `No published terms in “${topic}”. Visitors won't see this section until there are some.`
    : "No published terms yet. Write some in Admin → Glossary; visitors won't see this section until there are some.";
}

function TermOfTheDayView({ topic = "", linkLabel }: TermOfTheDayProps) {
  const editing = useEditing();
  const { data, isPending, isError } = useQuery(glossaryTodayOptions(topic));
  const term = data?.term ?? null;
  // Loading, failed or empty, visitors see no section at all.
  if (!editing && !term) return null;
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead text={false} />
        {term ? (
          <TermOfTheDayCard
            term={term}
            date={data?.date}
            editor={editing}
            label={
              editing ? (
                <EText path="linkLabel" placeholder="Link label" />
              ) : (
                linkLabel?.trim() || termOfTheDayDefaults.linkLabel
              )
            }
          />
        ) : (
          editing &&
          !isPending && (
            <p
              className="answers-card t-body p-8"
              data-testid="glossary-today-empty"
            >
              {isError && !data
                ? "The glossary couldn't load. Today's term shows here once it does."
                : emptyReason(topic.trim())}
            </p>
          )
        )}
      </div>
    </Section>
  );
}

export const TermOfTheDay = defineBlock(TermOfTheDayView, {
  label: "Term of the day",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    {
      type: "text",
      key: "topic",
      label: "Topic address",
      placeholder: "Every term",
    },
    { type: "text", key: "linkLabel", label: "Link label" },
  ],
});
