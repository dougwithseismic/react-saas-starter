/*
 * A blog post, measured from the reference's blog detail: the inner pages'
 * dark band ("Blog", the date and the tags as the breadcrumb, then the title
 * with the project's mark), then a 1060px column on white: the image on 8px
 * corners (1060 x 640), which settles from 1.3 and fades in over 1s as it
 * comes into view, the lead, and the body (Tanker headings 32px, 40 above
 * and 16 below, over grey paragraphs), sliding in as one. The section
 * preset (presets/post-article.ts) builds the same from primitives.
 */
import { EImage, EText, Reveal, useEditing } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import { HeroBand, imageField, PAD_Y, Section, WRAP } from "./shared";

type Image = { src?: string; alt?: string };
export type PostArticleProps = {
  image?: Image;
  date?: string;
  tags?: string;
  title?: string;
  lead?: string;
  /** A heading (optional) over each paragraph. */
  paragraphs?: { title?: string; text?: string }[];
};

function PostArticleView({ date, tags, paragraphs = [] }: PostArticleProps) {
  const enabled = useEditing();
  const crumbs = [
    { label: "Blog", href: "/blog" },
    ...(enabled || date ? [{ label: <EText path="date" /> }] : []),
    ...(enabled || tags ? [{ label: <EText path="tags" /> }] : []),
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
          <Reveal>
            <EText
              path="lead"
              as="p"
              multiline
              className="t-lg mt-10"
              style={{ color: "var(--neutral)" }}
            />
            {paragraphs.map((item, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids
              <div key={i}>
                {(enabled || item.title) && (
                  <EText
                    path={`paragraphs.${i}.title`}
                    as="h2"
                    className="t-h4 mt-10 mb-4"
                    style={{ color: "var(--neutral)" }}
                  />
                )}
                <EText
                  path={`paragraphs.${i}.text`}
                  as="p"
                  multiline
                  className={item.title ? "t-body" : "t-body mt-4"}
                />
              </div>
            ))}
          </Reveal>
        </article>
      </div>
    </Section>
  );
}

export const PostArticle = defineBlock(PostArticleView, {
  label: "Post",
  fields: [
    imageField("image", "Image"),
    { type: "text", key: "date", label: "Date" },
    { type: "text", key: "tags", label: "Tags" },
    { type: "text", key: "title", label: "Title", multiline: true },
    { type: "text", key: "lead", label: "Lead", multiline: true },
    {
      type: "list",
      key: "paragraphs",
      label: "Paragraphs",
      title: "text",
      fields: [
        { type: "text", key: "title", label: "Heading (optional)" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ title: "", text: "A paragraph." }),
      max: 20,
    },
  ],
});
