// FeatureGrid (blocks/pages/about.tsx) as primitives: a label beside a
// filling heading, six feature cards in the grey frame, then a centred line
// and two buttons.
import type { Preset } from "../build.js";
import {
  button,
  grid,
  icon,
  merge,
  padY,
  reveal,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";
import { cols, fillHead, frame } from "./pages-kit.js";

type Link = { label?: string; href?: string };
type Props = {
  kicker?: string;
  title?: string;
  items?: { icon?: string; title?: string; text?: string }[];
  text?: string;
  primary?: Link;
  secondary?: Link;
};

export const featureGrid: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Feature grid",
      style: merge(sx({ display: "block", background: "#ffffff" }), padY),
    },
    [
      stack({ name: "Content", style: sx({ ...wrap, display: "block" }) }, [
        fillHead(props, "split"),
        frame(
          "line",
          [
            grid(
              {
                name: "Cards",
                style: sx(
                  { gridTemplateColumns: cols(3), gap: 2 },
                  { gridTemplateColumns: cols(2) },
                  { gridTemplateColumns: cols(1) },
                ),
              },
              (props.items ?? []).map((item) =>
                stack(
                  {
                    name: "Card",
                    style: sx(
                      {
                        minHeight: 223,
                        borderRadius: 2,
                        background: "#ffffff",
                        padding: 32,
                      },
                      { minHeight: 202, padding: 24 },
                      { minHeight: 0 },
                    ),
                  },
                  [
                    icon(item.icon ?? "layers", {
                      name: "Icon",
                      size: 24,
                      style: sx({
                        width: 56,
                        height: 56,
                        borderRadius: 2,
                        background: "var(--line-soft)",
                      }),
                    }),
                    text(item.title, {
                      name: "Title",
                      tag: "h3",
                      preset: "h5",
                      style: sx({ marginTop: 24 }),
                    }),
                    text(item.text, {
                      name: "Text",
                      tag: "p",
                      preset: "body",
                      style: sx({ marginTop: 12, color: "var(--muted)" }),
                    }),
                  ],
                ),
              ),
            ),
          ],
          {
            motion: reveal(),
            style: sx({ marginTop: 64 }, { marginTop: 48 }, { marginTop: 40 }),
          },
        ),
        stack(
          {
            name: "Closing",
            motion: reveal(),
            style: sx(
              {
                marginInline: "auto",
                marginTop: 42,
                maxWidth: 640,
                alignItems: "center",
                gap: 24,
                textAlign: "center",
              },
              {},
              { marginTop: 32 },
            ),
          },
          [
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
                  {
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "center",
                    gap: 16,
                  },
                  {},
                  { flexDirection: "column", alignItems: "center", gap: 12 },
                ),
              },
              [
                button(props.primary, { variant: "dark" }),
                button(props.secondary, {
                  variant: "outline-dark",
                  arrow: false,
                }),
              ],
            ),
          ],
        ),
      ]),
    ],
  );
};
