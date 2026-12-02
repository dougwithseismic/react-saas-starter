/*
 * The pieces the answers pages share, in the reference's blog language: the
 * dark hero with its breadcrumb, the byline avatar, list rows, topic tags,
 * and the next-step card. Plain components with router links and CSS-only
 * motion, so they render the same on the server.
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
import { Fragment, type ReactNode } from "react";
import { ShortText } from "../markdown/short-text";
import { cx, HeroBadge } from "../site/blocks/pages/shared";
import { formatDay } from "./format";
import "../site/kit/site.css";
import "../site/blocks/marketing.css";
import "./answers.css";

/** Where "Ask a question" goes: the site's contact page. */
export const contactHref: string = sitemap.contact;

/**
 * Section rhythm for pages without a dark hero (the docs use it). The header
 * floats over the page, so the top leaves its space (--nav-space) first.
 */
export const TOP =
  "pt-[calc(var(--nav-space)+40px)] @max-[1280px]/page:pt-[calc(var(--nav-space)+24px)] @max-[810px]/page:pt-[calc(var(--nav-space)+8px)]";
export const BOTTOM =
  "pb-[132px] @max-[1280px]/page:pb-24 @max-[810px]/page:pb-16";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

/** The author's photo, or their initials on a pastel tile. */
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
        className="answers-avatar object-cover"
        style={{ width: size, height: size }}
      />
    );
  return (
    <span
      aria-hidden="true"
      className="answers-avatar flex items-center justify-center"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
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
          <span className="t-body answers-line">
            <Marked text={firstSentence(answer.shortAnswer)} words={words} />
          </span>
        </span>
        <span className="answers-meta">
          {showTopic && topic && (
            <>
              <span>{topic.name}</span>
              <span aria-hidden="true" className="mk-crumbs-dot" />
            </>
          )}
          <time dateTime={answer.updatedAt}>{formatDay(answer.updatedAt)}</time>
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
    <nav aria-label="Topics" className="answers-chips">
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

/** The dark hero's breadcrumb: links, then where this page is, dot-separated. */
export function HeroCrumbs({
  trail,
  current,
}: {
  trail: { name: string; to: string }[];
  current?: string;
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="mk-crumbs">
        {trail.map((crumb, i) => (
          <li key={crumb.to} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden="true" className="mk-crumbs-dot" />}
            <Link to={crumb.to}>{crumb.name}</Link>
          </li>
        ))}
        {current && (
          <li aria-current="page" className="flex items-center gap-2">
            {trail.length > 0 && (
              <span aria-hidden="true" className="mk-crumbs-dot" />
            )}
            {current}
          </li>
        )}
      </ol>
    </nav>
  );
}

/**
 * The answers pages' hero: the inner pages' dark band, with the breadcrumb,
 * the Tanker title and the mark after it, a line of text and anything under
 * them (the search, a byline). Flat in the editor's preview, which has no
 * site header to leave room for.
 */
export function AnswersHero({
  crumbs,
  title,
  titleClass = "t-hero",
  lead,
  leadFormat,
  children,
  flat = false,
}: {
  crumbs?: ReactNode;
  title: ReactNode;
  titleClass?: string;
  lead?: ReactNode;
  /** A bio's or description's format: "markdown" once formatted. */
  leadFormat?: string | null;
  children?: ReactNode;
  flat?: boolean;
}) {
  return (
    <header className={cx("pages-hero", flat && "answers-hero-flat")}>
      <div className="site-wrap">
        <div
          className={cx(
            "mk-hero-wrap",
            !flat && "site-appear site-appear-grow",
          )}
        >
          {crumbs && <div className="answers-hero-crumbs">{crumbs}</div>}
          <div className="mk-hero-title">
            <h1 className={titleClass}>{title}</h1>
            <HeroBadge />
          </div>
          {lead &&
            (typeof lead === "string" ? (
              <ShortText
                text={lead}
                format={leadFormat}
                className="t-lg mk-hero-text"
              />
            ) : (
              <p className="t-lg mk-hero-text">{lead}</p>
            ))}
          {children}
        </div>
      </div>
    </header>
  );
}

/** A button's label, rolling up to a copy of itself in hover (the kit's). */
export function Roll({ children }: { children: string }) {
  return (
    <span className="site-roll">
      <span className="site-roll-inner">
        <span>{children}</span>
        <span aria-hidden="true">{children}</span>
      </span>
    </span>
  );
}

export const libraryCrumb = { name: "Answers", to: answersPath };
export const topicCrumb = (topic: { name: string; slug: string }) => ({
  name: topic.name,
  to: topicPath(topic.slug),
});

/** Every answer ends somewhere: a near-black card with the orange button. */
export function NextStepCard({ step }: { step: NextStep }) {
  const internal = step.href.startsWith("/") && !step.href.startsWith("//");
  const label = <Roll>{step.label}</Roll>;
  const className = "site-btn mk-btn answers-next-btn";
  return (
    <aside aria-label="Next step" className="answers-next">
      <p className="site-kicker t-body">Next step</p>
      {step.text && <p className="t-h4 answers-next-text">{step.text}</p>}
      {internal ? (
        <Link to={step.href} data-variant="accent" className={className}>
          {label}
        </Link>
      ) : (
        <a href={step.href} data-variant="accent" className={className}>
          {label}
        </a>
      )}
    </aside>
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
