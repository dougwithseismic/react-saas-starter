// NotFound (blocks/pages/legal.tsx) as primitives, measured from the
// reference's 404: the inner pages' dark band under the floating header, a
// giant "404", a grey line with a bold link in it, then image cards three
// to a row (one on phones) whose mint arrow disc fades in on hover
// (blocks/pages/info.css). The band has no bottom padding: the dark footer
// follows on, and it fills the screen so no white shows above the footer.
// Sizes that step at 991 / 767 / 479 come from --info-404-*.
import type { Preset } from "../build.js";
import { slide } from "./info-kit.js";
import { grid, icon, image, section, stack, sx, text, wrap } from "./kit.js";

type Link = { label?: string; href?: string };
type Props = {
  title?: string;
  /** The line before the link; `after` follows it. */
  text?: string;
  link?: Link;
  after?: string;
  cards?: {
    image?: { src?: string; alt?: string };
    title?: string;
    href?: string;
  }[];
  /** Earlier layouts' button: read as the link when there is none. */
  cta?: Link;
};

const line = (value: string | undefined, name: string) =>
  text(value, { name, tag: "span", preset: "lg" });

// The line is three spans; the words either side of the link keep a space
// to it (none before punctuation).
const before = (value?: string) =>
  value && !/\s$/.test(value) ? `${value} ` : value;
const after = (value?: string) =>
  value && !/^[\s.,;:!?]/.test(value) ? ` ${value}` : value;

export const notFound: Preset = (raw) => {
  const props = raw as Props;
  const link = props.link?.label ? props.link : props.cta;
  const cards = props.cards ?? [];
  return section(
    {
      name: "Not found",
      style: sx({
        ...wrap,
        display: "block",
        minHeight: "100vh",
        paddingTop: "var(--nav-space)",
        background: "var(--pages-hero-bg)",
        color: "var(--off-white)",
        overflow: "hidden",
      }),
    },
    [
      stack(
        {
          name: "Text",
          motion: slide(0),
          style: sx({
            alignItems: "center",
            textAlign: "center",
            marginBottom: cards.length > 0 ? "var(--info-404-space)" : 0,
          }),
        },
        [
          text(props.title, {
            name: "Title",
            tag: "h1",
            preset: "display",
            style: sx({ lineHeight: 1.2, color: "var(--off-white)" }),
          }),
          stack(
            {
              name: "Line",
              style: sx({
                display: "block",
                maxWidth: 600,
                color: "var(--light-text)",
              }),
            },
            [
              line(before(props.text), "Text"),
              link?.label
                ? stack(
                    {
                      name: "Link",
                      href: link.href ?? "/",
                      style: sx({
                        display: "inline",
                        fontWeight: 600,
                        textDecoration: "underline",
                        color: "var(--off-white)",
                      }),
                    },
                    [line(link.label, "Label")],
                  )
                : null,
              line(after(props.after), "After"),
            ],
          ),
        ],
      ),
      cards.length > 0 &&
        grid(
          {
            name: "Cards",
            style: sx({
              gridTemplateColumns: "var(--info-404-cols)",
              columnGap: 20,
              rowGap: "var(--info-404-row-gap)",
            }),
          },
          cards.map((card, i) =>
            stack(
              {
                name: "Card",
                href: card.href ?? "/",
                motion: slide(i),
                style: sx({
                  gap: "var(--info-404-card-gap)",
                  textAlign: "center",
                }),
              },
              [
                stack(
                  {
                    name: "Frame",
                    tag: "figure",
                    style: sx({
                      position: "relative",
                      aspectRatio: "437 / 361",
                      overflow: "hidden",
                      borderRadius: 8,
                      background: "var(--secondary)",
                    }),
                  },
                  [
                    image(card.image, {
                      name: "Image",
                      style: sx({ width: "100%", height: "100%" }),
                    }),
                    stack(
                      {
                        name: "Arrow",
                        style: sx({
                          position: "absolute",
                          inset: 0,
                          margin: "auto",
                          width: 64,
                          height: 64,
                          alignItems: "center",
                          justifyContent: "center",
                          border: "2px solid #fefefe",
                          borderRadius: 64,
                          background: "var(--mint)",
                          color: "var(--neutral)",
                        }),
                      },
                      [icon("arrowUpRight", { name: "Icon", size: 32 })],
                    ),
                  ],
                ),
                text(card.title, {
                  name: "Title",
                  tag: "h2",
                  preset: "h4",
                  style: sx({ color: "var(--off-white)" }),
                }),
              ],
            ),
          ),
        ),
    ],
  );
};
