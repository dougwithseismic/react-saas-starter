// StatsRow (blocks/pages/about.tsx) as primitives: a rule that draws in, a
// heading with a note on the right, and four counters in the grey frame.
import type { Preset } from "../build.js";
import {
  divider,
  grid,
  merge,
  padB,
  padT,
  reveal,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";
import { cols, frame } from "./pages-kit.js";

type Props = {
  title?: string;
  note?: string;
  items?: { value?: string; text?: string }[];
  spaced?: boolean;
};

export const statsRow: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Stats",
      style: merge(
        sx({ display: "block", background: "#ffffff" }),
        padB,
        props.spaced ? padT : undefined,
      ),
    },
    [
      divider({ name: "Rule", motion: { type: "line" } }),
      stack({ name: "Content", style: sx({ ...wrap, display: "block" }) }, [
        stack(
          {
            name: "Header",
            style: sx(
              {
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 40,
                paddingTop: 26,
              },
              {},
              { paddingTop: 17 },
            ),
          },
          [
            text(props.title, { name: "Title", tag: "h2", preset: "h4" }),
            stack(
              {
                name: "Note",
                style: sx(
                  {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    textAlign: "right",
                    color: "var(--muted)",
                  },
                  {},
                  { display: "none" },
                ),
              },
              [
                text(props.note, { name: "Text", tag: "span", preset: "sm" }),
                stack(
                  {
                    name: "Square",
                    style: sx({
                      width: 6,
                      height: 6,
                      flex: "none",
                      background: "currentColor",
                    }),
                  },
                  [],
                ),
              ],
            ),
          ],
        ),
        frame(
          "line",
          [
            grid(
              {
                name: "Grid",
                style: sx(
                  { gridTemplateColumns: cols(4), gap: 2 },
                  {},
                  { gridTemplateColumns: cols(1) },
                ),
              },
              (props.items ?? []).map((item) =>
                stack(
                  {
                    name: "Stat",
                    style: sx(
                      {
                        height: 218,
                        justifyContent: "space-between",
                        borderRadius: 2,
                        background: "#ffffff",
                        padding: 24,
                      },
                      { height: 238 },
                      { height: 218 },
                    ),
                  },
                  [
                    text(item.value, {
                      name: "Value",
                      tag: "p",
                      preset: "stat-lg",
                      effect: "count",
                    }),
                    text(item.text, {
                      name: "Text",
                      tag: "p",
                      preset: "body",
                      style: sx({ maxWidth: 290, color: "var(--muted)" }),
                    }),
                  ],
                ),
              ),
            ),
          ],
          {
            motion: reveal(),
            style: sx({ marginTop: 48 }, { marginTop: 36 }, { marginTop: 28 }),
          },
        ),
      ]),
    ],
  );
};
