/*
 * /docs/changes (PRD 117): every change to the docs, newest first, by day:
 * the page, its section and what changed, from main's git history. Feed
 * readers follow it at /docs/changes/rss.xml.
 */
import {
  type DocChange,
  docsChangesCopy,
  docsChangesFeedPath,
  docsChangesPath,
  docsCopy,
  docsPath,
} from "@repo/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Rss } from "lucide-react";
import { formatDay } from "../answers/format";
import { AnswersFrame } from "../answers/site-frame";
import { BOTTOM, Breadcrumbs, TOP } from "../answers/ui";
import { cx, WRAP } from "../site/blocks/pages/shared";
import { docsChangesOptions } from "./queries";
import "./docs.css";

/** The changes by the day they happened, in the reader's time zone. */
function byDay(changes: DocChange[]) {
  const days: { day: string; date: string; changes: DocChange[] }[] = [];
  for (const change of changes) {
    const day = formatDay(change.date);
    const last = days.at(-1);
    if (last?.day === day) last.changes.push(change);
    else days.push({ day, date: change.date, changes: [change] });
  }
  return days;
}

export default function DocsChangesPage() {
  const { changes } = useSuspenseQuery(docsChangesOptions()).data;
  const days = byDay(changes);
  return (
    <AnswersFrame>
      <div className={cx(WRAP, TOP, BOTTOM)}>
        <div className="mx-auto max-w-[880px]">
          <Breadcrumbs
            trail={[
              { name: docsCopy.kicker, to: docsPath },
              { name: "What changed", to: docsChangesPath },
            ]}
          />
          <header className="site-appear mt-6">
            <h1 className="t-h2 text-(--neutral) @max-[810px]/page:text-[32px]">
              {docsChangesCopy.title}
            </h1>
            <p
              className="t-lg mt-5 max-w-[620px]"
              style={{ color: "var(--muted)" }}
            >
              {docsChangesCopy.lead}
            </p>
            <p className="t-sm mt-6">
              <a href={docsChangesFeedPath} className="docs-feed">
                <Rss aria-hidden="true" size={14} /> Follow in a feed reader
              </a>
            </p>
          </header>
          {days.length === 0 ? (
            <div className="mt-14 border-(--line) border-t py-12">
              <p className="t-h4 text-(--neutral)">No changes yet</p>
              <p className="t-body mt-2" style={{ color: "var(--muted)" }}>
                Changes show here once the docs are in the repository's history.
              </p>
            </div>
          ) : (
            <ol className="mt-14 @max-[810px]/page:mt-10">
              {days.map((group) => (
                <li key={group.day} className="docs-day">
                  <h2 className="t-sm docs-day-date">
                    <time dateTime={group.date}>{group.day}</time>
                  </h2>
                  <ul>
                    {group.changes.map((change) => (
                      <li key={`${change.slug}-${change.date}`}>
                        <Link
                          to="/docs/$slug"
                          params={{ slug: change.slug }}
                          className="docs-row"
                        >
                          <span className="flex min-w-0 flex-col gap-1.5">
                            <span className="docs-title t-h6 text-(--neutral)">
                              {change.title}
                            </span>
                            <span
                              className="t-sm"
                              style={{ color: "var(--muted)" }}
                            >
                              {change.line}
                            </span>
                          </span>
                          <span
                            className="t-sm flex items-center gap-2 whitespace-nowrap"
                            style={{ color: "var(--muted)" }}
                          >
                            {change.added && (
                              <span className="docs-new">New page</span>
                            )}
                            {change.section}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </AnswersFrame>
  );
}
