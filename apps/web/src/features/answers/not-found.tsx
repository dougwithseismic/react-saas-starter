import { Link } from "@tanstack/react-router";
import { AnswersFrame } from "./site-frame";
import { AnswersHero, contactHref, HeroCrumbs, libraryCrumb, Roll } from "./ui";

/** An answer, topic or author that isn't published: back to the library. */
export function AnswersNotFound() {
  return (
    <AnswersFrame>
      <AnswersHero
        crumbs={<HeroCrumbs trail={[libraryCrumb]} current="Not found" />}
        title="That answer isn't here"
        lead="It may have moved or been taken down. Search the library for it, or ask us and we'll answer."
      >
        <div className="mk-hero-actions">
          <Link
            to="/answers"
            className="site-btn pages-hero-btn"
            data-variant="accent"
          >
            <Roll>Browse all answers</Roll>
          </Link>
          <Link
            to={contactHref}
            className="site-btn pages-hero-btn"
            data-variant="outline-light"
          >
            <Roll>Ask a question</Roll>
          </Link>
        </div>
      </AnswersHero>
    </AnswersFrame>
  );
}
