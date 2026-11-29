// IntroStatement (blocks/home/intro.tsx) as primitives: a "• Label" over a
// centred Tanker statement that wipes in, then a lead, a line and two buttons
// rising in together.
import type { Preset } from "../build.js";
import {
  button,
  kicker,
  merge,
  padY,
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

/** The block's buttons: 62px tall, 54 on tablets, 46 on phones. */
const pad = sx({ paddingBlock: 16 }, { paddingBlock: 12 }, { paddingBlock: 8 });

export const introStatement: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Intro statement",
      style: merge(
        sx({
          ...wrap,
          alignItems: "center",
          background: "#ffffff",
          color: "var(--neutral)",
          textAlign: "center",
        }),
        padY,
      ),
    },
    [
      kicker(props.kicker, {
        motion: reveal(0),
        style: sx(
          { marginBottom: 20, color: "var(--dark-text)" },
          { marginBottom: 16 },
          { marginBottom: 12 },
        ),
      }),
      text(props.title, {
        name: "Title",
        tag: "h2",
        preset: "h3",
        motion: { type: "wipe" },
        style: sx({ maxWidth: 1060, color: "var(--neutral)" }),
      }),
      stack(
        {
          name: "Content",
          motion: reveal(0.2),
          style: sx(
            {
              maxWidth: 720,
              alignItems: "center",
              gap: 16,
              marginTop: 32,
            },
            {},
            { marginTop: 24 },
          ),
        },
        [
          text(props.lead, {
            name: "Lead",
            tag: "p",
            preset: "lg",
            style: sx({ color: "var(--neutral)" }),
          }),
          text(props.text, {
            name: "Text",
            tag: "p",
            preset: "body",
            style: sx({ color: "var(--dark-text)" }),
          }),
          stack(
            {
              name: "Actions",
              style: sx(
                {
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "center",
                  gap: 16,
                  marginTop: 16,
                },
                {},
                { gap: 12 },
              ),
            },
            [
              button(props.primary, {
                name: "Main button",
                variant: "dark",
                style: pad,
              }),
              button(props.secondary, {
                name: "Second button",
                variant: "outline-dark",
                style: pad,
              }),
            ],
          ),
        ],
      ),
    ],
  );
};
