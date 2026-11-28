import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { plural } from "./format";
import { authorOptions } from "./queries";
import { AnswersFrame } from "./site-frame";
import {
  AnswerList,
  Avatar,
  BOTTOM,
  Breadcrumbs,
  libraryCrumb,
  TOP,
} from "./ui";

const route = getRouteApi("/authors/$slug");

export default function AuthorPage() {
  const { slug } = route.useParams();
  const { data } = useSuspenseQuery(authorOptions(slug));
  const { author, answers, topics } = data;
  return (
    <AnswersFrame>
      <div className={cx(WRAP, TOP, BOTTOM)}>
        <div className="mx-auto max-w-[960px]">
          <Breadcrumbs trail={[libraryCrumb]} />
          <header className="site-appear mt-6 flex items-start gap-8 @max-[810px]/page:flex-col @max-[810px]/page:gap-5">
            <Avatar author={author} size={112} />
            <div className="min-w-0">
              <p className="site-kicker t-sm" style={{ color: "var(--muted)" }}>
                {author.role || "Author"}
              </p>
              <h1 className="t-h1 mt-4 @max-[810px]/page:text-[40px]">
                {author.name}
              </h1>
              {author.bio && (
                <p
                  className="t-lg mt-5 max-w-[640px]"
                  style={{ color: "var(--muted)" }}
                >
                  {author.bio}
                </p>
              )}
              {author.links.length > 0 && (
                <ul className="t-sm mt-5 flex flex-wrap gap-x-5 gap-y-2">
                  {author.links.map((link) => (
                    <li key={link.href}>
                      {link.href.startsWith("/") ? (
                        <Link
                          to={link.href}
                          className="font-medium underline decoration-(--fog) underline-offset-4 hover:decoration-(--ink)"
                        >
                          {link.label}
                        </Link>
                      ) : (
                        <a
                          href={link.href}
                          rel="me noopener noreferrer"
                          target="_blank"
                          className="font-medium underline decoration-(--fog) underline-offset-4 hover:decoration-(--ink)"
                        >
                          {link.label}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </header>
          <section
            aria-labelledby="author-answers"
            className="mt-16 @max-[810px]/page:mt-10"
          >
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="author-answers" className="t-h4">
                {plural(answers.length, "answer")} by{" "}
                {author.name.split(" ")[0]}
              </h2>
              {topics.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {topics.map((topic) => (
                    <li key={topic.slug}>
                      <Link
                        to="/topics/$slug"
                        params={{ slug: topic.slug }}
                        className="answers-chip"
                      >
                        {topic.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <AnswerList answers={answers} />
          </section>
        </div>
      </div>
    </AnswersFrame>
  );
}
