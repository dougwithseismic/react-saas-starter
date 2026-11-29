/*
 * Use-case and integration pages (PRD 55): an opening with the facts card,
 * the points that matter, "Try it in the demo" steps with the docs beside
 * them, and cards that link the pages together. They stay whole in the
 * editor (no preset), like the comparison blocks, and edit in place.
 * DemoSteps is a HowTo and SolutionCards an ItemList in the page's
 * structured data (solutionStructuredData in packages/contracts).
 */
import { blockListLimits } from "@repo/contracts";
import { ArrowUpRight } from "lucide-react";
import {
  ELink,
  EText,
  getPath,
  Line,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { FeatureIconView } from "../kit/glyph";
import { defineBlock, Kicker } from "../kit/ui";
import { Chip, cx, FAINT, Frame, PAD_Y, Section, WRAP } from "./pages/shared";

type Link = { label?: string; href?: string };
const iconField = (key = "icon", label = "Icon"): Field => ({
  type: "icon",
  key,
  label,
});

/** A round icon: lime on deep teal, or deep teal on mint. */
function Disc({
  icon,
  tone = "mint",
  size = 48,
  className,
}: {
  icon?: string;
  tone?: "mint" | "lime" | "deep";
  size?: number;
  className?: string;
}) {
  const colours = {
    mint: { background: "var(--mint)", color: "var(--deep)" },
    lime: { background: "var(--lime)", color: "var(--deep)" },
    deep: { background: "var(--deep-2)", color: "var(--lime)" },
  }[tone];
  return (
    <span
      aria-hidden="true"
      className={cx("grid shrink-0 place-items-center rounded-full", className)}
      style={{ ...colours, width: size, height: size }}
    >
      <FeatureIconView name={icon ?? "layers"} size={Math.round(size / 2.2)} />
    </span>
  );
}

// ---------------------------------------------------------------- Hero

export type SolutionHeroProps = {
  label?: string;
  title?: string;
  text?: string;
  cta?: Link;
  docs?: Link;
  icon?: string;
  /** An integration's second icon, shown joined to the first. */
  partnerIcon?: string;
  cardTitle?: string;
  facts?: { label?: string; value?: string }[];
};

function SolutionHeroView({
  icon,
  partnerIcon,
  facts = [],
}: SolutionHeroProps) {
  const editing = useEditing();
  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "pt-[72px] @max-[1280px]/page:pt-12 @max-[810px]/page:pt-8",
        )}
      >
        <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-end gap-16 @max-[1280px]/page:grid-cols-1 @max-[1280px]/page:gap-12 @max-[810px]/page:gap-10">
          <div className="flex flex-col items-start gap-6 @max-[810px]/page:gap-5">
            <Chip path="label" tone="lime" />
            <EText
              path="title"
              as="h1"
              multiline
              className="t-h1 max-w-[760px]"
            />
            <EText
              path="text"
              as="p"
              multiline
              className="t-lg max-w-[600px]"
              style={{ color: "var(--muted)" }}
            />
            <div className="mt-2 flex flex-wrap gap-3 @max-[810px]/page:w-full @max-[810px]/page:flex-col">
              <ELink
                path="cta"
                variant="dark"
                className="@max-[810px]/page:justify-center"
              />
              <ELink
                path="docs"
                variant="outline-dark"
                className="@max-[810px]/page:justify-center"
              />
            </div>
          </div>

          <Reveal>
            <Frame deep>
              <div
                className="flex flex-col rounded-[2px] p-8 text-white @max-[810px]/page:p-6"
                style={{ background: "var(--deep)" }}
              >
                <div className="flex items-center gap-4">
                  <span className="flex">
                    <Disc icon={icon} tone="lime" size={44} />
                    {(partnerIcon || editing) && (
                      <Disc
                        icon={partnerIcon}
                        tone="deep"
                        size={44}
                        className="-ml-3 ring-2 ring-(--deep)"
                      />
                    )}
                  </span>
                  <EText
                    path="cardTitle"
                    className="t-body"
                    placeholder="At a glance"
                    style={{ color: "#ffffffb3" }}
                  />
                </div>
                <dl className="mt-8 flex flex-col @max-[810px]/page:mt-6">
                  {facts.map((_, i) => (
                    <div
                      // biome-ignore lint/suspicious/noArrayIndexKey: facts have no ids
                      key={i}
                      className="flex flex-col"
                    >
                      {i > 0 && <Line color={FAINT} className="my-4" />}
                      <div className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] gap-6 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-1">
                        <EText
                          path={`facts.${i}.label`}
                          as="dt"
                          className="t-sm"
                          style={{ color: "#ffffff99" }}
                        />
                        <EText
                          path={`facts.${i}.value`}
                          as="dd"
                          multiline
                          className="t-body"
                        />
                      </div>
                    </div>
                  ))}
                </dl>
              </div>
            </Frame>
          </Reveal>
        </div>
      </div>
    </Section>
  );
}

export const SolutionHero = defineBlock(SolutionHeroView, {
  label: "Use case opening",
  fields: [
    { type: "text", key: "label", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "link", key: "cta", label: "Button" },
    { type: "link", key: "docs", label: "Second button" },
    iconField(),
    iconField("partnerIcon", "Second icon (integrations)"),
    { type: "text", key: "cardTitle", label: "Card heading" },
    {
      type: "list",
      key: "facts",
      label: "Facts",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "text", key: "value", label: "Value", multiline: true },
      ],
      make: () => ({ label: "Where it lives", value: "Admin → Pages" }),
      max: 6,
    },
  ],
});

// ---------------------------------------------------------------- Points

export type SolutionPointsProps = {
  kicker?: string;
  title?: string;
  text?: string;
  items?: { icon?: string; title?: string; text?: string }[];
};

function SolutionPointsView({ items = [] }: SolutionPointsProps) {
  const pairs = items.length === 2 || items.length === 4;
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <div className="flex max-w-[760px] flex-col gap-5">
          <Kicker path="kicker" />
          <EText path="title" as="h2" multiline className="t-h2" />
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg"
            style={{ color: "var(--muted)" }}
          />
        </div>
        <Reveal className="mt-12 @max-[810px]/page:mt-8">
          <Frame>
            <ul
              className={cx(
                "grid gap-[2px] @max-[810px]/page:grid-cols-1",
                pairs
                  ? "grid-cols-2"
                  : "grid-cols-3 @max-[1280px]/page:grid-cols-2",
              )}
            >
              {items.map((item, i) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: points have no ids
                  key={i}
                  className="flex min-h-[260px] flex-col gap-4 rounded-[2px] bg-white p-8 @max-[810px]/page:min-h-0 @max-[810px]/page:p-6"
                >
                  <Disc icon={item.icon} />
                  <div className="mt-auto flex flex-col gap-3 pt-8 @max-[810px]/page:pt-4">
                    <EText path={`items.${i}.title`} as="h3" className="t-h4" />
                    <EText
                      path={`items.${i}.text`}
                      as="p"
                      multiline
                      className="t-body"
                      style={{ color: "var(--muted)" }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </Frame>
        </Reveal>
      </div>
    </Section>
  );
}

export const SolutionPoints = defineBlock(SolutionPointsView, {
  label: "Use case points",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "items",
      label: "Points",
      title: "title",
      fields: [
        iconField(),
        { type: "text", key: "title", label: "Heading" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({
        icon: "layers",
        title: "A point",
        text: "Why it matters.",
      }),
      max: blockListLimits.SolutionPoints.items,
    },
  ],
});

// ---------------------------------------------------------------- Demo steps

export type DemoStepsProps = {
  kicker?: string;
  title?: string;
  text?: string;
  cta?: Link;
  note?: string;
  docsTitle?: string;
  docs?: Link[];
  steps?: { title?: string; text?: string }[];
};

function DocLink({ index }: { index: number }) {
  const editing = useEditing();
  const [link] = useBlockProp<Link>(`docs.${index}`);
  if (!editing && !link?.label) return null;
  return (
    <SiteLink
      href={link?.href ?? ""}
      className="group/doc flex items-center justify-between gap-4 py-4 transition-colors hover:text-(--lime)"
    >
      <EText
        path={`docs.${index}.label`}
        className="t-body"
        placeholder="Doc"
      />
      <ArrowUpRight
        aria-hidden="true"
        size={18}
        strokeWidth={1.75}
        className="shrink-0 transition-transform duration-300 group-hover/doc:translate-x-0.5 group-hover/doc:-translate-y-0.5"
      />
    </SiteLink>
  );
}

function DemoStepsView({ docs = [], steps = [] }: DemoStepsProps) {
  return (
    <Section
      id="demo"
      className="text-white"
      style={{ background: "var(--deep)" }}
    >
      <div className={cx(WRAP, PAD_Y)}>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-20 @max-[1280px]/page:grid-cols-1 @max-[1280px]/page:gap-12">
          <div className="flex flex-col items-start gap-5 self-start @min-[1280px]/page:sticky @min-[1280px]/page:top-32">
            <Kicker path="kicker" tone="light" />
            <EText path="title" as="h2" multiline className="t-h2" />
            <EText
              path="text"
              as="p"
              multiline
              className="t-lg"
              style={{ color: "#ffffffb3" }}
            />
            <ELink path="cta" variant="light" className="mt-3" />
            <EText
              path="note"
              as="p"
              multiline
              className="t-sm"
              style={{ color: "#ffffff80" }}
            />
            {docs.length > 0 && (
              <div className="mt-6 flex w-full flex-col">
                <EText
                  path="docsTitle"
                  as="p"
                  className="t-sm pb-2"
                  placeholder="Read the docs"
                  style={{ color: "var(--lime)" }}
                />
                {docs.map((_, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                  <div key={i} className="flex flex-col">
                    <Line color={FAINT} />
                    <DocLink index={i} />
                  </div>
                ))}
                <Line color={FAINT} />
              </div>
            )}
          </div>

          <ol className="flex flex-col">
            {steps.map((_, i) => (
              <Reveal
                as="li"
                // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                key={i}
                delay={i * 0.06}
                className="flex flex-col"
              >
                {i > 0 && <Line color={FAINT} />}
                <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-6 py-9 @max-[810px]/page:grid-cols-[48px_minmax(0,1fr)] @max-[810px]/page:gap-4 @max-[810px]/page:py-7">
                  <span
                    aria-hidden="true"
                    className="t-h3 tabular-nums"
                    style={{ color: "var(--lime)" }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="flex flex-col gap-3 pt-1">
                    <EText path={`steps.${i}.title`} as="h3" className="t-h5" />
                    <EText
                      path={`steps.${i}.text`}
                      as="p"
                      multiline
                      className="t-body"
                      style={{ color: "#ffffffb3" }}
                    />
                  </div>
                </div>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}

export const DemoSteps = defineBlock(DemoStepsView, {
  label: "Try it in the demo",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "link", key: "cta", label: "Button" },
    { type: "text", key: "note", label: "Note", multiline: true },
    {
      type: "list",
      key: "steps",
      label: "Steps",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Step" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ title: "Open a screen", text: "What to look at there." }),
      max: 8,
    },
    { type: "text", key: "docsTitle", label: "Docs heading" },
    {
      type: "list",
      key: "docs",
      label: "Docs",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "href", key: "href", label: "Link to" },
      ],
      make: () => ({ label: "A doc", href: "/docs" }),
      max: 5,
    },
  ],
});

// ---------------------------------------------------------------- Cards

export type SolutionCardsProps = {
  kicker?: string;
  title?: string;
  text?: string;
  cards?: {
    label?: string;
    icon?: string;
    title?: string;
    text?: string;
    link?: Link;
  }[];
};

function SolutionCard({ index }: { index: number }) {
  const [card] = useBlockProp<NonNullable<SolutionCardsProps["cards"]>[number]>(
    `cards.${index}`,
  );
  const href = String(getPath(card, "link.href") ?? "");
  return (
    <SiteLink
      href={href}
      className="group/card flex h-full min-h-[300px] flex-col gap-4 rounded-[2px] bg-white p-8 transition-colors duration-300 hover:bg-(--mint) @max-[810px]/page:min-h-0 @max-[810px]/page:p-6"
    >
      <span className="flex items-center justify-between gap-4">
        <Disc icon={card?.icon} size={44} />
        <Chip path={`cards.${index}.label`} />
      </span>
      <span className="mt-auto flex flex-col gap-3 pt-10 @max-[810px]/page:pt-4">
        <EText path={`cards.${index}.title`} as="h3" className="t-h4" />
        <EText
          path={`cards.${index}.text`}
          as="p"
          multiline
          className="t-body"
          style={{ color: "var(--muted)" }}
        />
      </span>
      <span className="t-body inline-flex items-center gap-1.5 font-medium">
        <EText path={`cards.${index}.link.label`} placeholder="Read more" />
        <ArrowUpRight
          aria-hidden="true"
          size={16}
          strokeWidth={2}
          className="transition-transform duration-300 group-hover/card:translate-x-0.5 group-hover/card:-translate-y-0.5"
        />
      </span>
    </SiteLink>
  );
}

function SolutionCardsView({ cards = [] }: SolutionCardsProps) {
  const four = cards.length === 4;
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <div className="flex max-w-[760px] flex-col gap-5">
          <Kicker path="kicker" />
          <EText path="title" as="h2" multiline className="t-h2" />
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg"
            style={{ color: "var(--muted)" }}
          />
        </div>
        <Reveal className="mt-12 @max-[810px]/page:mt-8">
          <Frame>
            <ul
              className={cx(
                "grid gap-[2px] @max-[1280px]/page:grid-cols-2 @max-[810px]/page:grid-cols-1",
                four ? "grid-cols-4" : "grid-cols-3",
              )}
            >
              {cards.map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                <li key={i}>
                  <SolutionCard index={i} />
                </li>
              ))}
            </ul>
          </Frame>
        </Reveal>
      </div>
    </Section>
  );
}

export const SolutionCards = defineBlock(SolutionCardsView, {
  label: "Use case cards",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "cards",
      label: "Cards",
      title: "title",
      fields: [
        { type: "text", key: "label", label: "Label" },
        iconField(),
        { type: "text", key: "title", label: "Heading" },
        { type: "text", key: "text", label: "Text", multiline: true },
        { type: "link", key: "link", label: "Link" },
      ],
      make: () => ({
        label: "Use case",
        icon: "layers",
        title: "A page",
        text: "What it's about.",
        link: { label: "Read more", href: "/" },
      }),
      max: blockListLimits.SolutionCards.cards,
    },
  ],
});
