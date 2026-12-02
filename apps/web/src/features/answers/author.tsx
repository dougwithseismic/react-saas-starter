/*
 * An author's page: the dark hero with their photo (or initials), name, role
 * and bio, then every answer they've written, with the topics they cover.
 */
import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { plural } from "./format";
import { authorOptions } from "./queries";
import { AnswersFrame } from "./site-frame";
import {
  AnswerList,
  AnswersHero,
  Avatar,
  HeroCrumbs,
  libraryCrumb,
} from "./ui";

const route = getRouteApi("/authors/$slug");

export default function AuthorPage() {
  const { slug } = route.useParams();
  const { data } = useSuspenseQuery(authorOptions(slug));
  const { author, answers, topics } = data;
  return (
    <AnswersFrame>
      <AnswersHero
        crumbs={
          <div className="answers-author-head">
            <Avatar author={author} size={112} />
            <HeroCrumbs
              trail={[libraryCrumb]}
              current={author.role || "Author"}
            />
          </div>
        }
        title={author.name}
        lead={author.bio || undefined}
        leadFormat={author.bioFormat}
      >
        {author.links.length > 0 && (
          <ul className="answers-hero-links">
            {author.links.map((link) => (
              <li key={link.href}>
                {link.href.startsWith("/") ? (
                  <Link to={link.href}>{link.label}</Link>
                ) : (
                  <a
                    href={link.href}
                    rel="me noopener noreferrer"
                    target="_blank"
                  >
                    {link.label}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </AnswersHero>
      <div className="mk-section site-wrap">
        <section aria-labelledby="author-answers" className="answers-column">
          <div className="answers-list-head">
            <h2 id="author-answers" className="t-h4 text-(--neutral)">
              {plural(answers.length, "answer")} by {author.name.split(" ")[0]}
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
    </AnswersFrame>
  );
}
