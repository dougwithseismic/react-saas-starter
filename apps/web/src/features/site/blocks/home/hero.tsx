/*
 * The home hero, measured from the reference's "Hero Header": a full-viewport image
 * that settles from 1.2x, a 104px headline, then under a faint rule the
 * "scroll down" cue, the intro and its buttons, and a white card that cycles
 * through three highlights with a progress bar for each.
 */
import type { CSSProperties } from "react";
import { EImage, ELink, EText, Line } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { Glyph } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { textField, titleField, useRotation, WRAP } from "./shared";

export type HomeHeroCard = {
  title?: string;
  text?: string;
  image?: { src?: string; alt?: string };
};
export type HomeHeroProps = {
  title?: string;
  scrollLabel?: string;
  text?: string;
  primary?: { label?: string; href?: string };
  secondary?: { label?: string; href?: string };
  image?: { src?: string; alt?: string };
  cards?: HomeHeroCard[];
};

const FAINT = "rgba(219, 223, 223, 0.25)";
const CARD_MS = 5000;
const appear = (delay: number) =>
  ({ "--appear-delay": `${delay}s` }) as CSSProperties;

function HomeHeroView({ cards = [] }: HomeHeroProps) {
  const { index, run, auto, select } = useRotation(cards.length, CARD_MS);
  return (
    <Block
      className="relative overflow-hidden text-white"
      style={{ background: "var(--deep)" }}
    >
      <div className="site-appear site-appear-zoom absolute inset-0">
        <EImage path="image" eager className="size-full" />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-15"
        style={{ background: "var(--deep)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-75"
        style={{
          background:
            "linear-gradient(90deg, #001c21 0%, rgba(18, 18, 18, 0) 66.0174%)",
        }}
      />
      <div
        className={`${WRAP} relative flex min-h-svh flex-col justify-between pt-[178px] pb-10 @max-[1280px]/page:pt-[152px] @max-[1280px]/page:pb-8 @max-[810px]/page:pt-[120px] @max-[810px]/page:pb-5`}
      >
        <EText
          path="title"
          as="h1"
          multiline
          className="t-hero site-appear max-w-[724px] @max-[1280px]/page:max-w-[592px]"
          style={appear(0.1)}
        />
        <div>
          <div className="site-appear" style={appear(0.3)}>
            <Line color={FAINT} />
          </div>
          <div className="flex items-end gap-6 @max-[1280px]/page:flex-col @max-[1280px]/page:items-stretch @max-[810px]/page:gap-8">
            <div className="flex min-w-0 flex-1 gap-8 @max-[1280px]/page:flex-col">
              <p
                className="site-appear flex w-[122px] flex-none items-center gap-1 self-start pt-8 font-normal text-[14px] leading-[1.3] @max-[1280px]/page:hidden"
                style={{ ...appear(0.4), color: "#fff" }}
              >
                <EText path="scrollLabel" placeholder="Scroll down" />
                <span className="home-bob inline-flex">
                  <Glyph name="chevronDown" size={14} />
                </span>
              </p>
              <div
                aria-hidden="true"
                className="h-[224px] w-px flex-none @max-[1280px]/page:hidden"
                style={{ background: FAINT }}
              />
              <div
                className="site-appear flex h-[224px] w-[548px] max-w-full flex-col justify-between pt-8 @max-[1280px]/page:h-auto @max-[1280px]/page:w-full @max-[1280px]/page:justify-start @max-[1280px]/page:gap-6 @max-[1280px]/page:pt-6 @max-[810px]/page:gap-4 @max-[810px]/page:pt-5"
                style={appear(0.5)}
              >
                <EText
                  path="text"
                  as="p"
                  multiline
                  className="t-lg max-w-[548px] @max-[810px]/page:text-[16px]"
                  style={{ color: "var(--fog)" }}
                />
                <div className="flex flex-wrap gap-4 @max-[810px]/page:gap-3">
                  <ELink path="primary" variant="light" className="home-btn" />
                  <ELink
                    path="secondary"
                    variant="outline-light"
                    className="home-btn"
                  />
                </div>
              </div>
            </div>
            {cards.length > 0 && (
              <div
                className="site-appear w-[544px] flex-none @max-[1280px]/page:w-full"
                style={appear(0.7)}
              >
                <div
                  className="flex gap-6 rounded-[2px] bg-white p-3 @max-[810px]/page:gap-3"
                  style={{ color: "var(--ink)" }}
                >
                  <div className="grid min-w-0 flex-1">
                    {cards.map((_, i) => (
                      <div
                        // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                        key={i}
                        aria-hidden={i !== index}
                        className="home-fade flex flex-col gap-2 py-3 pl-3 [grid-area:1/1] @max-[810px]/page:py-0 @max-[810px]/page:pl-0"
                        style={{
                          opacity: i === index ? 1 : 0,
                          pointerEvents: i === index ? undefined : "none",
                        }}
                      >
                        <EText path={`cards.${i}.title`} className="t-h5" />
                        <EText
                          path={`cards.${i}.text`}
                          as="p"
                          multiline
                          className="t-body"
                          style={{ color: "var(--muted)" }}
                        />
                      </div>
                    ))}
                    <div className="flex items-end gap-2 self-end pb-3 pl-3 [grid-area:1/1] @max-[810px]/page:hidden">
                      {cards.map((_, i) => (
                        <button
                          // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                          key={i}
                          type="button"
                          aria-label={`Show highlight ${i + 1}`}
                          aria-current={i === index}
                          onClick={() => select(i)}
                          className="relative h-1.5 w-9 cursor-pointer overflow-hidden"
                          style={{ background: "rgba(13, 39, 44, 0.4)" }}
                        >
                          {i === index && (
                            <span
                              key={run}
                              data-run={auto || undefined}
                              className="home-progress absolute inset-0"
                              style={
                                {
                                  background: "var(--ink-2)",
                                  "--progress-duration": `${CARD_MS}ms`,
                                } as CSSProperties
                              }
                            />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid h-[168px] w-[236px] flex-none @max-[810px]/page:h-[132px] @max-[810px]/page:w-[144px]">
                    {cards.map((_, i) => (
                      <EImage
                        // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                        key={i}
                        path={`cards.${i}.image`}
                        eager={i === 0}
                        className="home-fade rounded-[2px] [grid-area:1/1]"
                        style={{ opacity: i === index ? 1 : 0 }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Block>
  );
}

const fields: Field[] = [
  titleField,
  { type: "text", key: "scrollLabel", label: "Scroll cue" },
  textField(),
  { type: "link", key: "primary", label: "Main button" },
  { type: "link", key: "secondary", label: "Second button" },
  { type: "image", key: "image", label: "Background" },
  {
    type: "list",
    key: "cards",
    label: "Highlights",
    title: "title",
    fields: [
      { type: "text", key: "title", label: "Title" },
      textField(),
      { type: "image", key: "image", label: "Image" },
    ],
    make: () => ({
      title: "New highlight",
      text: "A sentence about it.",
      image: { src: "/site/tabs.webp", alt: "" },
    }),
    max: 5,
  },
];

export const HomeHero = defineBlock(HomeHeroView, {
  label: "Home hero",
  fields,
});
