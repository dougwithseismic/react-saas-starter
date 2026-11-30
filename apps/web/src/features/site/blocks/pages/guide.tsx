/*
 * A guide, in the reference's blog-detail language: the inner pages' dark
 * band ("Guides" and the guide's tag as the breadcrumb, then the title with
 * the project's mark), then a 1060px column on white: the image on 8px
 * corners, settling from 1.3 as it comes into view, and the sections, each
 * a Tanker heading over grey paragraphs, an optional button, an optional
 * numbered list in Tanker and an optional pair of images, then the figures
 * as pastel cards three to a row (one below 768).
 *
 * The earlier design's call-to-action card (cta, icons) is no longer drawn;
 * the props stay so saved pages still open.
 */
import type { Tone } from "../../kit/brand";
import { EImage, ELink, EText, Reveal, useEditing } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import {
  checksField,
  HeroBand,
  imageField,
  PAD_Y,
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
    link?: Link;
    images?: { image?: Image }[];
  }[];
  stats?: { value?: string; text?: string }[];
};

const figureTones: Tone[] = ["sky", "mint", "rose"];

function CaseStudyView({ tag, parts = [], stats = [] }: CaseStudyProps) {
  const enabled = useEditing();
  const crumbs = [
    { label: "Guides", href: "/guides" },
    ...(enabled || tag ? [{ label: <EText path="tag" /> }] : []),
  ];
  return (
    <Section>
      <HeroBand crumbs={crumbs} />
      <div className={`${WRAP} ${PAD_Y} bg-white`}>
        <article
          className="pages-article mx-auto w-full max-w-[1060px]"
          style={{ color: "var(--dark-text)" }}
        >
          <EImage
            path="image"
            reveal="zoom"
            eager
            className="pages-article-img pages-shrink"
          />
          {parts.map((part, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: sections have no ids
              key={i}
            >
              <EText
                path={`parts.${i}.title`}
                as="h2"
                className="t-h4 mt-10 mb-4"
                style={{ color: "var(--neutral)" }}
              />
              <div className="flex flex-col gap-4">
                {(part.paragraphs ?? []).map((_, j) => (
                  <EText
                    // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids
                    key={j}
                    path={`parts.${i}.paragraphs.${j}.text`}
                    as="p"
                    multiline
                    className="t-body"
                  />
                ))}
              </div>
              {(part.link?.label || part.link?.href) && (
                <ELink
                  path={`parts.${i}.link`}
                  variant="accent"
                  className="pages-hero-btn mt-6"
                />
              )}
              {(part.steps ?? []).length > 0 && (
                <ol>
                  {(part.steps ?? []).map((_, j) => (
                    <EText
                      // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                      key={j}
                      path={`parts.${i}.steps.${j}.text`}
                      as="li"
                    />
                  ))}
                </ol>
              )}
              {(part.images ?? []).length > 0 && (
                <div className="pages-article-pair">
                  {(part.images ?? []).map((_, j) => (
                    <EImage
                      // biome-ignore lint/suspicious/noArrayIndexKey: images have no ids
                      key={j}
                      path={`parts.${i}.images.${j}.image`}
                      reveal="zoom"
                      className="aspect-[3/2] w-full rounded-[8px]"
                    />
                  ))}
                </div>
              )}
            </Reveal>
          ))}
          {stats.length > 0 && (
            <div className="pages-article-figures">
              {stats.map((_, i) => (
                <Reveal
                  // biome-ignore lint/suspicious/noArrayIndexKey: figures have no ids
                  key={i}
                  delay={(i % 3) * 0.2}
                  className="flex"
                >
                  <div
                    data-tone={figureTones[i % figureTones.length]}
                    className="pages-article-figure w-full"
                  >
                    <EText
                      path={`stats.${i}.value`}
                      as="p"
                      effect="count"
                      className="t-h2"
                      style={{ color: "var(--neutral)" }}
                    />
                    <EText
                      path={`stats.${i}.text`}
                      as="p"
                      multiline
                      className="t-body"
                      style={{ color: "var(--dark-text)" }}
                    />
                  </div>
                </Reveal>
              ))}
            </div>
          )}
        </article>
      </div>
    </Section>
  );
}

export const CaseStudy = defineBlock(CaseStudyView, {
  label: "Guide",
  fields: [
    { type: "text", key: "tag", label: "Tag (in the breadcrumb)" },
    { type: "text", key: "title", label: "Title", multiline: true },
    imageField("image", "Image"),
    {
      type: "list",
      key: "parts",
      label: "Sections",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Heading" },
        paragraphsField(),
        checksField("steps", "Numbered steps"),
        { type: "link", key: "link", label: "Button" },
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
