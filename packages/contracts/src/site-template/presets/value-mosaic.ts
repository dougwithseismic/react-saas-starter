// ValueMosaic (blocks/home/about.tsx) as primitives: three 900px rows, the
// first two sticky, so a statement with two counting stats, a dark call-out
// and a second image slide over one another into a mosaic. Phones stack the
// cells without sticking.
import type { Preset } from "../build.js";
import {
  button,
  grid,
  icon,
  image,
  kicker,
  merge,
  section,
  stack,
  sx,
  text,
} from "./kit.js";

type Props = {
  kicker?: string;
  title?: string;
  stats?: { value?: string; text?: string }[];
  image?: { src?: string; alt?: string };
  icon?: string;
  statement?: string;
  cta?: { label?: string; href?: string };
  image2?: { src?: string; alt?: string };
};

/** The home sections' pill: 44px tall with 13/20 padding on phones. */
const pill = sx({}, {}, { height: 44, paddingBlock: 13, paddingInline: 20 });

const row = (extra: ReturnType<typeof sx>) =>
  merge(
    sx(
      { height: 900, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
      {},
      { height: "auto", gridTemplateColumns: "repeat(1, minmax(0, 1fr))" },
    ),
    extra,
  );
const sticky = sx({ position: "sticky", top: 0 }, {}, { position: "static" });
const cellPad = sx({ padding: 96 }, { paddingInline: 32, paddingBlock: 56 });
const empty = () =>
  stack({ name: "Empty", style: sx({}, {}, { display: "none" }) }, []);
const photo = (value: Props["image"], name: string) =>
  image(value, {
    name,
    style: sx({ height: "100%" }, {}, { height: 376 }),
  });

function stat(item: { value?: string; text?: string }) {
  return stack(
    {
      name: "Stat",
      style: sx(
        {
          height: 238,
          justifyContent: "space-between",
          borderRadius: 2,
          background: "#ffffff",
          padding: 24,
        },
        { height: 218 },
        { height: 163, padding: 10 },
      ),
    },
    [
      text(item.value, {
        name: "Figure",
        tag: "span",
        preset: "stat-lg",
        effect: "count",
        style: sx({}, {}, { fontSize: 36 }),
      }),
      text(item.text, {
        name: "Text",
        tag: "p",
        preset: "body",
        style: sx({ color: "var(--muted)" }),
      }),
    ],
  );
}

export const valueMosaic: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Value mosaic",
      style: sx({
        display: "block",
        background: "#ffffff",
        color: "var(--ink)",
      }),
    },
    [
      stack(
        {
          name: "Mosaic",
          style: sx(
            {
              display: "block",
              maxWidth: 1920,
              marginInline: "auto",
              paddingInline: 40,
            },
            { paddingInline: 0 },
          ),
        },
        [
          grid(
            {
              name: "Statement row",
              style: row(merge(sticky, sx({ background: "var(--paper)" }))),
            },
            [
              stack(
                {
                  name: "Statement",
                  style: merge(
                    sx({ justifyContent: "space-between", gap: 40 }),
                    cellPad,
                    sx(
                      {},
                      {},
                      {
                        height: 376,
                        gap: 6,
                        paddingInline: 20,
                        paddingBlock: 32,
                      },
                    ),
                  ),
                },
                [
                  stack(
                    { name: "Heading", style: sx({ gap: 12 }, { gap: 8 }) },
                    [
                      kicker(props.kicker),
                      text(props.title, {
                        name: "Title",
                        tag: "h2",
                        preset: "h2",
                      }),
                    ],
                  ),
                  grid(
                    {
                      name: "Stats",
                      style: sx(
                        {
                          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                          gap: 2,
                          borderRadius: 4,
                          paddingInline: 2,
                          paddingTop: 2,
                          paddingBottom: 12,
                          background: "var(--deep)",
                        },
                        { gridTemplateColumns: "repeat(1, minmax(0, 1fr))" },
                        {
                          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                          paddingBottom: 8,
                        },
                      ),
                    },
                    (props.stats ?? []).slice(0, 2).map(stat),
                  ),
                ],
              ),
              photo(props.image, "Image"),
            ],
          ),
          grid({ name: "Call-out row", style: row(sticky) }, [
            empty(),
            stack(
              {
                name: "Call-out",
                style: merge(
                  sx({
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 40,
                    textAlign: "center",
                    background: "var(--deep)",
                  }),
                  cellPad,
                  sx(
                    {},
                    { gap: 24 },
                    {
                      height: 376,
                      gap: 20,
                      paddingInline: 32,
                      paddingBlock: 64,
                    },
                  ),
                ),
              },
              [
                icon(props.icon ?? "handshake", {
                  name: "Icon",
                  size: 72,
                  style: sx({ color: "var(--muted)" }),
                }),
                stack(
                  {
                    name: "Content",
                    style: sx(
                      { alignItems: "center", gap: 28 },
                      { gap: 20 },
                      { gap: 16 },
                    ),
                  },
                  [
                    text(props.statement, {
                      name: "Statement",
                      tag: "p",
                      preset: "h3",
                      style: sx({ color: "var(--lime)" }),
                    }),
                    button(props.cta, {
                      name: "Button",
                      variant: "light",
                      style: pill,
                    }),
                  ],
                ),
              ],
            ),
          ]),
          grid(
            {
              name: "Image row",
              style: row(sx({ position: "relative" })),
            },
            [photo(props.image2, "Second image"), empty()],
          ),
        ],
      ),
    ],
  );
};
