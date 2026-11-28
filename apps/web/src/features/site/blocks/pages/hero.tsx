/*
 * The inner pages' hero, measured from the reference's "Hero Header": an
 * image that settles from 1.2x under a 25% teal overlay, a 104px title and,
 * under a faint full-width rule, a row of label, intro and note or button.
 * "Centred" is the detail pages' short image hero with the title in the
 * middle; "Plain" is the white title band of the blog and contact pages.
 */
import { EImage, ELink, EText, Line } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { appear, cx, FAINT, imageField, Section, WRAP } from "./shared";

type Variant = "story" | "split" | "kicker" | "center" | "plain";
export type PageHeroProps = {
  variant?: Variant;
  /** for the centred hero: 540px instead of 576px */
  compact?: boolean;
  image?: { src?: string; alt?: string };
  kicker?: string;
  title?: string;
  label?: string;
  text?: string;
  note?: string;
  cta?: { label?: string; href?: string };
};

/**
 * The image under the reference's 25% teal overlay. The template's art is
 * paler than the reference's photos, so a shade behind the text keeps it
 * readable: from the bottom under the intro row, or even for a centred title.
 */
function Backdrop({ centred = false }: { centred?: boolean }) {
  return (
    <>
      <div className="site-appear site-appear-zoom absolute inset-0">
        <EImage path="image" eager className="size-full" />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{ background: "#001c21" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: centred
            ? "rgba(0, 28, 33, 0.25)"
            : "linear-gradient(0deg, rgba(0, 28, 33, 0.7) 0%, rgba(0, 28, 33, 0.35) 45%, rgba(0, 28, 33, 0) 75%)",
        }}
      />
    </>
  );
}

function Divider() {
  return (
    <div
      aria-hidden="true"
      className="mt-[2px] w-px flex-none self-stretch @max-[1280px]/page:hidden"
      style={{ background: FAINT }}
    />
  );
}

function PageHeroView({ variant = "story", compact = false }: PageHeroProps) {
  if (variant === "plain")
    return (
      <Section className="bg-white" style={{ color: "var(--ink)" }}>
        <div
          className={`${WRAP} pt-24 pb-24 @max-[1280px]/page:pt-[54px] @max-[1280px]/page:pb-[72px] @max-[810px]/page:pt-12 @max-[810px]/page:pb-12`}
        >
          <EText
            path="title"
            as="h1"
            multiline
            className="t-hero site-appear"
            style={appear(0.2)}
          />
        </div>
      </Section>
    );

  if (variant === "center")
    return (
      <Section
        className="relative overflow-hidden text-white"
        style={{ background: "var(--deep)" }}
      >
        <Backdrop centred />
        <div
          className={cx(
            WRAP,
            "relative flex items-center justify-center pt-[98px] @max-[810px]/page:pt-20",
            compact ? "h-[540px]" : "h-[576px]",
          )}
        >
          <EText
            path="title"
            as="h1"
            multiline
            className="t-hero site-appear max-w-[760px] text-center @max-[1280px]/page:max-w-[560px]"
            style={appear(0.4)}
          />
        </div>
      </Section>
    );

  const tall = variant === "kicker";
  return (
    <Section
      className="relative overflow-hidden text-white"
      style={{ background: "var(--deep)" }}
    >
      <Backdrop />
      <div
        className={cx(
          "relative flex flex-col justify-end pt-[120px]",
          tall
            ? "h-[900px]"
            : "h-[720px] @max-[1280px]/page:h-[540px] @max-[810px]/page:h-[630px]",
        )}
      >
        <div className={WRAP}>
          {tall && (
            <EText
              path="kicker"
              as="p"
              placeholder="Label"
              className="site-kicker t-body site-appear mb-3"
              style={{ color: "var(--lime)", ...appear(0.2, 20) }}
            />
          )}
          <EText
            path="title"
            as="h1"
            multiline
            className="t-hero site-appear max-w-[724px] @max-[1280px]/page:max-w-[592px]"
            style={appear(0.2)}
          />
        </div>
        <div
          className="site-appear mt-24 @max-[1280px]/page:mt-[57px] @max-[810px]/page:mt-[41px]"
          style={appear(0.3, 0)}
        >
          <Line color={FAINT} />
        </div>
        <div
          className={`${WRAP} flex items-stretch pb-10 @max-[1280px]/page:pb-8 @max-[810px]/page:pb-5`}
        >
          {variant === "story" && (
            <>
              <EText
                path="label"
                as="p"
                className="t-sm site-appear w-[105px] flex-none pt-[33px] uppercase @max-[1280px]/page:hidden"
                style={{ letterSpacing: "-0.01em", ...appear(0.4, 20) }}
              />
              <Divider />
              <EText
                path="text"
                as="p"
                multiline
                className="t-lg site-appear w-[580px] max-w-full pt-[33px] pl-8 @max-[1280px]/page:w-full @max-[1280px]/page:pt-6 @max-[1280px]/page:pl-0 @max-[810px]/page:pt-5 @max-[810px]/page:text-[16px]"
                style={{ color: "var(--fog)", ...appear(0.4, 20) }}
              />
            </>
          )}
          {variant !== "story" && (
            <div
              className={cx(
                "flex w-full items-stretch",
                tall && "@max-[810px]/page:flex-col",
              )}
            >
              <div className="w-[580px] flex-none pt-[33px] pr-8 @max-[1280px]/page:w-auto @max-[1280px]/page:flex-1 @max-[1280px]/page:pt-6 @max-[1280px]/page:pr-0 @max-[810px]/page:pt-5">
                <EText
                  path="text"
                  as="p"
                  multiline
                  className={cx(
                    "t-lg site-appear max-w-[548px] @max-[810px]/page:max-w-none @max-[810px]/page:text-[16px]",
                    variant === "split" && "@max-[1280px]/page:max-w-none",
                    tall && "@max-[1280px]/page:max-w-[452px]",
                  )}
                  style={{ color: "var(--fog)", ...appear(0.4, 20) }}
                />
              </div>
              <Divider />
              {variant === "split" ? (
                <EText
                  path="note"
                  as="p"
                  className="t-sm site-appear flex-1 pt-[33px] pl-8 text-right @max-[1280px]/page:hidden"
                  style={{ letterSpacing: "-0.01em", ...appear(0.4, 20) }}
                />
              ) : (
                <div
                  className="site-appear flex flex-1 items-end justify-end pl-8 @max-[1280px]/page:pl-6 @max-[810px]/page:justify-start @max-[810px]/page:pt-8 @max-[810px]/page:pl-0"
                  style={appear(0.4, 20)}
                >
                  <ELink
                    path="cta"
                    variant="light"
                    className="pages-btn-phone"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

const fields: Field[] = [
  {
    type: "choice",
    key: "variant",
    label: "Layout",
    options: [
      ["story", "Image, label and intro"],
      ["split", "Image, intro and note"],
      ["kicker", "Tall image with label and button"],
      ["center", "Image, centred title"],
      ["plain", "White, title only"],
    ],
  },
  { type: "toggle", key: "compact", label: "Shorter (centred layout)" },
  imageField("image", "Background"),
  { type: "text", key: "kicker", label: "Label above title" },
  { type: "text", key: "title", label: "Title", multiline: true },
  { type: "text", key: "label", label: "Label beside intro" },
  { type: "text", key: "text", label: "Intro", multiline: true },
  { type: "text", key: "note", label: "Note on the right" },
  { type: "link", key: "cta", label: "Button" },
];

export const PageHero = defineBlock(PageHeroView, {
  label: "Page hero",
  fields,
});
