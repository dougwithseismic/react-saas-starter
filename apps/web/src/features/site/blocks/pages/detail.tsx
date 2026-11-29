/*
 * A feature's detail sections, measured from the reference's service detail
 * page: "What this service includes" (a centred heading, then pastel cards
 * three to a row on 4px corners, each with a dark icon tile, a Tanker name
 * and a line), "Why it matters" (the near-black band with four centred
 * points under pastel icon tiles) and the how-it-works page's timeline (a
 * grey band with four pastel step cards). Cards slide in 0.2s apart. Below
 * 992 the cards go two to a row, below 768 (points below 480) one.
 *
 * Pages saved with the earlier layout (lead, image, parts with paragraphs,
 * checks and steps, and the sidebar menu) still render: their checks become
 * the cards, their paragraphs the points and their steps the timeline.
 */
import type { CSSProperties } from "react";
import { type Tone, Wipe } from "../../kit/brand";
import { EText, Reveal, useBlockProp, useEditing } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { FeatureIconView, featureIconOptions } from "../../kit/glyph";
import { defineBlock } from "../../kit/ui";
import { cx, PAD_Y, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
type Item = { icon?: string; title?: string; text?: string };
export type ArticlePart = {
  title?: string;
  paragraphs?: { text?: string }[];
  checks?: { text?: string }[];
  steps?: { text?: string }[];
};
export type ServiceDetailProps = {
  /** The cards' heading and the line under it. */
  includedTitle?: string;
  lead?: string;
  included?: Item[];
  /** The dark band's heading and its points. */
  mattersTitle?: string;
  matters?: Item[];
  /** The timeline's heading, the line under it and its steps. */
  stepsTitle?: string;
  stepsText?: string;
  steps?: Item[];
  // The earlier layout's props, read when the lists above are unset.
  menuTitle?: string;
  links?: Link[];
  icons?: { icon?: string }[];
  cta?: { title?: string; text?: string; link?: Link };
  image?: { src?: string; alt?: string };
  parts?: ArticlePart[];
};

const includeTones: Tone[] = [
  "sky",
  "apricot",
  "rose",
  "lemon",
  "mint",
  "peach",
];
const stepTones: Tone[] = ["sky", "mint", "rose", "lemon"];
// The reference's point tiles: pink, a leaf green, cyan and orange.
const pointTiles = ["var(--pink)", "#caf291", "var(--cyan)", "var(--primary)"];

/** The props to draw: the lists, or the earlier layout's parts read as them. */
function resolve(props: ServiceDetailProps) {
  const parts = props.parts ?? [];
  const included: Item[] =
    props.included ??
    (parts[0]?.checks ?? []).map((check) => ({ title: check.text }));
  const matters: Item[] =
    props.matters ??
    parts.flatMap((part) =>
      (part.paragraphs ?? []).map((paragraph) => ({
        title: part.title,
        text: paragraph.text,
      })),
    );
  const steps: Item[] =
    props.steps ??
    parts.flatMap((part) =>
      (part.steps ?? []).map((step) => ({ title: step.text })),
    );
  return { included, matters, steps, legacy: !props.included };
}

function Tile({
  icon,
  size,
  className,
  style,
}: {
  icon?: string;
  size: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx("flex flex-none items-center justify-center", className)}
      style={style}
    >
      <FeatureIconView name={icon ?? "layers"} size={size} />
    </span>
  );
}

function Heading({
  path,
  text,
  dark = false,
}: {
  path: string;
  text?: string;
  dark?: boolean;
}) {
  const enabled = useEditing();
  const [value] = useBlockProp<string>(text ?? "");
  return (
    <div
      className="flex flex-col items-center text-center"
      style={{ marginBottom: "var(--pages-head-gap)" }}
    >
      <Wipe wipe={dark ? "var(--neutral)" : "#fff"}>
        <EText
          path={path}
          as="h2"
          multiline
          className="t-h2 max-w-[1060px]"
          style={{ color: dark ? "var(--off-white)" : "var(--neutral)" }}
        />
      </Wipe>
      {text && (enabled || value) && (
        <EText
          path={text}
          as="p"
          multiline
          className="t-lg mt-6 max-w-[730px]"
          style={{ color: dark ? "var(--light-text)" : "var(--dark-text)" }}
        />
      )}
    </div>
  );
}

function ServiceDetailView(props: ServiceDetailProps) {
  const { included, matters, steps, legacy } = resolve(props);
  // Saved pages of the earlier layout keep their text in "parts"; the
  // editor edits them there.
  const base = legacy
    ? null
    : { included: "included", matters: "matters", steps: "steps" };
  return (
    <Section className="pages-detail">
      {included.length > 0 && (
        <div className={cx("bg-white", PAD_Y)}>
          <div className={WRAP}>
            <Heading
              path={base ? "includedTitle" : "parts.0.title"}
              text="lead"
            />
            <div className="grid grid-cols-(--pages-cols-3) gap-5">
              {included.map((item, i) => (
                <Reveal
                  // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                  key={i}
                  delay={(i % 3) * 0.2}
                  className="flex"
                >
                  <div
                    data-tone={includeTones[i % includeTones.length]}
                    className="pages-include-card"
                  >
                    <Tile icon={item.icon} size={32} className="pages-tile" />
                    <div className="flex flex-col gap-2">
                      {base ? (
                        <>
                          <EText
                            path={`${base.included}.${i}.title`}
                            as="h3"
                            className="t-h5"
                            style={{ color: "var(--neutral)" }}
                          />
                          <EText
                            path={`${base.included}.${i}.text`}
                            as="p"
                            multiline
                            className="t-lg"
                            style={{ color: "var(--dark-text)" }}
                          />
                        </>
                      ) : (
                        <EText
                          path={`parts.0.checks.${i}.text`}
                          as="h3"
                          className="t-h5"
                          style={{ color: "var(--neutral)" }}
                        />
                      )}
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      )}
      {matters.length > 0 && (
        <div className={PAD_Y} style={{ background: "var(--neutral)" }}>
          <div className={WRAP}>
            <Heading path={base ? "mattersTitle" : "parts.1.title"} dark />
            <div className="pages-points">
              {matters.map((item, i) => (
                <Reveal
                  // biome-ignore lint/suspicious/noArrayIndexKey: points have no ids
                  key={i}
                  delay={(i % 4) * 0.2}
                  className="pages-point"
                >
                  <Tile
                    icon={item.icon}
                    size={24}
                    className="mb-5 size-10 rounded-[4px] p-2"
                    style={{
                      background: pointTiles[i % pointTiles.length],
                      color: "var(--neutral)",
                    }}
                  />
                  {base ? (
                    <EText
                      path={`${base.matters}.${i}.title`}
                      as="h3"
                      className="t-h5 mb-1"
                      style={{ color: "var(--off-white)" }}
                    />
                  ) : (
                    <h3 className="t-h5 mb-1 text-(--off-white)">
                      {item.title}
                    </h3>
                  )}
                  <EText
                    path={
                      base
                        ? `${base.matters}.${i}.text`
                        : legacyParagraph(props.parts ?? [], i)
                    }
                    as="p"
                    multiline
                    className="t-body"
                    style={{ color: "var(--light-text)" }}
                  />
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      )}
      {steps.length > 0 && (
        <div className={PAD_Y} style={{ background: "var(--card)" }}>
          <div className={WRAP}>
            <Heading path="stepsTitle" text="stepsText" />
            <div className="grid grid-cols-(--pages-cols-4) gap-5">
              {steps.map((item, i) => (
                <Reveal
                  // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                  key={i}
                  delay={(i % 4) * 0.2}
                  className="flex"
                >
                  <div
                    data-tone={stepTones[i % stepTones.length]}
                    className="pages-step-card"
                  >
                    <Tile icon={item.icon} size={32} className="pages-tile" />
                    <div className="flex flex-col gap-2">
                      <EText
                        path={
                          base
                            ? `${base.steps}.${i}.title`
                            : legacyStep(props.parts ?? [], i)
                        }
                        as="h3"
                        className="t-h5"
                        style={{ color: "var(--neutral)" }}
                      />
                      {base && (
                        <EText
                          path={`${base.steps}.${i}.text`}
                          as="p"
                          multiline
                          className="t-body"
                          style={{ color: "var(--dark-text)" }}
                        />
                      )}
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

/** The path of the earlier layout's nth paragraph, counted across parts. */
function legacyParagraph(parts: ArticlePart[], n: number) {
  let count = 0;
  for (const [i, part] of parts.entries()) {
    const length = part.paragraphs?.length ?? 0;
    if (n < count + length) return `parts.${i}.paragraphs.${n - count}.text`;
    count += length;
  }
  return "";
}

/** The path of the earlier layout's nth step, counted across parts. */
function legacyStep(parts: ArticlePart[], n: number) {
  let count = 0;
  for (const [i, part] of parts.entries()) {
    const length = part.steps?.length ?? 0;
    if (n < count + length) return `parts.${i}.steps.${n - count}.text`;
    count += length;
  }
  return "";
}

const itemList = (
  key: string,
  label: string,
  make: Item,
  max: number,
): Field => ({
  type: "list",
  key,
  label,
  title: "title",
  fields: [
    {
      type: "choice",
      key: "icon",
      label: "Icon",
      options: featureIconOptions,
    },
    { type: "text", key: "title", label: "Title" },
    { type: "text", key: "text", label: "Text", multiline: true },
  ],
  make: () => make,
  max,
});

const fields: Field[] = [
  {
    type: "text",
    key: "includedTitle",
    label: "Cards heading",
    multiline: true,
  },
  { type: "text", key: "lead", label: "Line under it", multiline: true },
  itemList(
    "included",
    "Cards",
    { icon: "layers", title: "Something included" },
    9,
  ),
  {
    type: "text",
    key: "mattersTitle",
    label: "Dark band heading",
    multiline: true,
  },
  itemList(
    "matters",
    "Points",
    { icon: "zap", title: "A reason", text: "Why it matters." },
    4,
  ),
  { type: "text", key: "stepsTitle", label: "Steps heading", multiline: true },
  { type: "text", key: "stepsText", label: "Line under it", multiline: true },
  itemList("steps", "Steps", { icon: "rocket", title: "A step" }, 8),
];

export const ServiceDetail = defineBlock(ServiceDetailView, {
  label: "Feature detail",
  fields,
});
