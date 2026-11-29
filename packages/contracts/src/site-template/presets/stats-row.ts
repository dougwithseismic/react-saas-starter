// StatsRow (blocks/pages/about.tsx) as primitives, in the reference's
// "Campaign timeline" language: a centred heading with its note under it,
// then four pastel cards (4px corners, 32px in), each a counter that counts
// up and a line of what it counts. Cards slide in one after another.
import type { Preset } from "../build.js";
import { cycle, heading, pastels, slide } from "./info-kit.js";
import { grid, merge, padY, section, stack, sx, text, wrap } from "./kit.js";

type Props = {
  title?: string;
  note?: string;
  items?: { value?: string; text?: string }[];
  /** Earlier layouts' spacing switch; the section always has its gap now. */
  spaced?: boolean;
};

export const statsRow: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Stats",
      style: merge(
        sx({ ...wrap, display: "block", background: "#ffffff" }),
        padY,
      ),
    },
    [
      heading(props.title, props.note),
      grid(
        {
          name: "Cards",
          style: sx({
            gridTemplateColumns: "var(--info-cols-4)",
            gap: 20,
          }),
        },
        (props.items ?? []).map((item, i) =>
          stack(
            {
              name: "Stat",
              motion: slide(i),
              style: sx(
                {
                  justifyContent: "space-between",
                  gap: 24,
                  minHeight: 240,
                  borderRadius: 4,
                  padding: "var(--info-card-pad)",
                  background: cycle(pastels, i),
                  color: "var(--neutral)",
                },
                {},
                { minHeight: 0 },
              ),
            },
            [
              text(item.value, {
                name: "Value",
                tag: "p",
                preset: "stat",
                effect: "count",
              }),
              text(item.text, {
                name: "Text",
                tag: "p",
                preset: "body",
                style: sx({ color: "var(--dark-text)" }),
              }),
            ],
          ),
        ),
      ),
    ],
  );
};
