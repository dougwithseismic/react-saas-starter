// ImageChart (blocks/pages/about.tsx) as primitives: a full-width image that
// zooms in, with a small white card of text, an icon and two bars.
import type { Preset } from "../build.js";
import { icon, image, reveal, section, stack, sx, text } from "./kit.js";

type Props = {
  image?: { src?: string; alt?: string };
  title?: string;
  icon?: string;
  bars?: { value?: string }[];
};

/** A bar's height from its label: 1.9px per unit, as the reference. */
const barHeight = (value?: string) => {
  const n = Number.parseFloat(value ?? "");
  return Number.isFinite(n) ? Math.max(48, Math.min(182, n * 1.9)) : 120;
};

export const imageChart: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Image with chart",
      style: sx({
        display: "block",
        position: "relative",
        overflow: "hidden",
        background: "var(--deep)",
      }),
    },
    [
      image(props.image, {
        name: "Image",
        motion: { type: "zoom" },
        style: sx({ width: "100%", height: 900 }, { height: 540 }),
      }),
      stack(
        {
          name: "Card",
          motion: reveal(),
          style: sx(
            {
              position: "absolute",
              bottom: 40,
              left: 40,
              flexDirection: "row",
              width: 436,
              height: 238,
              gap: 24,
              borderRadius: 2,
              background: "#ffffff",
              padding: 24,
            },
            {},
            { bottom: 20, left: 20, width: 350, gap: 12 },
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
              }),
            },
            [
              text(props.title, {
                name: "Title",
                tag: "p",
                preset: "h5",
                style: sx({
                  maxWidth: 182,
                  color: "var(--ink-2)",
                  lineHeight: 1.15,
                }),
              }),
              icon(props.icon ?? "chart", {
                name: "Icon",
                size: 40,
                style: sx({ alignSelf: "flex-start", color: "var(--ink-2)" }),
              }),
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
                      borderRadius: 2,
                      paddingBottom: 8,
                      background: i % 2 === 0 ? "var(--lime)" : "var(--deep)",
                      color: i % 2 === 0 ? "var(--ink)" : "#ffffff",
                    },
                    {},
                    { width: 64 },
                  ),
                },
                [
                  text(bar.value, {
                    name: "Value",
                    tag: "span",
                    preset: "h4",
                  }),
                ],
              ),
            ),
          ),
        ],
      ),
    ],
  );
};
