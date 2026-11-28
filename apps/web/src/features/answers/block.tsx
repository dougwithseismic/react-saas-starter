/*
 * AnswerCards (PRD 34): the newest published answers as cards, optionally
 * from one topic, with a link to the library. A page block like any other,
 * so it can sit on the pricing page, a feature page or the home page.
 */
import { firstSentence } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cx, PAD_Y, Section, WRAP } from "../site/blocks/pages/shared";
import { ELink, EText, Reveal, useEditing } from "../site/kit/editable";
import { defineBlock, Kicker } from "../site/kit/ui";
import { formatDay } from "./format";
import { libraryOptions } from "./queries";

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
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <div className="flex items-end justify-between gap-10 @max-[810px]/page:flex-col @max-[810px]/page:items-start @max-[810px]/page:gap-5">
          <div className="max-w-[720px]">
            <Kicker path="kicker" />
            <EText
              path="title"
              as="h2"
              multiline
              className="t-h2 mt-5"
              style={{ color: "var(--ink-2)" }}
            />
          </div>
          <ELink
            path="link"
            variant="outline-dark"
            className="pages-btn-phone"
          />
        </div>
        <ul
          className={cx(
            "mt-14 grid gap-[2px] rounded-[4px] p-[2px] pb-3 @max-[1280px]/page:mt-10 @max-[810px]/page:mt-8 @max-[810px]/page:grid-cols-1",
            // Fewer answers than columns (a small topic) fill the row.
            answers.length >= 3
              ? "grid-cols-3 @max-[1280px]/page:grid-cols-2"
              : answers.length === 2
                ? "grid-cols-2"
                : "grid-cols-1",
          )}
          style={{ background: "var(--line)" }}
        >
          {answers.map((answer, index) => (
            <li key={answer.slug} className="flex">
              <Reveal delay={(index % 3) * 0.1} className="flex w-full">
                <Link
                  to="/answers/$slug"
                  params={{ slug: answer.slug }}
                  className="group flex w-full flex-col gap-4 rounded-[2px] bg-white p-8 transition-colors hover:bg-(--mint) @max-[1280px]/page:p-6"
                >
                  {answer.topics[0] && (
                    <span
                      className="t-tag self-start rounded-[1px] px-1.5 py-1"
                      style={{
                        background: "var(--ink-2)",
                        color: "var(--lime)",
                      }}
                    >
                      {answer.topics[0].name}
                    </span>
                  )}
                  <span className="t-h4 group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
                    {answer.question}
                  </span>
                  <span className="t-body" style={{ color: "var(--muted)" }}>
                    {firstSentence(answer.shortAnswer)}
                  </span>
                  <span
                    className="t-sm mt-auto pt-2"
                    style={{ color: "var(--muted)" }}
                  >
                    {formatDay(answer.updatedAt)} · {answer.readingMinutes} min
                    read
                  </span>
                </Link>
              </Reveal>
            </li>
          ))}
          {editing && !isPending && answers.length === 0 && (
            <li
              className="col-span-full rounded-[2px] bg-white p-8 t-body"
              style={{ color: "var(--muted)" }}
            >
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
