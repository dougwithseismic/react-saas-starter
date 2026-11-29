// ImageCallout (blocks/home/callout.tsx) as primitives: an image band. A
// full-width photo on 8px corners that settles from 1.2x, with a near-black
// card on its lower right holding pastel icon tiles (the reference's trust
// icons), a Tanker title, a line and the orange button. On phones the card
// sits under the photo.
import type { Preset } from "../build.js";
import { cycle, tile, tileTones } from "./info-kit.js";
import {
  button,
  image,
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
  image?: { src?: string; alt?: string };
  icons?: { icon?: string }[];
  title?: string;
  text?: string;
  cta?: { label?: string; href?: string };
};

export const imageCallout: Preset = (raw) => {
  const props = raw as Props;
  const icons = (props.icons ?? []).slice(0, 5);
  return section(
    {
      name: "Image call-out",
      style: merge(
        sx({
          ...wrap,
          display: "block",
          background: "#ffffff",
          color: "var(--neutral)",
        }),
        padY,
      ),
    },
    [
      stack(
        {
          name: "Band",
          style: sx(
            {
              position: "relative",
              minHeight: 680,
              alignItems: "flex-end",
              justifyContent: "flex-end",
              padding: 40,
            },
            { minHeight: 560, padding: 32 },
            { display: "block", minHeight: 0, padding: 0 },
          ),
        },
        [
          image(props.image, {
            name: "Image",
            motion: { type: "zoom" },
            style: sx(
              {
                position: "absolute",
                inset: 0,
                borderRadius: "var(--radius)",
                background: "var(--card)",
              },
              {},
              { position: "relative", aspectRatio: "4 / 3" },
            ),
          }),
          stack(
            {
              name: "Card",
              motion: reveal(0),
              style: sx(
                {
                  position: "relative",
                  width: "100%",
                  maxWidth: 440,
                  alignItems: "flex-start",
                  gap: 16,
                  padding: 40,
                  borderRadius: "var(--radius)",
                  background: "var(--neutral)",
                  color: "var(--off-white)",
                },
                { padding: 32 },
                { maxWidth: "none", marginTop: 16, padding: 24 },
              ),
            },
            [
              icons.length > 0 &&
                stack(
                  {
                    name: "Icons",
                    style: sx({
                      flexDirection: "row",
                      flexWrap: "wrap",
                      gap: 8,
                    }),
                  },
                  icons.map((item, i) => tile(item.icon, cycle(tileTones, i))),
                ),
              text(props.title, {
                name: "Title",
                tag: "h2",
                preset: "h4",
                style: sx({ color: "var(--off-white)" }),
              }),
              text(props.text, {
                name: "Text",
                tag: "p",
                preset: "body",
                style: sx({ color: "var(--light-text)" }),
              }),
              button(props.cta, {
                name: "Button",
                variant: "accent",
                // The block's button: 62px tall, 54 on tablets, 46 on phones.
                style: sx(
                  { marginTop: 8, paddingBlock: 16 },
                  { paddingBlock: 12 },
                  { paddingBlock: 8 },
                ),
              }),
            ],
          ),
        ],
      ),
    ],
  );
};
