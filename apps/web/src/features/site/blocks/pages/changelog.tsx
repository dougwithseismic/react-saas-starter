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
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import Markdown from "react-markdown";
import {
  changelogOptions,
  useMarkChangelogSeen,
} from "../../../changelog/queries";
import { EText, Reveal, SiteLink, useEditing } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import { cx, PAD_Y, Section, WRAP } from "./shared";

export type ChangelogFeedProps = {
  tryLabel?: string;
  empty?: string;
  error?: string;
  /** The phone's pager: "Newer" and "Older" unless they're set. */
  newer?: string;
  older?: string;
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

/**
 * On a phone the feed is paged (PRD 133, part B): the whole changelog was
 * one page about 225,000px long. Wider screens list every entry, so the
 * pager and the paging show only at a phone's width; the page is in the
 * address (?page=2), and every entry is still in the page for search
 * engines and link previews.
 */
export const changelogPhonePage = 10;

/** Which page of the phone's pages each entry is on, from 1, by day. */
export function changelogPages(days: { entries: unknown[] }[]) {
  let seen = 0;
  return days.map((day) =>
    day.entries.map(() => Math.floor(seen++ / changelogPhonePage) + 1),
  );
}

/**
 * The phone's page: the address's ?page=, else the page of the day the
 * address's #date names (What's new links to a day), else the first.
 */
function usePhonePage(pages: number[][], dates: string[]) {
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const hash = useRouterState({ select: (s) => s.location.hash });
  const count = Math.max(1, ...pages.flat());
  const asked = Number(new URLSearchParams(search).get("page"));
  // The hash is only known in the browser, so its page follows hydration.
  const [hashPage, setHashPage] = useState<number | null>(null);
  useEffect(() => {
    const day = dates.indexOf(hash.replace(/^#/, ""));
    setHashPage(day >= 0 ? (pages[day]?.[0] ?? null) : null);
  }, [hash, dates, pages]);
  const page =
    Number.isInteger(asked) && asked >= 1 && asked <= count
      ? asked
      : (hashPage ?? 1);
  // Once that day is shown, bring it into view: the browser couldn't
  // scroll to it while it was hidden.
  useEffect(() => {
    if (!hashPage) return;
    document.getElementById(hash.replace(/^#/, ""))?.scrollIntoView();
  }, [hashPage, hash]);
  return { page, count };
}

function Entry({
  entry,
  index,
  shown,
}: {
  entry: ChangelogEntry;
  index: number;
  /** On the phone's current page. */
  shown: boolean;
}) {
  return (
    <Reveal
      as="article"
      delay={Math.min(index, 3) * 0.2}
      className={cx(
        "info-entry flex flex-col items-start gap-4 rounded-[4px] p-(--info-card-pad)",
        !shown && "@max-[768px]/page:hidden",
      )}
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

function ChangelogFeedView({ newer, older }: ChangelogFeedProps) {
  const editing = useEditing();
  const { data, isPending, isError } = useQuery(changelogOptions);
  const latest = data ? latestChangelogDate(data) : null;
  // An admin arranging the page in the editor hasn't read it.
  useMarkChangelogSeen(editing ? null : latest);
  const days = useMemo(() => data?.days ?? [], [data]);
  const pages = useMemo(() => changelogPages(days), [days]);
  const dates = useMemo(() => days.map((day) => day.date), [days]);
  const { page, count } = usePhonePage(pages, dates);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pageHref = (n: number) =>
    `${pathname}${n > 1 ? `?page=${n}` : ""}#releases`;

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
          <>
            <ol
              id="releases"
              className="flex scroll-mt-[calc(var(--nav-space)+24px)] flex-col"
              aria-label="Releases"
            >
              {days.map((day, i) => {
                const onPage = pages[i]?.includes(page) ?? false;
                // The first day shown on a phone's page draws no rule over it.
                const firstOnPage =
                  i === 0 || !(pages[i - 1]?.includes(page) ?? false);
                return (
                  <li
                    key={day.date}
                    // What's new links here (PRD 95, part B).
                    id={day.date}
                    className={cx(
                      "grid grid-cols-(--info-day-cols) gap-x-10 gap-y-5",
                      i > 0 &&
                        "mt-(--info-day-gap) border-t border-dashed pt-(--info-day-gap)",
                      !onPage && "@max-[768px]/page:hidden",
                      onPage &&
                        firstOnPage &&
                        "@max-[768px]/page:mt-0 @max-[768px]/page:border-t-0 @max-[768px]/page:pt-0",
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
                        <Entry
                          key={entry.title}
                          entry={entry}
                          index={j}
                          shown={pages[i]?.[j] === page}
                        />
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
            {count > 1 && (
              <nav
                aria-label={`Changelog pages, page ${page} of ${count}`}
                className="t-body mt-12 hidden items-center justify-between gap-4 @max-[768px]/page:flex"
              >
                {page > 1 ? (
                  <SiteLink
                    href={pageHref(page - 1)}
                    className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                  >
                    ← {newer || "Newer"}
                  </SiteLink>
                ) : (
                  <span />
                )}
                <span aria-hidden="true">
                  {page} / {count}
                </span>
                {page < count ? (
                  <SiteLink
                    href={pageHref(page + 1)}
                    className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                  >
                    {older || "Older"} →
                  </SiteLink>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </>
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
    { type: "text", key: "newer", label: "On a phone, the newer page" },
    { type: "text", key: "older", label: "On a phone, the older page" },
  ],
});
