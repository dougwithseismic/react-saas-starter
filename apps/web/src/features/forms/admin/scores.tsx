/*
 * Scores (PRD 95): a card for each scored question in a form's results and
 * in an overlay's: the number (NPS, CSAT, product–market fit, % thumbs up)
 * with a line on what it means, how the answers split, NPS week by week,
 * thumbs by page, and what people wrote when asked why, by answer. "How did
 * you hear about us?" also sets what they said beside what we tracked.
 */
import {
  type FormScore,
  type FormTracked,
  formScoreTypeLabels,
  overlaySourceLabels,
  pmfBenchmark,
} from "@repo/contracts";
import { Badge, Button } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { QueryError } from "../../../components/query-state";
import { count, percent, plural, shortDay } from "../../experiments/queries";
import { scoresOptions } from "../api";

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
const signed = (value: number) =>
  value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0";

/** One bar of a split: its label, a track filled to its share, the count. */
function Bar({
  label,
  value,
  of,
  tone = "tint",
}: {
  label: string;
  value: number;
  of: number;
  tone?: "tint" | "muted";
}) {
  const part = share(value, of);
  return (
    <li className="grid grid-cols-[minmax(0,160px)_1fr_auto] items-center gap-3 max-sm:grid-cols-[1fr_auto]">
      <span className="truncate text-foreground" title={label}>
        {label}
      </span>
      <span
        className="relative h-5 overflow-hidden rounded-[4px] bg-background max-sm:col-span-2 max-sm:row-start-2"
        aria-hidden="true"
      >
        <span
          className={`absolute inset-y-0 left-0 rounded-[4px] transition-[width] duration-300 ${
            tone === "tint" ? "bg-tint/70" : "bg-muted-foreground/40"
          }`}
          style={{ width: `${Math.min(part, 1) * 100}%` }}
        />
      </span>
      <span className="whitespace-nowrap text-right tabular-nums">
        <span className="text-foreground">{count(value)}</span>
        <span className="ml-2 text-(--fr-text-muted)">{percent(part, 0)}</span>
      </span>
    </li>
  );
}

/**
 * "How did you hear about us?" beside where Analytics saw those visits come
 * from (PRD 95, part B): each answer with the sources tracked for it. What
 * came direct is where what they said is the only record.
 */
function SaidBesideTracked({ tracked }: { tracked: FormTracked }) {
  const rows = tracked.rows.filter((row) => row.count > 0);
  return (
    <div className="grid gap-1.5" data-tracked>
      <span className="text-(--fr-text-muted)">
        What they said beside what we tracked
      </span>
      {rows.length > 0 && (
        <table className="w-full border-collapse text-left">
          <thead className="text-(--fr-text-muted)">
            <tr>
              <th scope="col" className="pb-1 font-normal">
                They said
              </th>
              <th scope="col" className="pb-1 font-normal">
                We tracked
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.value}
                className="border-(--fr-card-border) border-t"
              >
                <th
                  scope="row"
                  className="py-1.5 pr-3 align-top font-normal text-foreground"
                >
                  {row.label}
                </th>
                <td className="py-1.5">
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {row.sources.map((entry) => (
                      <span key={entry.source} className="whitespace-nowrap">
                        <span className="text-foreground">
                          {overlaySourceLabels[entry.source]}
                        </span>{" "}
                        <span className="text-(--fr-text-muted) tabular-nums">
                          {count(entry.count)}
                        </span>
                      </span>
                    ))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tracked.direct > 0 && (
        <p className="text-(--fr-text-muted)">
          {plural(tracked.direct, "answer")} came direct, with no referrer or
          campaign tags: word of mouth, a podcast, a link pasted in a chat. What
          they said is the only record of where those came from.
        </p>
      )}
      {tracked.untracked > 0 && (
        <p className="text-(--fr-text-muted)">
          {plural(tracked.untracked, "answer")} had no visit kept to compare.
        </p>
      )}
    </div>
  );
}

/** NPS each week as bars above or below the zero line. */
function Weeks({
  weeks,
}: {
  weeks: Extract<FormScore, { type: "nps" }>["weeks"];
}) {
  const answered = weeks.filter((week) => week.score !== null);
  if (answered.length < 2) return null;
  const width = 100 / weeks.length;
  return (
    <figure className="grid gap-1.5">
      <figcaption className="text-(--fr-text-muted)">Each week</figcaption>
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-14 w-full"
        role="img"
        aria-label={`NPS each week: ${answered
          .map((week) => `${shortDay(week.week)} ${signed(week.score ?? 0)}`)
          .join(", ")}`}
      >
        <line
          x1="0"
          x2="100"
          y1="20"
          y2="20"
          className="stroke-(--fr-card-border)"
          strokeWidth="0.4"
          vectorEffect="non-scaling-stroke"
        />
        {weeks.map((week, index) => {
          if (week.score === null) return null;
          const height = Math.max((Math.abs(week.score) / 100) * 20, 0.8);
          return (
            <rect
              key={week.week}
              x={index * width + width * 0.2}
              width={width * 0.6}
              y={week.score >= 0 ? 20 - height : 20}
              height={height}
              rx="0.6"
              className={
                week.score >= 0 ? "fill-tint/70" : "fill-destructive/60"
              }
            >
              <title>
                Week of {shortDay(week.week)}: {signed(week.score)} from{" "}
                {plural(week.answers, "answer")}
              </title>
            </rect>
          );
        })}
      </svg>
      <div className="flex justify-between text-(--fr-text-muted) tabular-nums">
        <span>{shortDay(weeks[0]?.week ?? "")}</span>
        <span>{shortDay(weeks.at(-1)?.week ?? "")}</span>
      </div>
    </figure>
  );
}

/** A few of what people wrote, with the rest a click away. */
function Quotes({ answers }: { answers: { text: string; at: string }[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? answers : answers.slice(0, 3);
  return (
    <>
      <ul className="grid gap-1.5">
        {shown.map((answer) => (
          <li
            key={`${answer.at}-${answer.text}`}
            className="rounded-[6px] bg-background px-2.5 py-2 text-foreground leading-[1.5] [overflow-wrap:anywhere]"
          >
            {answer.text}
          </li>
        ))}
      </ul>
      {answers.length > 3 && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => setAll((value) => !value)}
        >
          {all ? "Show fewer" : `Show all ${answers.length}`}
        </Button>
      )}
    </>
  );
}

function FollowUps({ score }: { score: FormScore }) {
  const asked = score.followUps.filter((follow) => follow.groups.length);
  if (!asked.length) return null;
  return (
    <div className="grid gap-3 border-(--fr-card-border) border-t pt-3">
      {asked.map((follow) => (
        <div key={follow.field} className="grid gap-2">
          <h5 className="font-[550] text-foreground">{follow.label}</h5>
          {follow.groups.map((group) => (
            <div key={group.key} className="grid gap-1.5">
              <span className="text-(--fr-text-muted)">
                {group.label} · {count(group.count)}
              </span>
              <Quotes answers={group.answers} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The big number and the line under it. */
function Headline({ value, line }: { value: string; line: string }) {
  return (
    <div className="grid content-start gap-1">
      <span className="font-[550] text-[28px] text-foreground tabular-nums leading-8">
        {value}
      </span>
      <p className="max-w-[300px] text-(--fr-text-muted) leading-[1.5]">
        {line}
      </p>
    </div>
  );
}

function ScoreBody({ score }: { score: FormScore }) {
  switch (score.type) {
    case "nps":
      return (
        <>
          <Headline
            value={score.score === null ? "—" : signed(score.score)}
            line="Promoters (9–10) minus detractors (0–6), as a share of everyone who answered: from −100 to 100."
          />
          <div className="grid content-start gap-3">
            <ul className="grid gap-2">
              <Bar
                label="Promoters"
                value={score.promoters}
                of={score.answers}
              />
              <Bar
                label="Passives"
                value={score.passives}
                of={score.answers}
                tone="muted"
              />
              <Bar
                label="Detractors"
                value={score.detractors}
                of={score.answers}
                tone="muted"
              />
            </ul>
            <Weeks weeks={score.weeks} />
          </div>
        </>
      );
    case "csat":
      return (
        <>
          <Headline
            value={score.score === null ? "—" : percent(score.score, 0)}
            line={`Chose 4 or 5 out of 5.${
              score.average === null ? "" : ` The average is ${score.average}.`
            }`}
          />
          <ul className="grid content-start gap-2">
            {[...score.counts].reverse().map((item) => (
              <Bar
                key={item.value}
                label={item.label}
                value={item.count}
                of={score.answers}
                tone={Number(item.value) >= 4 ? "tint" : "muted"}
              />
            ))}
          </ul>
        </>
      );
    case "pmf":
      return (
        <>
          <Headline
            value={score.score === null ? "—" : percent(score.score, 0)}
            line={`Would be very disappointed without it. Sean Ellis's rule of thumb for product–market fit is ${percent(pmfBenchmark, 0)} or more.`}
          />
          <ul className="grid content-start gap-2">
            {score.counts.map((item) => (
              <Bar
                key={item.value}
                label={item.label}
                value={item.count}
                of={score.answers}
                tone={item.value === score.veryValue ? "tint" : "muted"}
              />
            ))}
          </ul>
        </>
      );
    case "thumbs":
      return (
        <>
          <Headline
            value={score.score === null ? "—" : percent(score.score, 0)}
            line={`Thumbs up: ${count(score.up)} up, ${count(score.down)} down.`}
          />
          {score.pages.length > 0 ? (
            <ul className="grid content-start gap-2" aria-label="By page">
              {score.pages.map((page) => (
                <Bar
                  key={page.page}
                  label={page.page}
                  value={page.up}
                  of={page.up + page.down}
                />
              ))}
            </ul>
          ) : (
            <span />
          )}
        </>
      );
    case "choices":
      return (
        <div className="col-span-full grid gap-3">
          {score.multiple && (
            <p className="text-(--fr-text-muted)">
              People could pick more than one, so the shares add up to more than
              100%.
            </p>
          )}
          <ul className="grid gap-2">
            {[...score.counts]
              .sort((a, b) => b.count - a.count)
              .map((item) => (
                <Bar
                  key={item.value}
                  label={item.label}
                  value={item.count}
                  of={score.answers}
                />
              ))}
            {score.other && (
              <Bar
                label={score.other.label}
                value={score.other.count}
                of={score.answers}
                tone="muted"
              />
            )}
          </ul>
          {score.other && score.other.answers.length > 0 && (
            <div className="grid gap-1.5">
              <span className="text-(--fr-text-muted)">
                What they wrote for {score.other.label}
              </span>
              <Quotes answers={score.other.answers} />
            </div>
          )}
          {score.tracked && <SaidBesideTracked tracked={score.tracked} />}
        </div>
      );
  }
}

export function ScoreCard({ score }: { score: FormScore }) {
  return (
    <article
      className="grid gap-3 rounded-(--fr-radius) bg-(--fr-input) px-3.5 pt-3 pb-3.5"
      data-score={score.type}
    >
      <header className="flex items-start gap-2">
        <h4 className="min-w-0 flex-1 font-[550] text-foreground leading-[1.4]">
          {score.label}
        </h4>
        <Badge variant="neutral">{formScoreTypeLabels[score.type]}</Badge>
      </header>
      {score.answers === 0 ? (
        <p className="text-(--fr-text-muted)">
          No answers to this question in this period.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,240px)_1fr] gap-4 max-sm:grid-cols-1">
            <ScoreBody score={score} />
          </div>
          <p className="text-(--fr-text-muted)">
            From {plural(score.answers, "answer")}.
            {score.outside > 0 &&
              ` ${plural(score.outside, "answer")} sent before the question's scale changed ${score.outside === 1 ? "is" : "are"} left out.`}
          </p>
          <FollowUps score={score} />
        </>
      )}
    </article>
  );
}

/**
 * The scores of a form's scored questions in the window, from every answer
 * or only those sent from one overlay. Nothing when no question is scored.
 */
export function FormScoresSection({
  formId,
  days,
  overlayId,
  title = "Scores",
}: {
  formId: string;
  days: number;
  overlayId?: string;
  title?: string;
}) {
  const query = useQuery(scoresOptions(formId, days, overlayId));
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  const data = query.data;
  if (!data?.scores.length) return null;
  return (
    <section className="grid gap-2.5" aria-label={title}>
      <div className="grid gap-0.5">
        <h3 className="font-[550] text-foreground">{title}</h3>
        <p className="text-muted-foreground">
          {data.submissions
            ? `From ${data.total > data.submissions ? `the newest ${count(data.submissions)} of ${plural(data.total, "answer")}` : plural(data.submissions, "answer")} in the last ${data.days} days${overlayId ? " sent from this overlay" : ""}, spam left out.`
            : `No answers in the last ${data.days} days${overlayId ? " from this overlay" : ""} yet.`}
        </p>
      </div>
      <div className="grid gap-2.5">
        {data.scores.map((score) => (
          <ScoreCard key={score.field} score={score} />
        ))}
      </div>
    </section>
  );
}
