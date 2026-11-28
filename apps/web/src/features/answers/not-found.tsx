import { Link } from "@tanstack/react-router";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { AnswersFrame } from "./site-frame";
import { BOTTOM, contactHref, TOP } from "./ui";

/** An answer, topic or author that isn't published: back to the library. */
export function AnswersNotFound() {
  return (
    <AnswersFrame>
      <div className={cx(WRAP, TOP, BOTTOM)}>
        <div className="mx-auto max-w-[960px]">
          <p className="site-kicker t-sm" style={{ color: "var(--muted)" }}>
            Not found
          </p>
          <h1 className="t-h1 mt-5 @max-[810px]/page:text-[40px]">
            That answer isn't here
          </h1>
          <p
            className="t-lg mt-5 max-w-[620px]"
            style={{ color: "var(--muted)" }}
          >
            It may have moved or been taken down. Search the library for it, or
            ask us and we'll answer.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            <Link to="/answers" className="site-btn t-btn" data-variant="dark">
              Browse all answers
            </Link>
            <Link
              to={contactHref}
              className="site-btn t-btn"
              data-variant="outline-dark"
            >
              Ask a question
            </Link>
          </div>
        </div>
      </div>
    </AnswersFrame>
  );
}
