/*
 * ChangelogFeed: what has shipped, newest day first, read from CHANGELOG.md
 * through /api/changelog, in the reference's card language: each day is the
 * date in Tanker (sticky on wide screens) beside its entries, each a pastel
 * card by kind (4px corners) with a dark kind tag, a Tanker headline, its
 * bullets and where to try it; a dashed rule between days. Above them, the
 * days by month, each a link to its page. The entries aren't editable here:
 * they're written with each change, so the page can't drift from what
 * shipped. The labels around them are.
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
  /** The pager: "Newer" and "Older" unless they're set. */
  newer?: string;
  older?: string;
};

const kindTone: Record<ChangelogKind, string> = {
  New: "var(--mint)",
  Improved: "var(--sky)",
  Fixed: "var(--lemon)",
};

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const longDate = (date: string) =>
  dayFormat.format(new Date(`${date}T00:00:00Z`));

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
 * The feed is paged (PRD 133, part B, on a phone; on every screen since the
 * follow-ups of 2026-12-09): the whole changelog was one page about
 * 225,000px long on a phone and over 150,000px on a desktop. The page is in the
 * address (?page=2), the same on every screen, so a link shared from a
 * phone opens the same entries on a desktop; and every entry is still in
 * the page, the others hidden, for search engines and link previews.
 */
export const changelogPageSize = 10;

/** Which page each entry is on, from 1, by day. */
export function changelogPages(days: { entries: unknown[] }[]) {
  let seen = 0;
  return days.map((day) =>
    day.entries.map(() => Math.floor(seen++ / changelogPageSize) + 1),
  );
}

/** The days by month, newest first, for the index above the feed. */
export function changelogMonths<Day extends { date: string }>(days: Day[]) {
  const months: { month: string; days: { day: Day; index: number }[] }[] = [];
  days.forEach((day, index) => {
    const month = day.date.slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.days.push({ day, index });
    else months.push({ month, days: [{ day, index }] });
  });
  return months;
}

const monthFormat = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthName = (month: string) =>
  monthFormat.format(new Date(`${month}-01T00:00:00Z`));

/**
 * The page shown: the address's ?page=, else the page of the day the
 * address's #date names (What's new links to a day), else the first.
 */
function useFeedPage(pages: number[][], days: { date: string }[]) {
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const hash = useRouterState({ select: (s) => s.location.hash });
  const id = hash.replace(/^#/, "");
  const count = Math.max(1, ...pages.flat());
  const asked = Number(new URLSearchParams(search).get("page"));
  // The hash is only known in the browser, so its page follows hydration.
  const [hashPage, setHashPage] = useState<number | null>(null);
  useEffect(() => {
    const day = days.findIndex((each) => each.date === id);
    setHashPage(day >= 0 ? (pages[day]?.[0] ?? null) : null);
  }, [id, days, pages]);
  const page =
    Number.isInteger(asked) && asked >= 1 && asked <= count
      ? asked
      : (hashPage ?? 1);
  // Once that day is shown, bring it into view: the browser couldn't
  // scroll to it while it was hidden.
  useEffect(() => {
    if (!hashPage) return;
    document.getElementById(id)?.scrollIntoView();
  }, [hashPage, id]);
  return { page, count };
}

/** The phone pager's Newer and Older links. */
const pagerLink =
  "inline-flex min-h-11 items-center font-semibold underline underline-offset-4";

function Entry({
  entry,
  index,
  shown,
}: {
  entry: ChangelogEntry;
  index: number;
  /** On the page shown. */
  shown: boolean;
}) {
  return (
    <Reveal
      as="article"
      delay={Math.min(index, 3) * 0.2}
      className={cx(
        "info-entry flex flex-col items-start gap-4 rounded-[4px] p-(--info-card-pad)",
        !shown && "hidden",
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
  const { page, count } = useFeedPage(pages, days);
  const months = useMemo(() => changelogMonths(days), [days]);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pageHref = (n: number, at = "releases") =>
    `${pathname}${n > 1 ? `?page=${n}` : ""}#${at}`;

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
            {count > 1 && (
              <nav
                aria-label="Releases by day"
                className="t-body mb-(--info-day-gap) flex flex-col gap-3"
              >
                {months.map(({ month, days: inMonth }) => (
                  <div
                    key={month}
                    className="flex items-start gap-x-3 max-[480px]:flex-col"
                  >
                    {/* Days that wrap line up under the first, not the month. */}
                    <span className="flex min-h-11 shrink-0 items-center font-semibold">
                      {monthName(month)}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {inMonth.map(({ day, index }) => {
                        const at = pages[index]?.[0] ?? 1;
                        const here = pages[index]?.includes(page) ?? false;
                        return (
                          <SiteLink
                            key={day.date}
                            href={pageHref(at, day.date)}
                            aria-label={longDate(day.date)}
                            aria-current={here ? "true" : undefined}
                            className={cx(
                              "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[4px] tabular-nums underline-offset-4 hover:underline",
                              here && "bg-(--neutral) text-(--off-white)",
                            )}
                          >
                            {Number(day.date.slice(8))}
                          </SiteLink>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>
            )}
            <ol
              id="releases"
              className="flex scroll-mt-[calc(var(--nav-space)+24px)] flex-col"
              aria-label="Releases"
            >
              {days.map((day, i) => {
                const onPage = pages[i]?.includes(page) ?? false;
                // The first day shown on a page draws no rule over it.
                const firstOnPage =
                  i === 0 || !(pages[i - 1]?.includes(page) ?? false);
                return (
                  <li
                    key={day.date}
                    // What's new links here (PRD 95, part B).
                    id={day.date}
                    className={cx(
                      "grid grid-cols-(--info-day-cols) gap-x-10 gap-y-5",
                      !firstOnPage &&
                        "mt-(--info-day-gap) border-t border-dashed pt-(--info-day-gap)",
                      !onPage && "hidden",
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
                className="t-body mt-12 flex items-center justify-between gap-4"
              >
                {page > 1 ? (
                  <SiteLink href={pageHref(page - 1)} className={pagerLink}>
                    ← {newer || "Newer"}
                  </SiteLink>
                ) : (
                  <span />
                )}
                <span aria-hidden="true">
                  {page} / {count}
                </span>
                {page < count ? (
                  <SiteLink href={pageHref(page + 1)} className={pagerLink}>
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
    { type: "text", key: "newer", label: "The newer page" },
    { type: "text", key: "older", label: "The older page" },
  ],
});
