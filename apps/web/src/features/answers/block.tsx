/*
 * AnswerCards (PRD 34): the newest published answers as cards, optionally
 * from one topic, with a link to the library. A page block like any other,
 * so it can sit on the pricing page, a feature page or the home page. In the
 * reference's language: a centred Tanker title, then whitesmoke cards on 8px
 * corners with the topic, the question and its first line.
 */
import { firstSentence } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { Section } from "../site/blocks/pages/shared";
import { MarketingHead } from "../site/blocks/solutions";
import { ELink, Reveal, useEditing } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { formatDay } from "./format";
import { libraryOptions } from "./queries";
import "./answers.css";

export type AnswerCardsProps = {
  kicker?: string;
  title?: string;
  /** a topic's address, such as "pricing"; empty for every topic */
  topic?: string;
  count?: number;
  link?: { label?: string; href?: string };
};

function AnswerCardsView({ topic = "", count = 3 }: AnswerCardsProps) {
  const editing = useEditing();
  const { data, isPending } = useQuery(
    libraryOptions({
      topic: topic.trim() || undefined,
      limit: Math.max(1, count),
    }),
  );
  const answers = data?.answers ?? [];
  // Visitors never see an empty section; the editor says why it's empty.
  if (!editing && !isPending && answers.length === 0) return null;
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
        <ul
          className="answers-cards"
          // Fewer answers than columns (a small topic) fill the row.
          data-count={Math.min(answers.length, 3) || undefined}
        >
          {answers.map((answer, index) => (
            <li key={answer.slug} className="flex">
              <Reveal delay={(index % 3) * 0.1} className="flex w-full">
                <Link
                  to="/answers/$slug"
                  params={{ slug: answer.slug }}
                  className="answers-post"
                >
                  <span className="answers-meta">
                    {answer.topics[0] && (
                      <>
                        <span>{answer.topics[0].name}</span>
                        <span aria-hidden="true" className="mk-crumbs-dot" />
                      </>
                    )}
                    <span>
                      {formatDay(answer.updatedAt)} · {answer.readingMinutes}{" "}
                      min read
                    </span>
                  </span>
                  <span className="t-h5 answers-post-title">
                    {answer.question}
                  </span>
                  <span className="t-body text-(--dark-text)">
                    {firstSentence(answer.shortAnswer)}
                  </span>
                  <span className="t-h6 answers-post-more">
                    Read the answer
                    <ArrowUpRight aria-hidden="true" size={18} />
                  </span>
                </Link>
              </Reveal>
            </li>
          ))}
          {editing && !isPending && answers.length === 0 && (
            <li className="answers-card t-body col-span-full p-8">
              No published answers{topic ? ` in “${topic}”` : ""} yet. Visitors
              won't see this section until there are some.
            </li>
          )}
        </ul>
      </div>
    </Section>
  );
}

export const AnswerCards = defineBlock(AnswerCardsView, {
  label: "Answer cards",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "topic", label: "Topic address (empty for all)" },
    { type: "number", key: "count", label: "Answers", min: 1, max: 9 },
    { type: "link", key: "link", label: "Button" },
  ],
});
