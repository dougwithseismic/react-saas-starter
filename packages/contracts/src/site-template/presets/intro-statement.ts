// IntroStatement (blocks/home/intro.tsx) as primitives: a 64px Tanker
// statement that fills with colour as it scrolls, then a "• Label" beside a
// lead, a paragraph and two pill buttons that rise in together.
import type { Preset } from "../build.js";
import {
  button,
  grid,
  kicker,
  reveal,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";

type Props = {
  title?: string;
  kicker?: string;
  lead?: string;
  text?: string;
  primary?: { label?: string; href?: string };
  secondary?: { label?: string; href?: string };
};

/** The section's buttons: pill height on desktop, compact on phones. */
const pill = sx({}, {}, { height: 44, paddingBlock: 13, paddingInline: 20 });

export const introStatement: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Intro statement",
      style: sx(
        {
          ...wrap,
          background: "#ffffff",
          color: "var(--ink)",
          gap: 72,
          paddingTop: 112,
          paddingBottom: 96,
        },
        { gap: 56, paddingTop: 84, paddingBottom: 72 },
        { gap: 40, paddingTop: 56, paddingBottom: 48 },
      ),
    },
    [
      text(props.title, {
        name: "Title",
        tag: "h2",
        preset: "h1",
        effect: "fill",
        fill: { from: "var(--fog)", to: "var(--ink)" },
        style: sx({ maxWidth: 952, color: "var(--ink)" }, { maxWidth: 796 }),
      }),
      grid(
        {
          name: "Row",
          style: sx(
            { gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 32 },
            {},
            { gridTemplateColumns: "repeat(1, minmax(0, 1fr))", gap: 16 },
          ),
        },
        [
          kicker(props.kicker, {
            style: sx({ alignSelf: "start", color: "var(--dark-text)" }),
          }),
          stack(
            {
              name: "Content",
              motion: reveal(0),
              style: sx({ gap: 20 }, { gap: 18 }, { gap: 16 }),
            },
            [
              text(props.lead, {
                name: "Lead",
                tag: "p",
                preset: "h6",
                style: sx(
                  { color: "var(--ink)", lineHeight: 1.45 },
                  {},
                  { lineHeight: 1.4 },
                ),
              }),
              text(props.text, {
                name: "Text",
                tag: "p",
                preset: "body",
                style: sx({ color: "var(--muted)" }),
              }),
              stack(
                {
                  name: "Actions",
                  style: sx(
                    {
                      flexDirection: "row",
                      flexWrap: "wrap",
                      gap: 12,
                      marginTop: 4,
                    },
                    {},
                    { gap: 10 },
                  ),
                },
                [
                  button(props.primary, {
                    name: "Main button",
                    variant: "dark",
                    style: pill,
                  }),
                  button(props.secondary, {
                    name: "Second button",
                    variant: "outline-dark",
                    style: pill,
                  }),
                ],
              ),
            ],
          ),
        ],
      ),
    ],
  );
};
