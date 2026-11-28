// Careers (blocks/pages/about.tsx) as primitives: the dark list section, a
// label over a filling heading, then rows of a title, two details and an
// outlined button in a teal frame.
import type { Preset } from "../build.js";
import {
  button,
  merge,
  padY,
  reveal,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";
import { fillHead, frame } from "./pages-kit.js";

type Link = { label?: string; href?: string };
type Props = {
  kicker?: string;
  title?: string;
  rows?: { title?: string; area?: string; status?: string; link?: Link }[];
};

const detail = (value: string | undefined, name: string) =>
  text(value, {
    name,
    tag: "span",
    preset: "sm",
    style: sx({ width: 142 }, { width: 89 }, { width: 145 }),
  });

export const careers: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "List rows",
      style: merge(
        sx({ display: "block", background: "var(--deep)", color: "#ffffff" }),
        padY,
      ),
    },
    [
      stack(
        {
          name: "Content",
          style: sx({ ...wrap, display: "block" }, {}, { paddingInline: 16 }),
        },
        [
          fillHead(props, "stacked", true),
          frame(
            "dark",
            [
              stack(
                { name: "Rows", tag: "ul", style: sx({ gap: 2 }) },
                (props.rows ?? []).map((row) =>
                  stack(
                    {
                      name: "Row",
                      tag: "li",
                      style: sx(
                        {
                          flexDirection: "row",
                          minHeight: 90,
                          alignItems: "center",
                          borderRadius: 2,
                          paddingInline: 32,
                          paddingBlock: 20,
                          background: "var(--deep)",
                        },
                        {},
                        {
                          flexDirection: "column",
                          alignItems: "stretch",
                          gap: 12,
                          paddingInline: 20,
                        },
                      ),
                    },
                    [
                      text(row.title, {
                        name: "Title",
                        tag: "h3",
                        preset: "h4",
                        style: sx(
                          { width: 641, flex: "none" },
                          { width: 429 },
                          { width: "auto" },
                        ),
                      }),
                      stack(
                        {
                          name: "Details",
                          style: sx(
                            {
                              flexDirection: "row",
                              marginLeft: 10,
                              gap: 24,
                              color: "var(--fog)",
                            },
                            {},
                            { marginLeft: 0 },
                          ),
                        },
                        [
                          detail(row.area, "Area"),
                          detail(row.status, "Status"),
                        ],
                      ),
                      button(row.link, {
                        variant: "outline-light",
                        arrow: false,
                        style: sx(
                          { marginLeft: "auto" },
                          {},
                          {
                            marginLeft: 0,
                            justifyContent: "center",
                            height: 44,
                            paddingBlock: 13,
                          },
                        ),
                      }),
                    ],
                  ),
                ),
              ),
            ],
            {
              motion: reveal(),
              style: sx(
                { marginTop: 64 },
                { marginTop: 48 },
                { marginTop: 40 },
              ),
            },
          ),
        ],
      ),
    ],
  );
};
