import { Link } from "@tanstack/react-router";
import { AnswersFrame } from "../answers/site-frame";
import { BOTTOM, TOP } from "../answers/ui";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { contactHref, DocsSearchForm } from "./ui";

/** A doc that isn't there: search for it, or back to the docs. */
export function DocsNotFound() {
  return (
    <AnswersFrame>
      <div className={cx(WRAP, TOP, BOTTOM)}>
        <div className="mx-auto max-w-[960px]">
          <p className="site-kicker t-sm" style={{ color: "var(--muted)" }}>
            Not found
          </p>
          <h1 className="t-h1 mt-5 text-(--neutral) @max-[810px]/page:text-[40px]">
            That doc isn't here
          </h1>
          <p
            className="t-lg mt-5 max-w-[620px]"
            style={{ color: "var(--muted)" }}
          >
            It may have moved or been renamed. Search the docs for it, or ask us
            and we'll point you to the right place.
          </p>
          <div className="mt-8 max-w-[420px]">
            <DocsSearchForm />
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/docs" className="site-btn t-btn" data-variant="dark">
              Browse the docs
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
