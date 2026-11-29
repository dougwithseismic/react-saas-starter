// ImageChart (blocks/pages/about.tsx) as primitives: a wide image on 8px
// corners (the reference's article image) that settles from 1.2 as it comes
// into view, with a white card over its lower left: the icon on its dark
// tile, a short line and two bars whose height follows their numbers.
import type { Preset } from "../build.js";
import { slide, tile } from "./info-kit.js";
import { image, merge, padB, section, stack, sx, text, wrap } from "./kit.js";

type Props = {
  image?: { src?: string; alt?: string };
  title?: string;
  icon?: string;
  bars?: { value?: string }[];
};

/** A bar's height from its label: 1.9px per unit, between 48 and 182. */
const barHeight = (value?: string) => {
  const n = Number.parseFloat(value ?? "");
  return Number.isFinite(n) ? Math.max(48, Math.min(182, n * 1.9)) : 120;
};

const barFills = [
  { background: "var(--primary)", color: "var(--off-white)" },
  { background: "var(--mint)", color: "var(--neutral)" },
];

export const imageChart: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Image with chart",
      style: merge(
        sx({ ...wrap, display: "block", background: "#ffffff" }),
        padB,
      ),
    },
    [
      stack(
        {
          name: "Frame",
          style: sx({
            position: "relative",
            height: "var(--info-media-h)",
            overflow: "hidden",
            borderRadius: 8,
            background: "var(--card)",
          }),
        },
        [
          image(props.image, {
            name: "Image",
            motion: { type: "zoom" },
            style: sx({ width: "100%", height: "100%" }),
          }),
          stack(
            {
              name: "Card",
              motion: slide(1),
              style: sx(
                {
                  position: "absolute",
                  left: "var(--info-media-inset)",
                  bottom: "var(--info-media-inset)",
                  flexDirection: "row",
                  width: "var(--info-media-card)",
                  height: 238,
                  gap: 24,
                  borderRadius: 8,
                  padding: 24,
                  background: "#ffffff",
                  color: "var(--neutral)",
                },
                {},
                { gap: 12, padding: 20 },
              ),
            },
            [
              stack(
                {
                  name: "Text",
                  style: sx({
                    flex: "1 1 0%",
                    minWidth: 0,
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                  }),
                },
                [
                  text(props.title, {
                    name: "Title",
                    tag: "p",
                    preset: "h5",
                    style: sx({ maxWidth: 200, lineHeight: 1.15 }),
                  }),
                  tile(props.icon ?? "chart"),
                ],
              ),
              stack(
                {
                  name: "Bars",
                  style: sx({
                    flexDirection: "row",
                    flex: "none",
                    alignItems: "flex-end",
                    gap: 12,
                  }),
                },
                (props.bars ?? []).map((bar, i) =>
                  stack(
                    {
                      name: "Bar",
                      style: sx(
                        {
                          flexDirection: "row",
                          width: 85,
                          height: barHeight(bar.value),
                          alignItems: "flex-end",
                          justifyContent: "center",
                          borderRadius: 4,
                          paddingBottom: 8,
                          ...(barFills[i % 2] ?? barFills[0]),
                        },
                        {},
                        { width: 64 },
                      ),
                    },
                    [
                      text(bar.value, {
                        name: "Value",
                        tag: "span",
                        preset: "h5",
                      }),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    ],
  );
};
