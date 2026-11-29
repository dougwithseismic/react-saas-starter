// PostArticle (blocks/pages/post.tsx) as primitives, measured from the
// reference's blog detail: the inner pages' dark band (presets/page-hero.ts:
// "Blog", the date and the tags as the breadcrumb, then the title with the
// project's mark), then a 1060px column on white: the image on 8px corners
// (1060 x 640, settling into its frame as it comes into view), the lead,
// and the body as Tanker headings 32px with 40 above and 16 below over grey
// paragraphs, sliding in as one.
import type { Preset } from "../build.js";
import {
  image,
  merge,
  padY,
  reveal,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";
import { pageHero } from "./page-hero.js";

type Props = {
  image?: { src?: string; alt?: string };
  date?: string;
  tags?: string;
  title?: string;
  lead?: string;
  /** A heading (optional) over each paragraph. */
  paragraphs?: { title?: string; text?: string }[];
};

export const postArticle: Preset = (raw) => {
  const props = raw as Props;
  return section(
    { name: "Post", tag: "div", style: sx({ display: "block" }) },
    [
      pageHero({
        crumbs: [
          { label: "Blog", href: "/blog" },
          { label: props.date },
          { label: props.tags },
        ],
        title: props.title,
      }),
      section(
        {
          name: "Article",
          style: merge(
            sx({ ...wrap, display: "block", background: "#ffffff" }),
            padY,
          ),
        },
        [
          stack(
            {
              name: "Column",
              tag: "article",
              style: sx({
                display: "block",
                width: "100%",
                maxWidth: 1060,
                marginInline: "auto",
                color: "var(--dark-text)",
              }),
            },
            [
              image(props.image, {
                name: "Image",
                eager: true,
                motion: { type: "zoom" },
                style: sx({
                  width: "100%",
                  aspectRatio: "1060 / 640",
                  borderRadius: 8,
                  overflow: "hidden",
                }),
              }),
              stack(
                {
                  name: "Text",
                  motion: reveal(),
                  style: sx({ display: "block" }),
                },
                [
                  text(props.lead, {
                    name: "Lead",
                    tag: "p",
                    preset: "lg",
                    style: sx({ marginTop: 40, color: "var(--neutral)" }),
                  }),
                  ...(props.paragraphs ?? []).map((item) =>
                    stack({ name: "Part", style: sx({ display: "block" }) }, [
                      text(item.title, {
                        name: "Heading",
                        tag: "h2",
                        preset: "h4",
                        style: sx({
                          marginTop: 40,
                          marginBottom: 16,
                          color: "var(--neutral)",
                        }),
                      }),
                      text(item.text, {
                        name: "Paragraph",
                        tag: "p",
                        preset: "body",
                        style: item.title ? undefined : sx({ marginTop: 16 }),
                      }),
                    ]),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    ],
  );
};
