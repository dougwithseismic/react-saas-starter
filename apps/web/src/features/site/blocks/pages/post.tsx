/*
 * A blog post, measured from the reference's "Single Post": a wide image with
 * the heading card (date, tags and title in white, in a deep teal frame)
 * centred on it, then a narrow column of text: a lead paragraph and the body.
 */
import { EImage, EText, Reveal } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import {
  appear,
  Chip,
  cx,
  Frame,
  imageField,
  paragraphsField,
  Section,
  WRAP,
} from "./shared";

type Image = { src?: string; alt?: string };
export type PostArticleProps = {
  image?: Image;
  date?: string;
  tags?: string;
  title?: string;
  lead?: string;
  paragraphs?: { text?: string }[];
};

function PostArticleView({ paragraphs = [] }: PostArticleProps) {
  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "relative mt-10 flex items-center justify-center @max-[1280px]/page:mt-[14px] @max-[810px]/page:mt-5",
        )}
      >
        <EImage
          path="image"
          reveal="zoom"
          eager
          className="h-[810px] w-full rounded-[2px] @max-[1280px]/page:h-[720px] @max-[810px]/page:h-[630px]"
        />
        <Frame
          deep
          className="site-appear absolute w-[680px] @max-[1280px]/page:w-[749px] @max-[810px]/page:w-[315px]"
          style={appear(0.2, 24)}
        >
          <div className="flex flex-col items-center rounded-[2px] bg-white p-10 text-center @max-[1280px]/page:p-8 @max-[810px]/page:p-6">
            <div className="flex flex-wrap justify-center gap-1.5">
              <Chip path="date" tone="lime" />
              <Chip path="tags" />
            </div>
            <EText
              path="title"
              as="h1"
              multiline
              className="t-h2 mt-5 @max-[1280px]/page:mt-4 @max-[810px]/page:mt-3"
              style={{ color: "var(--deep)" }}
            />
          </div>
        </Frame>
      </div>
      <div
        className={cx(
          WRAP,
          "pt-24 pb-24 @max-[1280px]/page:pt-14 @max-[1280px]/page:pb-14 @max-[810px]/page:pt-10 @max-[810px]/page:pb-10",
        )}
      >
        <Reveal className="mx-auto max-w-[680px] @max-[1280px]/page:max-w-[655px]">
          <EText
            path="lead"
            as="p"
            multiline
            className="t-h4"
            style={{ color: "var(--deep)" }}
          />
          <div
            className="t-lg mt-5 flex flex-col gap-5 @max-[810px]/page:text-[16px]"
            style={{ color: "var(--muted)" }}
          >
            {paragraphs.map((_, i) => (
              <EText
                // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids
                key={i}
                path={`paragraphs.${i}.text`}
                as="p"
                multiline
              />
            ))}
          </div>
        </Reveal>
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
    paragraphsField(),
  ],
});
