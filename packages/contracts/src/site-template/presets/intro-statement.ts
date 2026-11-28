// IntroStatement (blocks/home/intro.tsx) as primitives: the 64px statement
// that fills with colour as it scrolls, then a label beside a lead, a line
// of text and two pills that rise in together.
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

/** The home sections' pill: 44px tall with 13/20 padding on phones. */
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
          paddingTop: 132,
        },
        { gap: 56, paddingTop: 96 },
        { gap: 40, paddingTop: 64 },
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
            { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
            {},
            { gridTemplateColumns: "repeat(1, minmax(0, 1fr))", gap: 12 },
          ),
        },
        [
          kicker(props.kicker, { style: sx({ alignSelf: "start" }) }),
          stack(
            {
              name: "Content",
              motion: reveal(0),
              style: sx({ gap: 24 }, { gap: 20 }, { gap: 16 }),
            },
            [
              text(props.lead, {
                name: "Lead",
                tag: "p",
                preset: "h6",
                style: sx({ color: "var(--ink)" }, {}, { lineHeight: 1.3 }),
              }),
              text(props.text, {
                name: "Text",
                tag: "p",
                preset: "lg",
                style: sx({ color: "var(--muted)" }),
              }),
              stack(
                {
                  name: "Actions",
                  style: sx(
                    { flexDirection: "row", flexWrap: "wrap", gap: 16 },
                    {},
                    { gap: 12 },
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
