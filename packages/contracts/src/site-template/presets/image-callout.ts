// ImageCallout (blocks/home/callout.tsx) as primitives: a full-bleed image
// that zooms in from 1.2x, with a lime card and a dark button bar rising in
// at its lower right. The card's overlapping icons slide out from under the
// first one. On phones the image is a 440px band the card overlaps.
import type { Preset } from "../build.js";
import {
  button,
  icon,
  image,
  reveal,
  section,
  stack,
  sx,
  text,
} from "./kit.js";

type Props = {
  image?: { src?: string; alt?: string };
  icons?: { icon?: string }[];
  title?: string;
  text?: string;
  cta?: { label?: string; href?: string };
};

export const imageCallout: Preset = (raw) => {
  const props = raw as Props;
  const icons = (props.icons ?? []).slice(0, 5);
  const count = (props.icons ?? []).length;
  return section(
    {
      name: "Image call-out",
      style: sx({
        display: "block",
        position: "relative",
        overflow: "hidden",
        background: "#ffffff",
        color: "var(--ink)",
      }),
    },
    [
      image(props.image, {
        name: "Image",
        motion: { type: "zoom" },
        style: sx(
          { position: "absolute", inset: 0 },
          {},
          { bottom: "auto", height: 440 },
        ),
      }),
      stack(
        {
          name: "Content",
          style: sx(
            {
              position: "relative",
              flexDirection: "row",
              height: 800,
              alignItems: "flex-end",
              justifyContent: "flex-end",
              paddingRight: 40,
            },
            { height: 680, paddingRight: 32 },
            {
              height: "auto",
              paddingInline: 20,
              paddingTop: 165,
            },
          ),
        },
        [
          stack(
            {
              name: "Card",
              motion: reveal(0),
              style: sx(
                { width: 384, background: "var(--ink-2)" },
                { width: 312 },
                { width: "100%" },
              ),
            },
            [
              stack(
                {
                  name: "Panel",
                  style: sx(
                    { gap: 16, padding: 40, background: "var(--lime)" },
                    { padding: 32 },
                    { padding: 24 },
                  ),
                },
                [
                  icons.length > 0 &&
                    stack(
                      {
                        name: "Icons",
                        style: sx({ flexDirection: "row", height: 40 }),
                      },
                      icons.map((item, i) =>
                        stack(
                          {
                            name: "Badge",
                            motion: {
                              type: "reveal",
                              delay: 0.2,
                              y: 0,
                              x: -24 * i,
                            },
                            style: sx({
                              width: 40,
                              height: 40,
                              flex: "none",
                              alignItems: "center",
                              justifyContent: "center",
                              borderRadius: "9999px",
                              marginLeft: i === 0 ? 0 : -16,
                              background: "var(--ink-2)",
                              color: "var(--lime)",
                              boxShadow: "0 0 0 2px var(--lime)",
                              zIndex: count - i,
                            }),
                          },
                          [
                            icon(item.icon ?? "layers", {
                              name: "Icon",
                              size: 18,
                            }),
                          ],
                        ),
                      ),
                    ),
                  text(props.title, { name: "Title", tag: "h2", preset: "h4" }),
                  text(props.text, {
                    name: "Text",
                    tag: "p",
                    preset: "body",
                    style: sx({ color: "var(--ink)" }),
                  }),
                ],
              ),
              button(props.cta, {
                name: "Button",
                variant: "dark",
                style: sx({
                  display: "flex",
                  height: 60,
                  width: "100%",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  borderRadius: 0,
                  paddingInline: 28,
                }),
              }),
            ],
          ),
        ],
      ),
    ],
  );
};
