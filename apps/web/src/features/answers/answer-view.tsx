/*
 * An answer as visitors read it: breadcrumbs, the question, the highlighted
 * short answer, the byline, the body with "On this page" beside it on wide
 * screens, topics, the next step, the author and related answers. The
 * editor's live preview renders this same view from the draft.
 */
import { type AnswerPage, answerOutline } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { formatDay, updatedLater } from "./format";
import { AnswerMarkdown } from "./markdown";
import { OnThisPage } from "./outline";
import {
  AnswerList,
  Avatar,
  BOTTOM,
  Breadcrumbs,
  libraryCrumb,
  NextStepCard,
  TOP,
  topicCrumb,
} from "./ui";

export function AnswerView({
  page,
  preview = false,
  language = null,
}: {
  page: AnswerPage;
  /** In the editor: no motion, links don't leave the editor */
  preview?: boolean;
  /** A translation's language (PRD 60): related answers link to theirs. */
  language?: string | null;
}) {
  const { answer, related } = page;
  const outline = answerOutline(answer.body);
  const topic = answer.topics[0];
  const author = answer.author;
  const updated = updatedLater(answer.publishedAt, answer.updatedAt);
  return (
    <article className={cx(WRAP, TOP, BOTTOM)}>
      <div className="mx-auto grid max-w-[1120px] grid-cols-[minmax(0,720px)_220px] justify-between gap-16 @max-[1280px]/page:grid-cols-1 @max-[1280px]/page:max-w-[720px]">
        <div className="min-w-0">
          <Breadcrumbs
            trail={[libraryCrumb, ...(topic ? [topicCrumb(topic)] : [])]}
          />
          <header className={cx("mt-6", !preview && "site-appear")}>
            <h1 className="t-h2 @max-[810px]/page:text-[32px]">
              {answer.question || "Untitled question"}
            </h1>
            <div
              className="answers-short mt-8 px-6 py-5 @max-[810px]/page:mt-6 @max-[810px]/page:px-5"
              data-snippet
            >
              <p className="site-kicker t-sm" style={{ color: "var(--muted)" }}>
                Short answer
              </p>
              <p className="t-h6 mt-3 leading-[1.4]">
                {answer.shortAnswer || "The short answer goes here."}
              </p>
            </div>
            <div className="mt-8 flex items-center gap-3 @max-[810px]/page:mt-6">
              {author && <Avatar author={author} />}
              <div className="t-sm flex flex-col gap-0.5">
                {author && (
                  <span>
                    <Link
                      to="/authors/$slug"
                      params={{ slug: author.slug }}
                      className="font-medium hover:underline"
                      rel="author"
                    >
                      {author.name}
                    </Link>
                    {author.role && (
                      <span style={{ color: "var(--muted)" }}>
                        {" "}
                        · {author.role}
                      </span>
                    )}
                  </span>
                )}
                <span style={{ color: "var(--muted)" }}>
                  {updated ? (
                    <>
                      Updated{" "}
                      <time dateTime={answer.updatedAt}>
                        {formatDay(answer.updatedAt)}
                      </time>
                    </>
                  ) : (
                    <>
                      Published{" "}
                      <time dateTime={answer.publishedAt}>
                        {formatDay(answer.publishedAt)}
                      </time>
                    </>
                  )}{" "}
                  · {answer.readingMinutes} min read
                </span>
              </div>
            </div>
          </header>
          {answer.body.trim() && (
            <div className="mt-12 border-(--line) border-t pt-10 @max-[810px]/page:mt-8 @max-[810px]/page:pt-8">
              <AnswerMarkdown body={answer.body} />
            </div>
          )}
          {answer.sources.length > 0 && (
            <section aria-label="Sources" className="t-sm mt-10">
              <h2 className="t-h6">Sources</h2>
              <ol className="mt-3 grid list-decimal gap-1.5 pl-5">
                {answer.sources.map((source) => (
                  <li key={source.url}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2"
                    >
                      {source.title}
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {answer.topics.length > 0 && (
            <div className="t-sm mt-12 flex flex-wrap items-center gap-2">
              <span style={{ color: "var(--muted)" }}>Filed under</span>
              {answer.topics.map((item) => (
                <Link
                  key={item.slug}
                  to="/topics/$slug"
                  params={{ slug: item.slug }}
                  className="answers-chip"
                >
                  {item.name}
                </Link>
              ))}
            </div>
          )}
          <div className="mt-12 @max-[810px]/page:mt-10">
            <NextStepCard step={answer.nextStep} />
          </div>
          {author && (
            <section
              aria-label="About the author"
              className="mt-12 flex gap-5 border-(--line) border-y py-8 @max-[810px]/page:flex-col @max-[810px]/page:gap-4"
            >
              <Avatar author={author} size={64} />
              <div className="flex flex-col gap-2">
                <p className="t-h6">{author.name}</p>
                {author.role && (
                  <p className="t-sm" style={{ color: "var(--muted)" }}>
                    {author.role}
                  </p>
                )}
                {author.bio && (
                  <p className="t-body" style={{ color: "var(--muted)" }}>
                    {author.bio}
                  </p>
                )}
                <Link
                  to="/authors/$slug"
                  params={{ slug: author.slug }}
                  className="t-sm mt-1 font-medium underline decoration-(--fog) underline-offset-4 hover:decoration-(--ink)"
                >
                  More from {author.name.split(" ")[0]}
                </Link>
              </div>
            </section>
          )}
          {related.length > 0 && (
            <section aria-labelledby="related" className="mt-16">
              <h2 id="related" className="t-h4 mb-4">
                Related answers
              </h2>
              <AnswerList answers={related} language={language} />
            </section>
          )}
        </div>
        {outline.length > 1 && (
          <aside className="@max-[1280px]/page:hidden">
            <div className="sticky top-28">
              <OnThisPage items={outline} />
            </div>
          </aside>
        )}
      </div>
    </article>
  );
}
