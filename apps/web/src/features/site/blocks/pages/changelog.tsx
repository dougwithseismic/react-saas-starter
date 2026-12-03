/*
 * ChangelogFeed: what has shipped, newest day first, read from CHANGELOG.md
 * through /api/changelog, in the reference's card language: each day is the
 * date in Tanker (sticky on wide screens) beside its entries, each a pastel
 * card by kind (4px corners) with a dark kind tag, a Tanker headline, its
 * bullets and where to try it; a dashed rule between days. The entries
 * aren't editable here: they're written with each change, so the page can't
 * drift from what shipped. The labels around them are.
 */
import type { ChangelogEntry, ChangelogKind } from "@repo/contracts";
import { latestChangelogDate } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import Markdown from "react-markdown";
import {
  changelogOptions,
  useMarkChangelogSeen,
} from "../../../changelog/queries";
import { EText, Reveal, useEditing } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import { cx, PAD_Y, Section, WRAP } from "./shared";

export type ChangelogFeedProps = {
  tryLabel?: string;
  empty?: string;
  error?: string;
};

const kindTone: Record<ChangelogKind, string> = {
  New: "var(--mint)",
  Improved: "var(--sky)",
  Fixed: "var(--lemon)",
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

function Entry({ entry, index }: { entry: ChangelogEntry; index: number }) {
  return (
    <Reveal
      as="article"
      delay={Math.min(index, 3) * 0.2}
      className="info-entry flex flex-col items-start gap-4 rounded-[4px] p-(--info-card-pad)"
      style={{ background: kindTone[entry.kind], color: "var(--neutral)" }}
    >
      <span className="t-tag rounded-[4px] bg-(--neutral) px-2 py-1 text-(--off-white)">
        {entry.kind}
      </span>
      <h3 className="t-h5">{entry.title}</h3>
      <ul
        className="t-body flex list-disc flex-col gap-2 pl-5"
        style={{ color: "var(--dark-text)" }}
      >
        {entry.points.map((point) => (
          <li key={point}>
            <Inline text={point} />
          </li>
        ))}
      </ul>
      {entry.tryIt && (
        <p className="t-body">
          <EText path="tryLabel" className="font-semibold" />{" "}
          <Inline text={entry.tryIt} />
        </p>
      )}
    </Reveal>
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
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={WRAP} style={{ color: "var(--dark-text)" }}>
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
              <li
                key={day.date}
                // What's new links here (PRD 95, part B).
                id={day.date}
                className={cx(
                  "grid grid-cols-(--info-day-cols) gap-x-10 gap-y-5",
                  i > 0 &&
                    "mt-(--info-day-gap) border-t border-dashed pt-(--info-day-gap)",
                )}
                style={{ borderColor: "#11111133" }}
              >
                <Reveal>
                  <time
                    dateTime={day.date}
                    className="t-h4 sticky top-[calc(var(--nav-space)+24px)] block @max-[992px]/page:static"
                    style={{ color: "var(--neutral)" }}
                  >
                    {longDate(day.date)}
                  </time>
                </Reveal>
                <div className="flex flex-col gap-5">
                  {day.entries.map((entry, j) => (
                    <Entry key={entry.title} entry={entry} index={j} />
                  ))}
                </div>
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
