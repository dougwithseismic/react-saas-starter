/*
 * ProcessSteps (the reference's "match-section": numbered steps beside a
 * line of pastel icon circles, each fading up in turn as the steps scroll
 * through), BigTicker (a line of Tanker capitals scrolling past, the brand
 * mark between repeats) and FaqList (the pricing page's dark accordion; its
 * anchor id makes /contact#faqs land on it, and "joined" drops its top
 * padding so it reads as part of the section above).
 */
import { blockListLimits } from "@repo/contracts";
import { Fragment, useState } from "react";
import {
  type Tone as BrandTone,
  toneField as brandToneField,
  toneOf as brandToneOf,
  Wipe,
} from "../../kit/brand";
import {
  ELink,
  EText,
  Reveal,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import { FeatureIconView } from "../../kit/glyph";
import { Ticker } from "../../kit/motion";
import { Block, defineBlock } from "../../kit/ui";
import {
  anchorField,
  keyframe,
  StampTitle,
  type Tone,
  textField,
  titleField,
  useScrollProgress,
} from "./shared";

type Link = { label?: string; href?: string };

/* ------------------------------------------------------------------ */

export type ProcessStep = {
  title?: string;
  text?: string;
  icon?: string;
  tone?: string;
};
export type ProcessStepsProps = {
  title?: string;
  text?: string;
  stepLabel?: string;
  steps?: ProcessStep[];
};

// The reference's step circles: pink, lime, cyan, apricot.
const stepTones: BrandTone[] = ["pink", "leaf", "cyan", "apricot"];

// "Step Scroll Animation": while the steps scroll through the window, each
// card after the first fades up from 0.1 in turn (ix2 a-83, smoothing 50).
const stepFrames: [number, number][][] = [
  [],
  [
    [0.15, 0.1],
    [0.35, 1],
  ],
  [
    [0.35, 0.1],
    [0.55, 1],
  ],
  [
    [0.35, 0.1],
    [0.55, 0.25],
    [0.75, 1],
  ],
];

function ProcessStepsView({
  steps = [],
  stepLabel = "Step",
}: ProcessStepsProps) {
  const ref = useScrollProgress<HTMLDivElement>((progress, element) => {
    element
      .querySelectorAll<HTMLElement>("[data-step-fade]")
      .forEach((card) => {
        const frames = stepFrames[Number(card.dataset.stepFade)];
        if (frames?.length)
          card.style.opacity = String(keyframe(progress, frames));
      });
  }, 50);
  return (
    <Block className="home-match">
      <div className="site-wrap">
        <div className="home-match-head">
          <Wipe>
            <EText path="title" as="h2" multiline className="t-h2" />
          </Wipe>
        </div>
        <Reveal delay={0.2}>
          <EText
            path="text"
            as="p"
            multiline
            className="home-match-text t-lg"
          />
        </Reveal>
        <Reveal>
          <div ref={ref} className="home-steps">
            {steps.map((step, i) => {
              const last = i === steps.length - 1;
              return (
                <Fragment
                  // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                  key={i}
                >
                  <div className="home-step-mark">
                    <span
                      className="home-step-icon"
                      data-tone={brandToneOf(
                        step.tone,
                        stepTones[i % 4] ?? "pink",
                      )}
                    >
                      <FeatureIconView name={step.icon ?? "layers"} />
                    </span>
                    {!last && (
                      <span aria-hidden="true" className="home-step-line" />
                    )}
                  </div>
                  <div
                    className="home-step"
                    data-step-fade={i > 0 && i < 4 ? i : undefined}
                  >
                    <p className="home-step-label t-h6">
                      {stepLabel} {String(i + 1).padStart(2, "0")}
                    </p>
                    <EText
                      path={`steps.${i}.title`}
                      as="h3"
                      className="home-step-name t-h3"
                    />
                    <EText
                      path={`steps.${i}.text`}
                      as="p"
                      multiline
                      className="home-step-text t-lg"
                    />
                    {!last && (
                      <div aria-hidden="true" className="home-step-space" />
                    )}
                  </div>
                </Fragment>
              );
            })}
          </div>
        </Reveal>
      </div>
    </Block>
  );
}

export const ProcessSteps = defineBlock(ProcessStepsView, {
  label: "Process steps",
  fields: [
    titleField,
    textField(),
    { type: "text", key: "stepLabel", label: "Step label" },
    {
      type: "list",
      key: "steps",
      label: "Steps",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Title" },
        textField(),
        { type: "icon", key: "icon", label: "Icon" },
        brandToneField("tone", "Circle colour"),
      ],
      make: () => ({
        title: "New step",
        text: "What happens in this step.",
        icon: "sparkles",
        tone: "pink",
      }),
      max: blockListLimits.ProcessSteps.steps,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type BigTickerProps = { tone?: Tone; text?: string };

/** The brand mark between repeats: the hero's orange disc round a square. */
function TickerMark() {
  return (
    <span aria-hidden="true" className="home-ticker-mark">
      <span />
    </span>
  );
}

function BigTickerView({ tone = "light" }: BigTickerProps) {
  const editing = useEditing();
  const [text] = useBlockProp<string>("text");
  const line = (text ?? "").trim();
  // Enough repeats that one copy spans the widest page (about 50px a letter).
  const repeats = Math.min(8, Math.max(1, Math.ceil(40 / (line.length || 1))));
  return (
    <Block
      className={
        tone === "dark" ? "home-ticker home-ticker-dark" : "home-ticker"
      }
    >
      {editing ? (
        <div className="site-wrap home-ticker-edit">
          <EText path="text" as="p" className="home-ticker-text t-hero" />
          <TickerMark />
        </div>
      ) : (
        <>
          <p className="sr-only">{line}</p>
          <Ticker>
            {Array.from({ length: repeats }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: identical repeats
              <span key={i} className="home-ticker-item">
                <span className="home-ticker-text t-hero">{line || " "}</span>
                <TickerMark />
              </span>
            ))}
          </Ticker>
        </>
      )}
    </Block>
  );
}

export const BigTicker = defineBlock(BigTickerView, {
  label: "Big ticker",
  fields: [
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["light", "White"],
        ["dark", "Near-black"],
      ],
    },
    { type: "text", key: "text", label: "Text" },
  ],
});

/* ------------------------------------------------------------------ */

/** A question, its answer, and optionally a link under it, like a doc that says more. */
export type FaqItem = { question?: string; answer?: string; link?: Link };
export type FaqListProps = {
  /** "dark" (the reference's) or "light". */
  tone?: Tone;
  anchor?: string;
  title?: string;
  /** The stamp on the title's end ({ label, href }). */
  cta?: Link;
  items?: FaqItem[];
  joined?: boolean;
  /** Earlier designs' side column; not shown. */
  note?: string;
  intro?: string;
  askLabel?: string;
};

/** The reference's plus (a 14-unit cross, 1.4 thick, round ends). */
function FaqPlus() {
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden="true"
      className="home-faq-plus"
      fill="none"
    >
      <path
        d="M7 0.7v12.6M0.7 7h12.6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function FaqListView({
  tone = "dark",
  anchor,
  items = [],
  joined = false,
}: FaqListProps) {
  const editing = useEditing();
  const light = tone === "light";
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Block
      id={anchor}
      className={[
        "home-faq",
        light ? "home-faq-light" : "home-faq-dark",
        joined ? "home-faq-joined" : undefined,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="site-wrap">
        <div className="home-faq-block">
          <StampTitle
            explore="cta"
            wipe={light ? "#fff" : "var(--neutral)"}
            dark={!light}
          />
          <div className="home-faq-list">
            {items.map((item, i) => {
              const isOpen = editing || open === i;
              const id = `${anchor || "faq"}-${i}`;
              return (
                <Reveal
                  // biome-ignore lint/suspicious/noArrayIndexKey: questions have no ids
                  key={i}
                  className="home-faq-item"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={id}
                    onClick={() => setOpen(open === i ? null : i)}
                    className="home-faq-question"
                  >
                    <EText
                      path={`items.${i}.question`}
                      className="home-faq-q t-h4"
                    />
                    <span aria-hidden="true" className="home-faq-icon">
                      <FaqPlus />
                    </span>
                  </button>
                  <div
                    id={id}
                    className="home-faq-answers"
                    data-open={isOpen || undefined}
                  >
                    <div>
                      <EText
                        path={`items.${i}.answer`}
                        as="p"
                        multiline
                        className="home-faq-answer t-lg"
                      />
                      {item.link?.label && (
                        <ELink
                          path={`items.${i}.link`}
                          arrow
                          className="home-faq-link t-lg"
                        />
                      )}
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </div>
    </Block>
  );
}

export const FaqList = defineBlock(FaqListView, {
  label: "FAQ list",
  fields: [
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["dark", "Dark"],
        ["light", "Light"],
      ],
    },
    anchorField,
    titleField,
    { type: "link", key: "cta", label: "Stamp" },
    {
      type: "list",
      key: "items",
      label: "Questions",
      title: "question",
      fields: [
        { type: "text", key: "question", label: "Question" },
        textField("answer", "Answer"),
        { type: "link", key: "link", label: "Link under the answer" },
      ],
      make: () => ({ question: "A new question?", answer: "Its answer." }),
      max: blockListLimits.FaqList.items,
    },
    { type: "toggle", key: "joined", label: "Join the section above" },
  ],
});
