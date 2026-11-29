// FeatureGrid (blocks/pages/about.tsx) as primitives, in the reference's
// "Building trust" language: a near-black section with a centred heading
// (the label, or the title when there is no label, with the title under
// it), items four to a row (40px apart, centred, at most 275px wide), each
// a 40px pastel icon tile, a Tanker name and a grey line; then the closing
// line on a #1e1e1e card with up to two buttons.
import type { Preset } from "../build.js";
import { cycle, heading, slide, tile, tileTones } from "./info-kit.js";
import { button, merge, padY, section, stack, sx, text, wrap } from "./kit.js";

type Link = { label?: string; href?: string };
type Props = {
  kicker?: string;
  title?: string;
  items?: { icon?: string; title?: string; text?: string }[];
  text?: string;
  primary?: Link;
  secondary?: Link;
};

const ctaButton = (
  link: Link | undefined,
  variant: "accent" | "outline-light",
  name: string,
) =>
  link?.label
    ? button(link, {
        name,
        variant: variant as "outline-light",
        style: sx({
          flex: "1 1 0%",
          minWidth: 0,
          padding: "var(--pages-btn-pad)",
        }),
      })
    : null;

export const featureGrid: Preset = (raw) => {
  const props = raw as Props;
  const [head, line] = props.kicker
    ? [props.kicker, props.title]
    : [props.title, undefined];
  const actions = [
    ctaButton(props.primary, "accent", "Button"),
    ctaButton(props.secondary, "outline-light", "Second button"),
  ].filter(Boolean);
  return section(
    {
      name: "Feature grid",
      style: merge(
        sx({
          ...wrap,
          display: "block",
          background: "var(--neutral)",
          color: "var(--off-white)",
        }),
        padY,
      ),
    },
    [
      heading(head, line, "dark"),
      stack(
        {
          name: "Items",
          style: sx({
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: 40,
          }),
        },
        (props.items ?? []).map((item, i) =>
          stack(
            {
              name: "Item",
              motion: slide(i % 4),
              style: sx({
                flex: "0 0 var(--info-trust-item)",
                alignItems: "center",
                textAlign: "center",
              }),
            },
            [
              tile(item.icon, cycle(tileTones, i)),
              text(item.title, {
                name: "Title",
                tag: "h3",
                preset: "h5",
                style: sx({ marginTop: 20, color: "var(--off-white)" }),
              }),
              text(item.text, {
                name: "Text",
                tag: "p",
                preset: "body",
                style: sx({
                  maxWidth: 275,
                  marginTop: 4,
                  color: "var(--light-text)",
                }),
              }),
            ],
          ),
        ),
      ),
      (Boolean(props.text) || actions.length > 0) &&
        stack(
          {
            name: "Call to action",
            motion: slide(0),
            style: sx({
              alignItems: "center",
              marginTop: "var(--info-cta-top)",
              borderRadius: 8,
              paddingBlock: "var(--info-cta-pad)",
              paddingInline: 24,
              background: "var(--secondary)",
              textAlign: "center",
            }),
          },
          [
            stack(
              {
                name: "Content",
                style: sx({
                  alignItems: "center",
                  gap: 24,
                  width: "100%",
                  maxWidth: 600,
                }),
              },
              [
                text(props.text, {
                  name: "Title",
                  tag: "h3",
                  preset: "h3",
                  style: sx({ color: "var(--off-white)" }),
                }),
                actions.length > 0 &&
                  stack(
                    {
                      name: "Buttons",
                      style: sx(
                        {
                          flexDirection: "row",
                          gap: 16,
                          width: "100%",
                          maxWidth: 440,
                        },
                        {},
                        { flexDirection: "column", gap: 8 },
                      ),
                    },
                    actions,
                  ),
              ],
            ),
          ],
        ),
    ],
  );
};
