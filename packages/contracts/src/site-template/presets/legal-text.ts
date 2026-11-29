// LegalText (blocks/pages/legal.tsx) as primitives: the inner pages' dark
// band (presets/page-hero.ts: a breadcrumb, the title with the project's
// mark and the date under it), then the text in the reference's article
// language (its blog detail): a 1060px column, Tanker headings 32px on 40px
// over 16, grey body text, and bullet lists in Tanker 18 on 1.6, 28px in,
// 20px above and below (12 on phones, from blocks/pages/info.css).
import type { Preset } from "../build.js";
import { merge, padY, section, stack, sx, text, wrap } from "./kit.js";
import { pageHero } from "./page-hero.js";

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

const paragraphs = (name: string, items: Texts | undefined) =>
  (items ?? []).length > 0 &&
  stack(
    { name, style: sx({ gap: 16 }) },
    (items ?? []).map((item) =>
      text(item.text, { name: "Paragraph", tag: "p", preset: "body" }),
    ),
  );

const bullets = (items: Texts | undefined) =>
  (items ?? []).length > 0 &&
  stack(
    {
      name: "Bullets",
      tag: "ul",
      style: sx({
        display: "block",
        marginTop: "var(--info-list-gap)",
        marginBottom: "var(--info-list-gap)",
        paddingLeft: 28,
        listStyle: "disc",
        color: "var(--neutral)",
      }),
    },
    (items ?? []).map((item) =>
      text(item.text, {
        name: "Bullet",
        tag: "li",
        preset: "h6",
        style: sx({
          display: "list-item",
          lineHeight: 1.6,
          textTransform: "none",
        }),
      }),
    ),
  );

export const legalText: Preset = (raw) => {
  const props = raw as Props;
  return section(
    { name: "Legal text", tag: "div", style: sx({ display: "block" }) },
    [
      pageHero({
        crumbs: [{ label: "Home", href: "/" }, { label: props.title }],
        title: props.title,
        text: props.updated,
      }),
      section(
        {
          name: "Text",
          style: merge(
            sx({ ...wrap, display: "block", background: "#ffffff" }),
            padY,
          ),
        },
        [
          stack(
            {
              name: "Article",
              tag: "article",
              motion: { type: "reveal", delay: 0 },
              style: sx({
                width: "100%",
                maxWidth: 1060,
                marginInline: "auto",
                color: "var(--dark-text)",
              }),
            },
            [
              text(props.notice, {
                name: "Notice",
                tag: "p",
                preset: "body",
                style: sx({
                  marginBottom: 24,
                  borderRadius: 8,
                  padding: 24,
                  background: "var(--sky)",
                  color: "var(--neutral)",
                }),
              }),
              paragraphs("Introduction", props.intro),
              ...(props.sections ?? []).map((part) =>
                stack({ name: "Section", style: sx({ display: "block" }) }, [
                  text(part.title, {
                    name: "Heading",
                    tag: "h2",
                    preset: "h4",
                    style: sx({
                      marginTop: 40,
                      marginBottom: 16,
                      color: "var(--neutral)",
                    }),
                  }),
                  paragraphs("Paragraphs", part.paragraphs),
                  bullets(part.bullets),
                  paragraphs("After", part.after),
                ]),
              ),
            ],
          ),
        ],
      ),
    ],
  );
};
