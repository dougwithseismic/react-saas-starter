/*
 * The pieces the answers pages share: the byline avatar, list rows, topic
 * chips, breadcrumbs and the next-step card. Plain components with router
 * links and CSS-only motion, so they render the same on the server.
 */
import {
  type AnswerCard,
  type AuthorRef,
  answersPath,
  firstSentence,
  type NextStep,
  sitemap,
  type TopicCount,
  topicPath,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";
import { Frame } from "../site/blocks/pages/shared";
import { ButtonArrow } from "../site/kit/glyph";
import { formatDay } from "./format";
import "../site/kit/site.css";
import "./answers.css";

/** Where "Ask a question" goes: the site's contact page. */
export const contactHref: string = sitemap.contact;

/** Section rhythm for the answers pages: 96 / 64 / 40 at the top. */
export const TOP = "pt-24 @max-[1280px]/page:pt-16 @max-[810px]/page:pt-10";
export const BOTTOM =
  "pb-[132px] @max-[1280px]/page:pb-24 @max-[810px]/page:pb-16";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

/** The author's photo, or their initials on lime. */
export function Avatar({
  author,
  size = 44,
}: {
  author: Pick<AuthorRef, "name" | "photoUrl">;
  size?: number;
}) {
  if (author.photoUrl)
    return (
      <img
        src={author.photoUrl}
        alt=""
        width={size}
        height={size}
        className="flex-none rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  return (
    <span
      aria-hidden="true"
      className="flex flex-none items-center justify-center rounded-full font-medium"
      style={{
        width: size,
        height: size,
        background: "var(--lime)",
        color: "var(--ink-2)",
        fontSize: size * 0.36,
      }}
    >
      {initials(author.name)}
    </span>
  );
}

/** The words of the search marked in a line of text. */
export function Marked({ text, words }: { text: string; words: string[] }) {
  if (words.length === 0) return <>{text}</>;
  const pattern = new RegExp(
    `(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  return (
    <>
      {text.split(pattern).map((part, i) =>
        i % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: split parts have no ids
          <mark key={i}>{part}</mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: split parts have no ids
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export const searchWords = (q?: string) =>
  (q ?? "")
    .split(/\s+/)
    .filter((word) => word.length > 1)
    .slice(0, 8);

/** A row in a list of answers: the question, its first line, topic, date. */
export function AnswerRow({
  answer,
  words = [],
  showTopic = true,
  language = null,
}: {
  answer: AnswerCard;
  words?: string[];
  showTopic?: boolean;
  /** On a translation (PRD 60): link to the answer in its language. */
  language?: string | null;
}) {
  const topic = answer.topics[0];
  const link = language
    ? ({
        to: "/$lang/answers/$slug",
        params: { lang: language, slug: answer.slug },
      } as const)
    : ({ to: "/answers/$slug", params: { slug: answer.slug } } as const);
  return (
    <li>
      <Link {...link} className="answers-row">
        <span className="flex min-w-0 flex-col gap-2">
          <span className="answers-question t-h5">
            <Marked text={answer.question} words={words} />
          </span>
          <span className="t-body" style={{ color: "var(--muted)" }}>
            <Marked text={firstSentence(answer.shortAnswer)} words={words} />
          </span>
        </span>
        <span
          className="t-sm flex items-start gap-3 whitespace-nowrap pt-1 @max-[810px]/page:pt-0"
          style={{ color: "var(--muted)" }}
        >
          {showTopic && topic && (
            <span
              className="t-tag rounded-[1px] px-1.5 py-1"
              style={{ background: "var(--ink-2)", color: "var(--lime)" }}
            >
              {topic.name}
            </span>
          )}
          <time dateTime={answer.updatedAt} className="pt-0.5">
            {formatDay(answer.updatedAt)}
          </time>
        </span>
      </Link>
    </li>
  );
}

/** Every topic as a chip with its count; "All" goes back to the library. */
export function TopicChips({
  topics,
  total,
  current,
}: {
  topics: TopicCount[];
  total: number;
  current?: string;
}) {
  if (topics.length === 0) return null;
  return (
    <nav aria-label="Topics" className="flex flex-wrap gap-2">
      <Link
        to="/answers"
        className="answers-chip"
        data-active={current === undefined || undefined}
      >
        All <span className="answers-count">{total}</span>
      </Link>
      {topics.map((topic) => (
        <Link
          key={topic.slug}
          to="/topics/$slug"
          params={{ slug: topic.slug }}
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

/** Answers › Topic: where this page sits, as links. */
export function Breadcrumbs({
  trail,
}: {
  trail: { name: string; to: string }[];
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol
        className="t-sm flex flex-wrap items-center gap-1.5"
        style={{ color: "var(--muted)" }}
      >
        {trail.map((crumb, i) => (
          <li key={crumb.to} className="flex items-center gap-1.5">
            {i > 0 && <ChevronRight aria-hidden="true" size={14} />}
            <Link to={crumb.to} className="hover:text-(--ink)">
              {crumb.name}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export const libraryCrumb = { name: "Answers", to: answersPath };
export const topicCrumb = (topic: { name: string; slug: string }) => ({
  name: topic.name,
  to: topicPath(topic.slug),
});

/** Every answer ends somewhere: a lime card with one button. */
export function NextStepCard({ step }: { step: NextStep }) {
  const internal = step.href.startsWith("/") && !step.href.startsWith("//");
  const label = (
    <>
      {step.label}
      <ButtonArrow />
    </>
  );
  const className =
    "site-btn t-btn pages-cta-btn pages-btn-phone mt-5 self-start";
  return (
    <Frame deep>
      <aside
        aria-label="Next step"
        className="flex flex-col rounded-[2px] p-8 @max-[1280px]/page:p-6"
        style={{ background: "var(--lime)", color: "var(--ink)" }}
      >
        <p className="site-kicker t-sm">Next step</p>
        {step.text && <p className="t-h4 mt-3 max-w-[560px]">{step.text}</p>}
        {internal ? (
          <Link to={step.href} data-variant="dark" className={className}>
            {label}
          </Link>
        ) : (
          <a href={step.href} data-variant="dark" className={className}>
            {label}
          </a>
        )}
      </aside>
    </Frame>
  );
}

/** A titled list of answers, or nothing when there are none. */
export function AnswerList({
  answers,
  words,
  showTopic,
  language,
}: {
  answers: AnswerCard[];
  words?: string[];
  showTopic?: boolean;
  language?: string | null;
}) {
  return (
    <ul className="flex flex-col">
      {answers.map((answer) => (
        <AnswerRow
          key={answer.slug}
          answer={answer}
          words={words}
          showTopic={showTopic}
          language={language}
        />
      ))}
    </ul>
  );
}
