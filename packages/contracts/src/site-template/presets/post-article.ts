// PostArticle (blocks/pages/post.tsx) as primitives: a wide image with the
// heading card (date, tags and title in a deep teal frame) centred on it,
// then a narrow column with a lead paragraph and the body.
import type { Preset } from "../build.js";
import {
  appear,
  image,
  reveal,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";
import { chip, frame } from "./pages-kit.js";

type Props = {
  image?: { src?: string; alt?: string };
  date?: string;
  tags?: string;
  title?: string;
  lead?: string;
  paragraphs?: { text?: string }[];
};

export const postArticle: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Post",
      style: sx({ display: "block", background: "#ffffff" }),
    },
    [
      stack(
        {
          name: "Cover",
          style: sx(
            {
              ...wrap,
              position: "relative",
              flexDirection: "row",
              marginTop: 40,
              alignItems: "center",
              justifyContent: "center",
            },
            { marginTop: 14 },
            { marginTop: 20 },
          ),
        },
        [
          image(props.image, {
            name: "Image",
            eager: true,
            motion: { type: "zoom" },
            style: sx(
              { width: "100%", height: 810, borderRadius: 2 },
              { height: 720 },
              { height: 630 },
            ),
          }),
          frame(
            "deep",
            [
              stack(
                {
                  name: "Card",
                  style: sx(
                    {
                      alignItems: "center",
                      borderRadius: 2,
                      background: "#ffffff",
                      padding: 40,
                      textAlign: "center",
                    },
                    { padding: 32 },
                    { padding: 24 },
                  ),
                },
                [
                  stack(
                    {
                      name: "Chips",
                      style: sx({
                        flexDirection: "row",
                        flexWrap: "wrap",
                        justifyContent: "center",
                        gap: 6,
                      }),
                    },
                    [
                      chip(props.date, "lime", "Date"),
                      chip(props.tags, "tag", "Tags"),
                    ],
                  ),
                  text(props.title, {
                    name: "Title",
                    tag: "h1",
                    preset: "h2",
                    style: sx(
                      { marginTop: 20, color: "var(--deep)" },
                      { marginTop: 16 },
                      { marginTop: 12 },
                    ),
                  }),
                ],
              ),
            ],
            {
              name: "Heading card",
              motion: appear(0.2, 24),
              style: sx(
                { position: "absolute", width: 680 },
                { width: 749 },
                { width: 315 },
              ),
            },
          ),
        ],
      ),
      stack(
        {
          name: "Article",
          style: sx(
            { ...wrap, display: "block", paddingTop: 96, paddingBottom: 96 },
            { paddingTop: 56, paddingBottom: 56 },
            { paddingTop: 40, paddingBottom: 40 },
          ),
        },
        [
          stack(
            {
              name: "Text",
              motion: reveal(),
              style: sx(
                { display: "block", marginInline: "auto", maxWidth: 680 },
                { maxWidth: 655 },
              ),
            },
            [
              text(props.lead, {
                name: "Lead",
                tag: "p",
                preset: "h4",
                style: sx({ color: "var(--deep)" }),
              }),
              stack(
                {
                  name: "Body",
                  style: sx({ marginTop: 20, gap: 20, color: "var(--muted)" }),
                },
                (props.paragraphs ?? []).map((item) =>
                  text(item.text, {
                    name: "Paragraph",
                    tag: "p",
                    preset: "lg",
                  }),
                ),
              ),
            ],
          ),
        ],
      ),
    ],
  );
};
