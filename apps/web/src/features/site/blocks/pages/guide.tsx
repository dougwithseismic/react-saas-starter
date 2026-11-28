/*
 * A guide, measured from the reference's "Single Case Study": a centred tag
 * and heading over a wide image, then the lime call-to-action card (sticky,
 * after the article on phones) beside the article: headed sections of
 * paragraphs, optional numbered steps and a pair of images, and a row of
 * figures in the grey frame at the end.
 */
import { EImage, EText, Reveal } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import {
  Chip,
  CtaCard,
  checksField,
  ctaFields,
  cx,
  Frame,
  imageField,
  paragraphsField,
  Section,
  WRAP,
} from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };
export type CaseStudyProps = {
  tag?: string;
  title?: string;
  image?: Image;
  icons?: { icon?: string }[];
  cta?: { title?: string; text?: string; link?: Link };
  parts?: {
    title?: string;
    paragraphs?: { text?: string }[];
    steps?: { text?: string }[];
    images?: { image?: Image }[];
  }[];
  stats?: { value?: string; text?: string }[];
};

function CaseStudyView({ icons = [], parts = [], stats = [] }: CaseStudyProps) {
  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "flex flex-col items-center pt-24 text-center @max-[1280px]/page:pt-[54px] @max-[810px]/page:pt-12",
        )}
      >
        <Reveal>
          <Chip path="tag" />
        </Reveal>
        <EText
          path="title"
          as="h1"
          multiline
          className="t-h2 mt-5 max-w-[816px] @max-[1280px]/page:mt-4 @max-[1280px]/page:max-w-[749px] @max-[810px]/page:mt-2.5"
          style={{ color: "var(--deep)" }}
        />
        <EImage
          path="image"
          reveal="zoom"
          eager
          className="mt-12 h-[725px] w-full rounded-[2px] @max-[1280px]/page:mt-10 @max-[1280px]/page:h-[630px] @max-[810px]/page:mt-8 @max-[810px]/page:h-[350px]"
        />
      </div>
      <div
        className={cx(
          WRAP,
          "grid grid-cols-[352px_minmax(0,1fr)] items-start gap-x-[109px] pt-[120px] pb-[120px] @max-[1280px]/page:grid-cols-[304px_minmax(0,1fr)] @max-[1280px]/page:gap-x-14 @max-[1280px]/page:pt-20 @max-[1280px]/page:pb-20 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-y-12 @max-[810px]/page:pt-14 @max-[810px]/page:pb-14",
        )}
      >
        <aside className="pages-sticky @max-[810px]/page:order-2">
          <CtaCard icons={icons} />
        </aside>
        <article className="pages-prose min-w-0">
          {parts.map((part, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: sections have no ids
              key={i}
              className={cx(
                i > 0 &&
                  "mt-16 @max-[1280px]/page:mt-12 @max-[810px]/page:mt-10",
              )}
            >
              <EText path={`parts.${i}.title`} as="h2" className="t-h4" />
              <div
                className="t-lg mt-4 flex flex-col gap-5 @max-[1280px]/page:mt-3 @max-[810px]/page:mt-2 @max-[810px]/page:text-[16px]"
                style={{ color: "var(--muted)" }}
              >
                {(part.paragraphs ?? []).map((_, j) => (
                  <EText
                    // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids
                    key={j}
                    path={`parts.${i}.paragraphs.${j}.text`}
                    as="p"
                    multiline
                  />
                ))}
                {(part.steps ?? []).length > 0 && (
                  <ol className="flex flex-col gap-2">
                    {(part.steps ?? []).map((_, j) => (
                      <EText
                        // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                        key={j}
                        path={`parts.${i}.steps.${j}.text`}
                        as="li"
                        multiline
                      />
                    ))}
                  </ol>
                )}
              </div>
              {(part.images ?? []).length > 0 && (
                <div className="mt-[35px] grid grid-cols-2 gap-[19px] @max-[1280px]/page:mt-9 @max-[1280px]/page:grid-cols-1 @max-[1280px]/page:gap-5 @max-[810px]/page:mt-6">
                  {(part.images ?? []).map((_, j) => (
                    <EImage
                      // biome-ignore lint/suspicious/noArrayIndexKey: images have no ids
                      key={j}
                      path={`parts.${i}.images.${j}.image`}
                      reveal="zoom"
                      className="aspect-[3/2] w-full rounded-[2px]"
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
          {stats.length > 0 && (
            <Reveal className="mt-9 @max-[810px]/page:mt-6">
              <Frame>
                <div className="grid grid-cols-3 gap-[2px] @max-[1280px]/page:grid-cols-1">
                  {stats.map((_, i) => (
                    <div
                      // biome-ignore lint/suspicious/noArrayIndexKey: figures have no ids
                      key={i}
                      className="flex h-[218px] flex-col justify-between rounded-[2px] bg-white p-6 text-left @max-[1280px]/page:h-[197px] @max-[810px]/page:h-[218px]"
                    >
                      <EText
                        path={`stats.${i}.value`}
                        as="p"
                        effect="count"
                        className="t-stat-lg @max-[1280px]/page:text-[72px]"
                      />
                      <EText
                        path={`stats.${i}.text`}
                        as="p"
                        multiline
                        className="t-body"
                        style={{ color: "var(--muted)" }}
                      />
                    </div>
                  ))}
                </div>
              </Frame>
            </Reveal>
          )}
        </article>
      </div>
    </Section>
  );
}

export const CaseStudy = defineBlock(CaseStudyView, {
  label: "Guide",
  fields: [
    { type: "text", key: "tag", label: "Tag" },
    { type: "text", key: "title", label: "Title", multiline: true },
    imageField("image", "Image"),
    ...ctaFields,
    {
      type: "list",
      key: "parts",
      label: "Sections",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Heading" },
        paragraphsField(),
        checksField("steps", "Numbered steps"),
        {
          type: "list",
          key: "images",
          label: "Images",
          title: "image.alt",
          fields: [imageField()],
          make: () => ({ image: { src: "/site/case-a.webp", alt: "" } }),
          max: 2,
        },
      ],
      make: () => ({
        title: "New section",
        paragraphs: [{ text: "A paragraph." }],
        steps: [],
        images: [],
      }),
      max: 10,
    },
    {
      type: "list",
      key: "stats",
      label: "Figures",
      title: "value",
      fields: [
        { type: "text", key: "value", label: "Figure" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ value: "1", text: "What the figure counts." }),
      max: 3,
    },
  ],
});
