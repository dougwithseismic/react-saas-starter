// Careers (blocks/pages/about.tsx) as primitives: a list section on the
// reference's light grey (the timeline band). A centred heading (the label,
// or the title when there is no label) with the title as the line under it,
// then one white card per row on 8px corners: its two details in grey over
// a Tanker title, and a dark button on the right (under them on phones).
import type { Preset } from "../build.js";
import { heading, slide } from "./info-kit.js";
import { button, merge, padY, section, stack, sx, text, wrap } from "./kit.js";

type Link = { label?: string; href?: string };
type Props = {
  kicker?: string;
  title?: string;
  rows?: { title?: string; area?: string; status?: string; link?: Link }[];
};

export const careers: Preset = (raw) => {
  const props = raw as Props;
  const [head, line] = props.kicker
    ? [props.kicker, props.title]
    : [props.title, undefined];
  return section(
    {
      name: "List rows",
      style: merge(
        sx({ ...wrap, display: "block", background: "var(--card)" }),
        padY,
      ),
    },
    [
      heading(head, line, "grey"),
      stack(
        { name: "Rows", tag: "ul", style: sx({ gap: 12 }) },
        (props.rows ?? []).map((row, i) =>
          stack(
            {
              name: "Row",
              tag: "li",
              motion: slide(i, 0.1),
              style: sx(
                {
                  flexDirection: "var(--info-row-dir)",
                  alignItems: "var(--info-row-align)",
                  justifyContent: "space-between",
                  gap: 24,
                  borderRadius: 8,
                  paddingInline: 32,
                  paddingBlock: 24,
                  background: "#ffffff",
                  color: "var(--neutral)",
                },
                { paddingInline: 24 },
                { gap: 16, padding: 20 },
              ),
            },
            [
              stack({ name: "Text", style: sx({ gap: 4, minWidth: 0 }) }, [
                stack(
                  {
                    name: "Details",
                    style: sx({
                      flexDirection: "row",
                      flexWrap: "wrap",
                      gap: 4,
                      color: "var(--disable)",
                    }),
                  },
                  [
                    text(row.area, {
                      name: "Area",
                      tag: "span",
                      preset: "body",
                    }),
                    row.area && row.status
                      ? text("-", {
                          name: "Separator",
                          tag: "span",
                          preset: "body",
                        })
                      : null,
                    text(row.status, {
                      name: "Status",
                      tag: "span",
                      preset: "body",
                    }),
                  ],
                ),
                text(row.title, { name: "Title", tag: "h3", preset: "h5" }),
              ]),
              button(row.link, {
                variant: "dark",
                style: sx({
                  flex: "none",
                  minWidth: 160,
                  width: "var(--info-row-button)",
                  padding: "var(--pages-btn-pad)",
                }),
              }),
            ],
          ),
        ),
      ),
    ],
  );
};
