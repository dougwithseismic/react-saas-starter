/*
 * TeamList (the reference's "Team") and CaseCards ("Case Studies").
 * TeamList: a label beside a filling heading, then a tall image beside ruled
 * rows (name, a line of detail and an arrow link); the row under the pointer
 * is solid with a heavy rule, the rest fade to 40%. CaseCards: three cards in
 * the frame, each an image with a tag, a title, text and "Read more", with a
 * centred closing line and buttons. With four cards the fourth shows only in
 * the two-column tablet grid.
 */
import { useState } from "react";
import {
  EImage,
  ELink,
  EText,
  Line,
  Reveal,
  SiteLink,
  useEditing,
} from "../../kit/editable";
import { Glyph } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import {
  CardFrame,
  FillHeading,
  HomeKicker,
  kickerField,
  PAD_Y,
  SECTION_GAP,
  SectionTitle,
  type Tone,
  textField,
  titleField,
  toneField,
  toneOf,
  WRAP,
} from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/* ------------------------------------------------------------------ */

export type TeamRow = { name?: string; text?: string; link?: Link };
export type TeamListProps = {
  kicker?: string;
  title?: string;
  image?: Image;
  rows?: TeamRow[];
  text?: string;
  primary?: Link;
  secondary?: Link;
};

function TeamListView({ rows = [] }: TeamListProps) {
  const editing = useEditing();
  const [active, setActive] = useState(0);
  return (
    <Block className="bg-white" style={{ color: "var(--ink)" }}>
      <div className={`${WRAP} ${PAD_Y} flex flex-col ${SECTION_GAP}`}>
        <div className="grid grid-cols-[472fr_109fr_779fr] items-center @max-[1280px]/page:flex @max-[1280px]/page:flex-col @max-[1280px]/page:items-start @max-[1280px]/page:gap-2 @max-[810px]/page:gap-1.5">
          <HomeKicker path="kicker" />
          <div aria-hidden="true" className="@max-[1280px]/page:hidden" />
          <FillHeading
            path="title"
            className="@max-[1280px]/page:max-w-[796px]"
          />
        </div>
        <div className="grid grid-cols-[472fr_109fr_779fr] @max-[1280px]/page:grid-cols-1">
          <EImage
            path="image"
            reveal="zoom"
            className="h-[673px] @max-[1280px]/page:hidden"
          />
          <div aria-hidden="true" className="@max-[1280px]/page:hidden" />
          <div className="flex flex-col gap-10">
            <ul className="flex flex-col" onMouseLeave={() => setActive(0)}>
              <li aria-hidden="true">
                <Line />
              </li>
              {rows.map((row, i) => {
                const on = i === active;
                return (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids
                    key={i}
                    onMouseEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                  >
                    <SiteLink
                      href={editing ? "" : (row.link?.href ?? "")}
                      aria-label={row.link?.label || row.name}
                      className="grid grid-cols-[254px_1fr_auto] items-center gap-4 py-6 transition-opacity duration-300 @max-[1280px]/page:grid-cols-[1fr_auto] @max-[1280px]/page:!opacity-100 @max-[1280px]/page:gap-x-4 @max-[1280px]/page:gap-y-1 @max-[1280px]/page:py-4"
                      style={{ opacity: on ? 1 : 0.4 }}
                    >
                      <EText
                        path={`rows.${i}.name`}
                        className="t-h5 @max-[1280px]/page:col-span-2"
                        style={{ color: "var(--ink-2)" }}
                      />
                      <EText
                        path={`rows.${i}.text`}
                        className="t-body"
                        style={{ color: "var(--muted)" }}
                      />
                      <span
                        className="justify-self-end"
                        style={{ color: "var(--ink-2)" }}
                      >
                        <Glyph name="arrowUpRight" size={20} />
                      </span>
                    </SiteLink>
                    <div
                      className="relative h-px"
                      style={{ background: "var(--line)" }}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-[-1px] h-[3px] origin-left transition-transform duration-500 @max-[1280px]/page:hidden"
                        style={{
                          background: "var(--ink-2)",
                          transform: on ? "scaleX(1)" : "scaleX(0)",
                          transitionTimingFunction: "var(--ease-tween)",
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-col gap-6 pt-4 @max-[810px]/page:gap-4 @max-[810px]/page:pt-0">
              <EText
                path="text"
                as="p"
                multiline
                className="t-lg max-w-[640px] @max-[810px]/page:text-[16px]"
                style={{ color: "var(--muted)" }}
              />
              <div className="flex flex-wrap gap-4 @max-[810px]/page:gap-3">
                <ELink path="primary" variant="dark" className="home-btn" />
                <ELink
                  path="secondary"
                  variant="outline-dark"
                  className="home-btn"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </Block>
  );
}

export const TeamList = defineBlock(TeamListView, {
  label: "Team list",
  fields: [
    kickerField,
    titleField,
    { type: "image", key: "image", label: "Image" },
    {
      type: "list",
      key: "rows",
      label: "Rows",
      title: "name",
      fields: [
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Detail" },
        { type: "link", key: "link", label: "Link" },
      ],
      make: () => ({
        name: "New row",
        text: "A line of detail",
        link: { label: "New row", href: "/features" },
      }),
      max: 10,
    },
    textField(),
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
  ],
});

/* ------------------------------------------------------------------ */

export type CaseCard = {
  tag?: string;
  image?: Image;
  title?: string;
  text?: string;
  link?: Link;
};
export type CaseCardsProps = {
  tone?: Tone;
  kicker?: string;
  title?: string;
  cards?: CaseCard[];
  text?: string;
  primary?: Link;
  secondary?: Link;
};

function CaseCardsView({ tone = "dark", cards = [] }: CaseCardsProps) {
  const t = toneOf(tone);
  const dark = tone === "dark";
  /* A fourth card fills the two-column tablet grid; three columns and the
   * phone stack show the first three, as the reference does. The editor
   * shows all four so each stays selectable. */
  const editing = useEditing();
  const tabletOnly = (i: number) => !editing && cards.length === 4 && i === 3;
  return (
    <Block style={{ background: t.bg, color: t.text }}>
      <div className={`${WRAP} ${PAD_Y} flex flex-col ${SECTION_GAP}`}>
        <SectionTitle tone={tone} />
        <div className="flex flex-col gap-10 @max-[1280px]/page:gap-6 @max-[810px]/page:gap-5">
          <CardFrame tone={tone} className="@max-[810px]/page:pb-2">
            <div className="grid grid-cols-3 gap-[2px] @max-[1280px]/page:grid-cols-2 @max-[810px]/page:grid-cols-1">
              {cards.map((_, i) => (
                <Reveal
                  // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                  key={i}
                  delay={(i % 3) * 0.1}
                  className={`flex flex-col overflow-hidden rounded-[2px] ${tabletOnly(i) ? "hidden @max-[1280px]/page:flex @max-[810px]/page:hidden" : ""}`}
                  style={{ background: t.card }}
                >
                  <div className="relative h-[300px] @max-[1280px]/page:h-[310px] @max-[810px]/page:h-[231px]">
                    <EImage
                      path={`cards.${i}.image`}
                      reveal="zoom"
                      className="size-full"
                    />
                    <EText
                      path={`cards.${i}.tag`}
                      className="t-tag absolute top-2 left-2 rounded-[1px] px-1.5 py-1"
                      style={{
                        background: dark ? "var(--ink-2)" : "#fff",
                        color: dark ? "var(--lime)" : "var(--ink)",
                      }}
                    />
                  </div>
                  <div className="flex flex-1 flex-col gap-5 p-8 @max-[1280px]/page:gap-4 @max-[1280px]/page:p-6">
                    <EText
                      path={`cards.${i}.title`}
                      as="h3"
                      className="t-h4"
                      style={{ color: t.text }}
                    />
                    <div className="flex flex-col gap-5 @max-[1280px]/page:gap-4">
                      <EText
                        path={`cards.${i}.text`}
                        as="p"
                        multiline
                        className="t-body"
                        style={{ color: t.muted }}
                      />
                      <div>
                        <ELink
                          path={`cards.${i}.link`}
                          variant={dark ? "outline-light" : "outline-dark"}
                          className="home-btn home-btn-tablet"
                        />
                      </div>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </CardFrame>
          <div className="mx-auto flex w-full max-w-[680px] flex-col items-center gap-6 text-center @max-[810px]/page:gap-4">
            <EText
              path="text"
              as="p"
              multiline
              className="t-lg max-w-[640px] @max-[810px]/page:text-[16px]"
              style={{ color: t.muted }}
            />
            <div className="flex flex-wrap justify-center gap-4 @max-[810px]/page:flex-col @max-[810px]/page:items-center @max-[810px]/page:gap-3">
              <ELink
                path="primary"
                variant={dark ? "light" : "dark"}
                className="home-btn"
              />
              <ELink
                path="secondary"
                variant={dark ? "outline-light" : "outline-dark"}
                className="home-btn"
              />
            </div>
          </div>
        </div>
      </div>
    </Block>
  );
}

export const CaseCards = defineBlock(CaseCardsView, {
  label: "Case cards",
  fields: [
    toneField,
    kickerField,
    titleField,
    {
      type: "list",
      key: "cards",
      label: "Cards",
      title: "title",
      fields: [
        { type: "text", key: "tag", label: "Tag" },
        { type: "image", key: "image", label: "Image" },
        { type: "text", key: "title", label: "Title" },
        textField(),
        { type: "link", key: "link", label: "Link" },
      ],
      make: () => ({
        tag: "Guide",
        image: { src: "/site/case-a.webp", alt: "" },
        title: "New card",
        text: "What it covers.",
        link: { label: "Read more", href: "/guides" },
      }),
      max: 6,
    },
    textField(),
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
  ],
});
