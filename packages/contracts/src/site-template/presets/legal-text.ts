// LegalText (blocks/pages/legal.tsx) as primitives: a centred title and date,
// then a narrow column with a lime notice and headed sections of paragraphs
// and bullet points.
import type { BlockSpec, Preset } from "../build.js";
import {
  appear,
  merge,
  padB,
  reveal,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";

type Texts = { text?: string }[];
type Props = {
  title?: string;
  updated?: string;
  notice?: string;
  intro?: Texts;
  sections?: {
    title?: string;
    paragraphs?: Texts;
    bullets?: Texts;
    after?: Texts;
  }[];
};

const paragraphs = (items: Texts | undefined) =>
  (items ?? []).map((item) => text(item.text, { name: "Paragraph", tag: "p" }));

const column = (name: string, children: BlockSpec[]) =>
  stack({ name, style: sx({ gap: 20 }) }, children);

export const legalText: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Legal text",
      style: sx({ display: "block", background: "#ffffff" }),
    },
    [
      stack(
        {
          name: "Header",
          style: sx(
            {
              ...wrap,
              alignItems: "center",
              paddingTop: 72,
              paddingBottom: 72,
              textAlign: "center",
            },
            { paddingTop: 34, paddingBottom: 76 },
            { paddingTop: 36, paddingBottom: 40 },
          ),
        },
        [
          text(props.title, {
            name: "Title",
            tag: "h1",
            preset: "hero",
            motion: appear(0.1, 24),
            style: sx({ color: "var(--deep)" }),
          }),
          text(props.updated, {
            name: "Updated",
            tag: "p",
            preset: "body",
            motion: appear(0.2, 16),
            style: sx({ marginTop: 12, color: "var(--muted)" }),
          }),
        ],
      ),
      stack(
        {
          name: "Content",
          style: merge(sx({ ...wrap, display: "block" }), padB),
        },
        [
          stack(
            {
              name: "Text",
              motion: reveal(),
              style: sx(
                {
                  marginInline: "auto",
                  maxWidth: 680,
                  fontSize: 18,
                  lineHeight: 1.3,
                  letterSpacing: "-0.02em",
                  color: "var(--muted)",
                },
                { maxWidth: 749 },
                { fontSize: 16 },
              ),
            },
            [
              text(props.notice, {
                name: "Notice",
                tag: "p",
                preset: "body",
                style: sx({
                  marginBottom: 40,
                  borderRadius: 2,
                  paddingInline: 20,
                  paddingBlock: 16,
                  background: "var(--lime)",
                  color: "var(--ink)",
                }),
              }),
              column("Introduction", paragraphs(props.intro)),
              ...(props.sections ?? []).map((part) => {
                const bullets = part.bullets ?? [];
                const lead = part.paragraphs ?? [];
                return stack(
                  {
                    name: "Section",
                    style: sx({ display: "block", marginTop: 40 }),
                  },
                  [
                    text(part.title, {
                      name: "Heading",
                      tag: "h2",
                      preset: "h4",
                      style: sx({ color: "var(--deep)" }),
                    }),
                    stack(
                      { name: "Body", style: sx({ marginTop: 20, gap: 20 }) },
                      [
                        (lead.length > 0 || bullets.length > 0) &&
                          stack(
                            { name: "Lead", style: sx({ display: "block" }) },
                            [
                              column("Paragraphs", paragraphs(lead)),
                              bullets.length > 0 &&
                                stack(
                                  {
                                    name: "Bullets",
                                    tag: "ul",
                                    style: sx(
                                      {
                                        display: "block",
                                        listStyle: "disc",
                                        paddingLeft: 25,
                                      },
                                      {},
                                      { paddingLeft: 22 },
                                    ),
                                  },
                                  bullets.map((item) =>
                                    text(item.text, {
                                      name: "Bullet",
                                      tag: "li",
                                    }),
                                  ),
                                ),
                            ],
                          ),
                        ...paragraphs(part.after),
                      ],
                    ),
                  ],
                );
              }),
            ],
          ),
        ],
      ),
    ],
  );
};
