import { Link } from "@tanstack/react-router";
import { AnswersFrame } from "../answers/site-frame";
import { AnswersHero, contactHref, HeroCrumbs, Roll } from "../answers/ui";

/** A term that isn't published: back to the glossary. */
export function GlossaryNotFound() {
  return (
    <AnswersFrame>
      <AnswersHero
        crumbs={
          <HeroCrumbs
            trail={[{ name: "Glossary", to: "/glossary" }]}
            current="Not found"
          />
        }
        title="That term isn't here"
        lead="It may have moved or been taken down. Look for it in the glossary, or ask us what it means."
      >
        <div className="mk-hero-actions">
          <Link
            to="/glossary"
            className="site-btn pages-hero-btn"
            data-variant="accent"
          >
            <Roll>Browse the glossary</Roll>
          </Link>
          <Link
            to={contactHref}
            className="site-btn pages-hero-btn"
            data-variant="outline-light"
          >
            <Roll>Ask us</Roll>
          </Link>
        </div>
      </AnswersHero>
    </AnswersFrame>
  );
}
