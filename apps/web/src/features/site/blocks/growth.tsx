/*
 * The growth blocks (PRD 95, part B), small enough for an overlay's corner
 * and at home between a page's sections:
 *
 * - Social proof: "Join 1,200+ people already using it", with a real count
 *   from the server (verified sign-ups or paying customers, rounded down),
 *   and nothing at all until there's one over its floor.
 * - What's new: the changelog's newest entry, its date and a link to it on
 *   the changelog page; nothing once it's older than the block's window
 *   (an overlay holding it isn't shown then either).
 * - Which plan is right for you?: three questions worked out from
 *   billing.ts, then the plan that fits, why, and a way to start on it.
 *
 * They take the colour of what they're in, so they read on light and dark
 * overlays alike. In the editor, a block with nothing to show says why.
 */
import { useNode } from "@craftjs/core";
import {
  changelogDayHref,
  isRecentChange,
  type LatestChangeProps,
  latestChange,
  latestChangeDefaults,
  latestChangeSample,
  latestChangeWindowLabel,
  latestChangeWindows,
  type PlanQuizAnswers,
  type PlanQuizProps,
  type PlanQuizResult,
  plainChangelogText,
  planQuizDefaults,
  planQuizQuestions,
  priceParts,
  recommendPlan,
  type SocialProofProps,
  sitemap,
  socialProofDefaults,
  socialProofLine,
  socialProofMetricLabels,
  socialProofMetrics,
  socialProofNeeds,
  socialProofSample,
  socialProofToken,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { changelogOptions } from "../../changelog/queries";
import { socialProofOptions } from "../../social-proof/queries";
import { EText, SiteLink, useEditing, useSite } from "../kit/editable";
import { Block, defineBlock } from "../kit/ui";
import { cx, Section, WRAP } from "./pages/shared";
import "./growth.css";

/**
 * Where a growth block sits: as itself inside an overlay or a layout, or in
 * the page's column between sections.
 */
function Placed({
  className,
  align,
  children,
}: {
  className: string;
  align?: string;
  children: ReactNode;
}) {
  const { overlay } = useSite();
  // A field, not a bare boolean: useNode spreads what this returns.
  const { top } = useNode((node) => ({ top: node.data.parent === "ROOT" }));
  if (!top || overlay)
    return (
      <Block as="div" className={cx("site-growth", className)}>
        <div className="site-growth-inner" data-align={align}>
          {children}
        </div>
      </Block>
    );
  return (
    <Section className="site-growth-band">
      <div className={WRAP}>
        <div className={cx("site-growth", className)}>
          <div className="site-growth-inner" data-align={align}>
            {children}
          </div>
        </div>
      </div>
    </Section>
  );
}

/** What an editor sees in place of a block visitors don't. */
function EditorNote({ children }: { children: ReactNode }) {
  return <p className="site-growth-note t-sm">{children}</p>;
}

const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

/* Social proof ----------------------------------------------------------- */

/** Three overlapping dots: people, without faces that aren't theirs. */
const ProofMark = () => (
  <span className="site-proof-mark" aria-hidden="true">
    <span />
    <span />
    <span />
  </span>
);

function SocialProofView(given: Partial<SocialProofProps>) {
  const props = { ...socialProofDefaults, ...given };
  const editing = useEditing();
  const { overlay, samples } = useSite();
  const { data, isPending } = useQuery({
    ...socialProofOptions,
    enabled: !samples,
  });
  const line = socialProofLine(props, samples ? socialProofSample : data);
  if (!editing) {
    if (!line) return null;
    return (
      <Placed className="site-proof" align={props.align}>
        <p className="site-proof-line t-body">
          <ProofMark />
          <span>{line}</span>
        </p>
      </Placed>
    );
  }
  const needs = socialProofNeeds(props);
  const what = socialProofMetricLabels[props.metric].toLowerCase();
  const hidden = overlay ? "this overlay" : "the line";
  return (
    <Placed className="site-proof" align={props.align}>
      <p className="site-proof-line t-body">
        <ProofMark />
        <EText
          path="text"
          placeholder="Join {count} people already using it."
        />
      </p>
      {!props.text.includes(socialProofToken) && (
        <EditorNote>Put {socialProofToken} where the number goes.</EditorNote>
      )}
      <EditorNote>
        {isPending
          ? "Counting…"
          : line
            ? `Visitors see: ${line}`
            : `Visitors don't see ${hidden} until there are at least ${needs.toLocaleString("en-GB")} ${what}.`}
      </EditorNote>
    </Placed>
  );
}

export const SocialProof = defineBlock(SocialProofView, {
  label: "Social proof",
  fields: [
    {
      type: "choice",
      key: "metric",
      label: "Count",
      options: socialProofMetrics.map((metric): [string, string] => [
        metric,
        socialProofMetricLabels[metric],
      ]),
    },
    {
      type: "text",
      key: "text",
      label: "Line, with {count} for the number",
    },
    {
      type: "number",
      key: "minimum",
      label: "Show from (never below 100 sign-ups or 10 customers)",
      min: 0,
    },
    {
      type: "choice",
      key: "align",
      label: "Align",
      options: [
        ["left", "Left"],
        ["center", "Centre"],
      ],
    },
  ],
});

/* What's new ------------------------------------------------------------- */

function LatestChangeView(given: Partial<LatestChangeProps>) {
  const props = { ...latestChangeDefaults, ...given };
  const editing = useEditing();
  const { overlay, samples } = useSite();
  const { data, isPending, isError } = useQuery({
    ...changelogOptions,
    enabled: !samples,
  });
  const latest = samples
    ? latestChangeSample
    : data
      ? latestChange(data)
      : null;
  const recent =
    latest !== null && (samples || isRecentChange(latest.date, props.within));
  if (!latest || !recent) {
    if (!editing) return null;
    const hidden = overlay ? "this overlay" : "it";
    return (
      <Placed className="site-news">
        <EText path="kicker" as="p" className="site-news-kicker t-tag" />
        <EditorNote>
          {isPending
            ? "Reading the changelog…"
            : isError
              ? "The changelog can't be read right now."
              : !latest
                ? `The changelog has no entries yet, so visitors don't see ${hidden}.`
                : `The newest entry is from ${shortDate(latest.date)}, older than ${Number(props.within)} days, so visitors don't see ${hidden}.`}
        </EditorNote>
      </Placed>
    );
  }
  const { date, entry } = latest;
  const first = entry.points[0];
  return (
    <Placed className="site-news">
      <p className="site-news-kicker t-tag">
        <EText path="kicker" placeholder="What's new" />
        <span aria-hidden="true"> · </span>
        <time dateTime={date}>{shortDate(date)}</time>
      </p>
      <p className="site-news-title t-h6">{entry.title}</p>
      {first && (
        <p className="site-news-text t-sm">{plainChangelogText(first)}</p>
      )}
      <SiteLink href={changelogDayHref(date)} className="site-news-link t-sm">
        <EText path="linkLabel" placeholder="Read more" insideLink />
        <span className="sr-only">: {entry.title}</span>
        <span aria-hidden="true"> →</span>
      </SiteLink>
    </Placed>
  );
}

export const LatestChange = defineBlock(LatestChangeView, {
  label: "What's new",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    {
      type: "choice",
      key: "within",
      label: "Show the newest entry",
      options: latestChangeWindows.map((days): [string, string] => [
        String(days),
        latestChangeWindowLabel(days),
      ]),
    },
    { type: "text", key: "linkLabel", label: "Link" },
  ],
});

/* Which plan is right for you? ------------------------------------------ */

function QuizResult({
  result,
  compareLabel,
  onAgain,
}: {
  result: PlanQuizResult;
  compareLabel: string;
  onAgain: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Where a keyboard or screen reader user lands once it's worked out.
  useEffect(() => heading.current?.focus(), []);
  const { plan, fits, reasons } = result;
  const { amount, unit } = priceParts(plan);
  const start =
    plan.trialDays > 0
      ? `Try ${plan.name} free for ${plan.trialDays} days`
      : `Start with ${plan.name}`;
  return (
    <div className="site-quiz-result">
      <h3 ref={heading} tabIndex={-1} className="site-quiz-answer t-h5">
        {fits ? `${plan.name} is right for you` : `${plan.name} comes closest`}
      </h3>
      <p className="site-quiz-price">
        <span className="t-h4">{amount}</span>
        <span className="t-sm">{unit}</span>
      </p>
      {reasons.length > 0 && (
        <ul className="site-quiz-reasons t-sm">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {!fits && (
        <p className="site-quiz-more t-sm">
          You need more than any plan has.{" "}
          <SiteLink href={sitemap.contact}>Talk to us</SiteLink> about one that
          fits.
        </p>
      )}
      <div className="site-quiz-actions">
        <SiteLink href={sitemap.signUp} className="site-btn t-btn">
          {start}
        </SiteLink>
        <SiteLink href={sitemap.pricing} className="site-quiz-link t-sm">
          {compareLabel}
        </SiteLink>
      </div>
      <button type="button" className="site-quiz-again t-sm" onClick={onAgain}>
        Start again
      </button>
    </div>
  );
}

/** The quiz's questions, from billing.ts's plans. */
const questions = planQuizQuestions();

function PlanQuizView(given: Partial<PlanQuizProps>) {
  const props = { ...planQuizDefaults, ...given };
  const editing = useEditing();
  const id = useId();
  const [answers, setAnswers] = useState<PlanQuizAnswers>({});
  const [result, setResult] = useState<PlanQuizResult | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [again, setAgain] = useState(false);
  // Back on the first question after Start again.
  useEffect(() => {
    if (!again || result) return;
    form.current?.querySelector<HTMLInputElement>("input")?.focus();
    setAgain(false);
  }, [again, result]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // In the editor, a click on the button is for its label.
    if (!editing) setResult(recommendPlan(answers));
  };
  const pick = (key: "seats" | "projects", value: string) =>
    setAnswers((before) => ({ ...before, [key]: Number(value) }));
  const toggle = (value: string, on: boolean) =>
    setAnswers((before) => {
      const features = new Set(before.features ?? []);
      if (on) features.add(value);
      else features.delete(value);
      return { ...before, features: [...features] };
    });

  return (
    <Placed className="site-quiz">
      <EText
        path="title"
        as="h2"
        heading
        className="site-quiz-title t-h5"
        placeholder="Which plan is right for you?"
      />
      <EText
        path="text"
        as="p"
        multiline
        className="site-quiz-text t-sm"
        placeholder="A line under the title"
      />
      {result ? (
        <QuizResult
          result={result}
          compareLabel={props.compareLabel}
          onAgain={() => {
            setResult(null);
            setAnswers({});
            setAgain(true);
          }}
        />
      ) : (
        <form
          ref={form}
          className="site-quiz-form"
          onSubmit={submit}
          noValidate={editing}
        >
          {questions.map((question) => (
            <fieldset key={question.key} className="site-quiz-question">
              <legend className="site-quiz-legend t-sm">
                {question.label}
                {question.multiple && (
                  <span className="site-quiz-hint"> (any)</span>
                )}
              </legend>
              <div className="site-quiz-options">
                {question.options.map((option) => {
                  const checked =
                    question.key === "features"
                      ? (answers.features ?? []).includes(option.value)
                      : String(answers[question.key] ?? "") === option.value;
                  return (
                    <label key={option.value} className="site-quiz-option t-sm">
                      <input
                        type={question.multiple ? "checkbox" : "radio"}
                        name={`${id}-${question.key}`}
                        value={option.value}
                        checked={checked}
                        required={!question.multiple}
                        onChange={(event) =>
                          question.key === "features"
                            ? toggle(option.value, event.target.checked)
                            : pick(question.key, option.value)
                        }
                      />
                      <span>{option.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <button type="submit" className="site-btn t-btn site-quiz-submit">
            <EText path="submitLabel" placeholder="Show my plan" />
          </button>
        </form>
      )}
    </Placed>
  );
}

export const PlanQuiz = defineBlock(PlanQuizView, {
  label: "Plan quiz",
  fields: [
    { type: "text", key: "title", label: "Title" },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "submitLabel", label: "Button" },
    { type: "text", key: "compareLabel", label: "Link to pricing" },
  ],
});
