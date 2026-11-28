/*
 * ChangelogFeed: what has shipped, newest day first, read from CHANGELOG.md
 * through /api/changelog. Each day is a row: the date on the left (sticky on
 * wide screens) and its entries on the right, each with a kind chip, a
 * headline, its bullets and where to try it. The entries aren't editable
 * here: they're written with each change, so the page can't drift from what
 * shipped. The labels around them are.
 */
import type { ChangelogEntry, ChangelogKind } from "@repo/contracts";
import { latestChangelogDate } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import Markdown from "react-markdown";
import {
  changelogOptions,
  useMarkChangelogSeen,
} from "../../../changelog/queries";
import { EText, Line, Reveal, useEditing } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import { cx, PAD_B, Section, WRAP } from "./shared";

export type ChangelogFeedProps = {
  tryLabel?: string;
  empty?: string;
  error?: string;
};

const kindTone: Record<ChangelogKind, { background: string; color: string }> = {
  New: { background: "var(--lime)", color: "var(--ink)" },
  Improved: { background: "var(--ink-2)", color: "var(--lime)" },
  Fixed: { background: "var(--line)", color: "var(--ink)" },
};

const longDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

// Bullets are one line of Markdown: code, emphasis and links, no blocks.
function Inline({ text }: { text: string }) {
  return (
    <Markdown
      allowedElements={["p", "code", "strong", "em", "a"]}
      unwrapDisallowed
      components={{
        p: ({ children }) => <>{children}</>,
        code: ({ children }) => (
          <code className="changelog-code">{children}</code>
        ),
      }}
    >
      {text}
    </Markdown>
  );
}

function Entry({ entry }: { entry: ChangelogEntry }) {
  return (
    <article className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-3">
        <span
          className="t-tag inline-block rounded-[1px] px-1.5 py-1 leading-[1.2]"
          style={{ ...kindTone[entry.kind], letterSpacing: "0.02em" }}
        >
          {entry.kind}
        </span>
        <h3 className="t-h4" style={{ color: "var(--deep)" }}>
          {entry.title}
        </h3>
      </div>
      <div className="pages-prose">
        <ul className="pages-bullets t-body flex flex-col gap-2 @max-[810px]/page:pl-[22px]">
          {entry.points.map((point) => (
            <li key={point}>
              <Inline text={point} />
            </li>
          ))}
        </ul>
      </div>
      {entry.tryIt && (
        <p className="t-body" style={{ color: "var(--ink)" }}>
          <EText path="tryLabel" className="font-medium" />{" "}
          <Inline text={entry.tryIt} />
        </p>
      )}
    </article>
  );
}

function ChangelogFeedView(_: ChangelogFeedProps) {
  const editing = useEditing();
  const { data, isPending, isError } = useQuery(changelogOptions);
  const latest = data ? latestChangelogDate(data) : null;
  // An admin arranging the page in the editor hasn't read it.
  useMarkChangelogSeen(editing ? null : latest);
  const days = data?.days ?? [];

  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_B)} style={{ color: "var(--muted)" }}>
        {isPending ? (
          <div className="min-h-[40vh]" aria-busy="true" />
        ) : isError || days.length === 0 ? (
          <EText
            path={isError ? "error" : "empty"}
            as="p"
            className="t-lg mx-auto max-w-[680px] text-center"
          />
        ) : (
          <ol className="flex flex-col" aria-label="Releases">
            {days.map((day, i) => (
              <li key={day.date} className="flex flex-col">
                {i > 0 && <Line className="my-16 @max-[810px]/page:my-10" />}
                <Reveal className="grid grid-cols-[minmax(0,3fr)_minmax(0,7fr)] gap-10 @max-[1280px]/page:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-5">
                  <div>
                    <time
                      dateTime={day.date}
                      className="t-h5 sticky top-28 block"
                      style={{ color: "var(--deep)" }}
                    >
                      {longDate(day.date)}
                    </time>
                  </div>
                  <div className="flex flex-col gap-12 @max-[810px]/page:gap-9">
                    {day.entries.map((entry) => (
                      <Entry key={entry.title} entry={entry} />
                    ))}
                  </div>
                </Reveal>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Section>
  );
}

export const ChangelogFeed = defineBlock(ChangelogFeedView, {
  label: "Changelog",
  fields: [
    { type: "text", key: "tryLabel", label: "Before where to try it" },
    { type: "text", key: "empty", label: "When there's nothing yet" },
    { type: "text", key: "error", label: "When it can't load" },
  ],
});
