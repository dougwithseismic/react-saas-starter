/*
 * The reference's "Process" section, in three blocks that sit together on
 * the home page: ProcessSteps (numbered steps that stack as they stick under
 * the header), BigTicker (a 144px line of type scrolling past) and FaqList
 * (an accordion of questions; its anchor id makes /contact#faqs land on it).
 * "Joined" removes the padding between neighbours so they read as one
 * section, as in the reference.
 */
import { blockListLimits } from "@repo/contracts";
import { Check } from "lucide-react";
import { useState } from "react";
import {
  EImage,
  ELink,
  EText,
  Line,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { Ticker } from "../../kit/motion";
import { Block, defineBlock } from "../../kit/ui";
import {
  anchorField,
  checksField,
  FillHeading,
  HomeKicker,
  kickerField,
  type Tone,
  textField,
  titleField,
  toneField,
  toneOf,
  WRAP,
} from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

const PAD_TOP = "pt-[132px] @max-[1280px]/page:pt-24 @max-[810px]/page:pt-16";
const PAD_BOTTOM =
  "pb-[132px] @max-[1280px]/page:pb-24 @max-[810px]/page:pb-16";
/** The gap between the joined parts: 48 / 32 / 24. */
const JOIN_BOTTOM = "pb-12 @max-[1280px]/page:pb-8 @max-[810px]/page:pb-6";
const joinedField: Field = {
  type: "toggle",
  key: "joined",
  label: "Join the next section",
};

/* ------------------------------------------------------------------ */

export type ProcessStep = {
  title?: string;
  text?: string;
  checks?: { text?: string }[];
  image?: Image;
};
export type ProcessStepsProps = {
  kicker?: string;
  title?: string;
  steps?: ProcessStep[];
  joined?: boolean;
};

function ProcessStepsView({ steps = [], joined = false }: ProcessStepsProps) {
  return (
    <Block className="bg-white" style={{ color: "var(--ink)" }}>
      <div
        className={`${WRAP} ${PAD_TOP} ${joined ? JOIN_BOTTOM : PAD_BOTTOM} flex flex-col gap-16 @max-[1280px]/page:gap-12 @max-[810px]/page:gap-10`}
      >
        <div className="grid grid-cols-[472fr_109fr_779fr] items-center @max-[1280px]/page:flex @max-[1280px]/page:flex-col @max-[1280px]/page:items-start @max-[1280px]/page:gap-2 @max-[810px]/page:gap-1.5">
          <HomeKicker path="kicker" />
          <div aria-hidden="true" className="@max-[1280px]/page:hidden" />
          <FillHeading
            path="title"
            className="@max-[1280px]/page:max-w-[796px]"
          />
        </div>
        <ol>
          {steps.map((step, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
              key={i}
              className="sticky top-[97px] bg-white @max-[1280px]/page:top-[76px]"
            >
              <Line />
              <div className="flex gap-[176px] py-12 @max-[1280px]/page:gap-8 @max-[1280px]/page:py-9 @max-[810px]/page:gap-0 @max-[810px]/page:py-6">
                <span
                  aria-hidden="true"
                  className="t-step w-[72px] flex-none self-end"
                  style={{ color: "var(--line)" }}
                >
                  {i + 1}
                </span>
                <div className="grid min-w-0 flex-1 grid-cols-2 gap-24 @max-[1280px]/page:gap-12 @max-[810px]/page:grid-cols-1">
                  <div className="flex h-[316px] flex-col justify-between gap-6 @max-[1280px]/page:h-[286px] @max-[810px]/page:h-auto">
                    <div className="flex flex-col gap-4 @max-[810px]/page:gap-3">
                      <EText
                        path={`steps.${i}.title`}
                        as="h3"
                        className="t-h4"
                      />
                      <EText
                        path={`steps.${i}.text`}
                        as="p"
                        multiline
                        className="t-body"
                        style={{ color: "var(--muted)" }}
                      />
                    </div>
                    <ul className="flex flex-col gap-3 @max-[810px]/page:gap-2">
                      {(step.checks ?? []).map((_, j) => (
                        <li
                          // biome-ignore lint/suspicious/noArrayIndexKey: checklist points have no ids
                          key={j}
                          className="flex flex-col gap-3 @max-[810px]/page:gap-2"
                        >
                          {j > 0 && <Line />}
                          <span className="flex items-center gap-3">
                            <Check
                              size={16}
                              strokeWidth={2.5}
                              aria-hidden="true"
                              className="flex-none p-0.5"
                              style={{ color: "var(--deep)" }}
                            />
                            <EText
                              path={`steps.${i}.checks.${j}.text`}
                              className="t-body"
                              style={{ color: "var(--muted)" }}
                            />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <EImage
                    path={`steps.${i}.image`}
                    reveal="zoom"
                    className="h-[316px] @max-[1280px]/page:h-[286px] @max-[810px]/page:h-[182px]"
                    style={{ background: "var(--deep)" }}
                  />
                </div>
              </div>
            </li>
          ))}
          <li aria-hidden="true" className="relative bg-white">
            <Line />
          </li>
        </ol>
      </div>
    </Block>
  );
}

export const ProcessSteps = defineBlock(ProcessStepsView, {
  label: "Process steps",
  fields: [
    kickerField,
    titleField,
    {
      type: "list",
      key: "steps",
      label: "Steps",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Title" },
        textField(),
        checksField(),
        { type: "image", key: "image", label: "Image" },
      ],
      make: () => ({
        title: "New step",
        text: "What happens in this step.",
        checks: [{ text: "A point" }],
        image: { src: "/site/step-1.webp", alt: "" },
      }),
      max: blockListLimits.ProcessSteps.steps,
    },
    joinedField,
  ],
});

/* ------------------------------------------------------------------ */

export type BigTickerProps = { tone?: Tone; text?: string };

function BigTickerView({ tone = "light" }: BigTickerProps) {
  const t = toneOf(tone);
  const editing = useEditing();
  const [text] = useBlockProp<string>("text");
  const color = tone === "dark" ? "var(--deep-2)" : "var(--line)";
  return (
    <Block style={{ background: t.bg }}>
      <div className={`${WRAP} ${JOIN_BOTTOM}`}>
        {editing ? (
          <div className="overflow-hidden">
            <EText
              path="text"
              as="p"
              className="t-display whitespace-nowrap"
              style={{ color }}
            />
          </div>
        ) : (
          <>
            <p className="sr-only">{text}</p>
            <Ticker className="t-display">
              <p className="t-display whitespace-nowrap pr-3" style={{ color }}>
                {text || " "}
              </p>
            </Ticker>
          </>
        )}
      </div>
    </Block>
  );
}

export const BigTicker = defineBlock(BigTickerView, {
  label: "Big ticker",
  fields: [toneField, { type: "text", key: "text", label: "Text" }],
});

/* ------------------------------------------------------------------ */

export type FaqItem = { question?: string; answer?: string };
export type FaqListProps = {
  tone?: Tone;
  anchor?: string;
  title?: string;
  note?: string;
  intro?: string;
  askLabel?: string;
  cta?: Link;
  items?: FaqItem[];
  joined?: boolean;
};

function FaqListView({
  tone = "light",
  anchor,
  items = [],
  joined = false,
}: FaqListProps) {
  const t = toneOf(tone);
  const dark = tone === "dark";
  const [open, setOpen] = useState<number | null>(0);
  return (
    <Block
      id={anchor}
      className="scroll-mt-24"
      style={{ background: t.bg, color: t.text }}
    >
      <div
        className={`${WRAP} ${joined ? "" : PAD_TOP} ${PAD_BOTTOM} flex flex-col gap-12 @max-[1280px]/page:gap-9 @max-[810px]/page:gap-4`}
      >
        <div className="flex flex-col gap-6">
          <Line color={t.line} />
          <div className="grid grid-cols-2 items-center @max-[810px]/page:grid-cols-1">
            <EText path="title" as="h2" className="t-h4" />
            <HomeKicker
              path="note"
              tone={tone}
              align="end"
              className="t-sm justify-self-stretch text-[14px] @max-[810px]/page:hidden"
            />
          </div>
        </div>
        <div className="grid grid-cols-[340fr_340fr_680fr] @max-[1280px]/page:grid-cols-[287fr_75fr_574fr] @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-7">
          <div className="flex flex-col justify-between gap-10 @max-[810px]/page:gap-4">
            <EText
              path="intro"
              as="p"
              multiline
              className="t-lg @max-[810px]/page:text-[16px]"
              style={{ color: t.muted }}
            />
            <div className="flex flex-col items-start gap-4 @max-[810px]/page:gap-3">
              <EText
                path="askLabel"
                as="p"
                className="t-body"
                style={{ color: t.text }}
              />
              <ELink
                path="cta"
                variant={dark ? "light" : "dark"}
                className="home-btn"
              />
            </div>
          </div>
          <div aria-hidden="true" className="@max-[810px]/page:hidden" />
          <ul>
            {items.map((_, i) => {
              const isOpen = open === i;
              const id = `${anchor || "faq"}-${i}`;
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: questions have no ids
                <li key={i}>
                  {i > 0 && <Line color={t.line} delay={i * 0.05} />}
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={id}
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 pt-5 text-left transition-[padding] duration-500"
                    style={{
                      paddingBottom: isOpen ? 16 : 20,
                      color: dark ? "#fff" : "var(--ink-2)",
                    }}
                  >
                    <EText
                      path={`items.${i}.question`}
                      className="font-medium text-[20px] leading-[1.2] tracking-[-0.02em] @max-[810px]/page:text-[18px]"
                      style={{ fontFamily: "var(--font-display)" }}
                    />
                    <span
                      aria-hidden="true"
                      className="relative size-4 flex-none transition-transform duration-500"
                      style={{
                        transform: isOpen ? "rotate(45deg)" : "none",
                        transitionTimingFunction: "var(--ease-tween)",
                      }}
                    >
                      <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-current" />
                      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-current" />
                    </span>
                  </button>
                  <div
                    id={id}
                    className="home-collapse"
                    data-open={isOpen || undefined}
                  >
                    <div>
                      <EText
                        path={`items.${i}.answer`}
                        as="p"
                        multiline
                        className="t-body max-w-[544px] pb-5"
                        style={{ color: t.muted }}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Block>
  );
}

export const FaqList = defineBlock(FaqListView, {
  label: "FAQ list",
  fields: [
    toneField,
    anchorField,
    { type: "text", key: "title", label: "Heading" },
    { type: "text", key: "note", label: "Note" },
    textField("intro", "Intro"),
    { type: "text", key: "askLabel", label: "Above the button" },
    { type: "link", key: "cta", label: "Button" },
    {
      type: "list",
      key: "items",
      label: "Questions",
      title: "question",
      fields: [
        { type: "text", key: "question", label: "Question" },
        textField("answer", "Answer"),
      ],
      make: () => ({ question: "A new question?", answer: "Its answer." }),
      max: blockListLimits.FaqList.items,
    },
    { type: "toggle", key: "joined", label: "Join the section above" },
  ],
});
