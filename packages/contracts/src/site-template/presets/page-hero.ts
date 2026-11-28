// The inner pages' hero (blocks/pages/hero.tsx) as primitives: a band whose
// background image settles from 1.2x under a teal shade, the title, a faint
// rule that draws in, and a row of label, intro and note or button.
import type { Preset } from "../build.js";
import {
  appear,
  button,
  divider,
  merge,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";

type Props = {
  variant?: "story" | "split" | "kicker" | "center" | "plain";
  compact?: boolean;
  image?: { src?: string; alt?: string };
  kicker?: string;
  title?: string;
  label?: string;
  text?: string;
  note?: string;
  cta?: { label?: string; href?: string };
};

const FAINT = "rgba(219, 223, 223, 0.25)";
const teal = (alpha: number) => `rgba(0, 28, 33, ${alpha})`;
// The reference's 25% teal over the image, and a shade under the text.
const flat = `linear-gradient(${teal(0.25)}, ${teal(0.25)})`;
const shade = `linear-gradient(0deg, ${teal(0.7)} 0%, ${teal(0.35)} 45%, ${teal(0)} 75%)`;

const band = (overlay: string, extra: ReturnType<typeof sx>) =>
  merge(
    sx({
      background: "var(--deep)",
      color: "#ffffff",
      overflow: "hidden",
      overlay,
    }),
    extra,
  );

const rule = (styles: ReturnType<typeof sx>) =>
  divider({
    vertical: true,
    name: "Divider",
    style: merge(sx({ marginTop: 2, background: FAINT }), styles),
  });

export const pageHero: Preset = (raw) => {
  const props = raw as Props;
  const variant = props.variant ?? "story";

  if (variant === "plain")
    return section(
      {
        name: "Page hero",
        style: sx(
          { background: "#ffffff", color: "var(--ink)", display: "block" },
          {},
          {},
        ),
      },
      [
        stack(
          {
            name: "Content",
            style: sx(
              { ...wrap, paddingTop: 96, paddingBottom: 96, display: "block" },
              { paddingTop: 54, paddingBottom: 72 },
              { paddingTop: 48, paddingBottom: 48 },
            ),
          },
          [
            text(props.title, {
              name: "Title",
              tag: "h1",
              preset: "hero",
              motion: appear(0.2),
            }),
          ],
        ),
      ],
    );

  if (variant === "center")
    return section(
      {
        name: "Page hero",
        image: props.image,
        imageMotion: "appear-zoom",
        imageEager: true,
        style: band(`${flat}, ${flat}`, sx()),
      },
      [
        stack(
          {
            name: "Content",
            style: sx(
              {
                ...wrap,
                height: props.compact ? 540 : 576,
                paddingTop: 98,
                alignItems: "center",
                justifyContent: "center",
              },
              {},
              { paddingTop: 80 },
            ),
          },
          [
            text(props.title, {
              name: "Title",
              tag: "h1",
              preset: "hero",
              motion: appear(0.4),
              style: sx(
                { maxWidth: 760, textAlign: "center" },
                { maxWidth: 560 },
              ),
            }),
          ],
        ),
      ],
    );

  const tall = variant === "kicker";
  const fog = { color: "var(--fog)" };
  const intro = (styles: ReturnType<typeof sx>) =>
    text(props.text, {
      name: "Intro",
      tag: "p",
      preset: "lg",
      motion: appear(0.4, 20),
      style: merge(sx(fog, {}, { fontSize: 16 }), styles),
    });

  const row =
    variant === "story"
      ? [
          text(props.label, {
            name: "Label",
            tag: "p",
            preset: "sm",
            motion: appear(0.4, 20),
            style: sx(
              {
                width: 105,
                flex: "none",
                paddingTop: 33,
                textTransform: "uppercase",
                letterSpacing: "-0.01em",
              },
              { display: "none" },
            ),
          }),
          rule(sx({}, { display: "none" })),
          intro(
            sx(
              { width: 580, maxWidth: "100%", paddingTop: 33, paddingLeft: 32 },
              { width: "100%", paddingTop: 24, paddingLeft: 0 },
              { paddingTop: 20 },
            ),
          ),
        ]
      : [
          stack(
            {
              name: "Row",
              style: sx(
                {
                  flexDirection: "row",
                  width: "100%",
                  alignItems: "stretch",
                },
                {},
                tall ? { flexDirection: "column" } : {},
              ),
            },
            [
              stack(
                {
                  name: "Intro column",
                  style: sx(
                    {
                      display: "block",
                      width: 580,
                      flex: "none",
                      paddingTop: 33,
                      paddingRight: 32,
                    },
                    {
                      width: "auto",
                      flex: "1 1 0%",
                      paddingTop: 24,
                      paddingRight: 0,
                    },
                    { paddingTop: 20 },
                  ),
                },
                [
                  intro(
                    sx(
                      { maxWidth: 548 },
                      variant === "split"
                        ? { maxWidth: "none" }
                        : tall
                          ? { maxWidth: 452 }
                          : {},
                      { maxWidth: "none" },
                    ),
                  ),
                ],
              ),
              rule(sx({}, { display: "none" })),
              variant === "split"
                ? text(props.note, {
                    name: "Note",
                    tag: "p",
                    preset: "sm",
                    motion: appear(0.4, 20),
                    style: sx(
                      {
                        flex: "1 1 0%",
                        paddingTop: 33,
                        paddingLeft: 32,
                        textAlign: "right",
                        letterSpacing: "-0.01em",
                      },
                      { display: "none" },
                    ),
                  })
                : stack(
                    {
                      name: "Actions",
                      motion: appear(0.4, 20),
                      style: sx(
                        {
                          flexDirection: "row",
                          flex: "1 1 0%",
                          alignItems: "flex-end",
                          justifyContent: "flex-end",
                          paddingLeft: 32,
                        },
                        { paddingLeft: 24 },
                        {
                          justifyContent: "flex-start",
                          paddingTop: 32,
                          paddingLeft: 0,
                        },
                      ),
                    },
                    [
                      button(props.cta, {
                        variant: "light",
                        style: sx({}, {}, { height: 44, paddingBlock: 13 }),
                      }),
                    ],
                  ),
            ],
          ),
        ];

  return section(
    {
      name: "Page hero",
      image: props.image,
      imageMotion: "appear-zoom",
      imageEager: true,
      style: band(
        `${shade}, ${flat}`,
        sx(
          {
            height: tall ? 900 : 720,
            paddingTop: 120,
            justifyContent: "flex-end",
          },
          tall ? {} : { height: 540 },
          tall ? {} : { height: 630 },
        ),
      ),
    },
    [
      stack({ name: "Heading", style: sx({ ...wrap, display: "block" }) }, [
        tall &&
          text(props.kicker, {
            name: "Label",
            tag: "p",
            preset: "kicker",
            placeholder: "Label",
            motion: appear(0.2, 20),
            style: sx({ color: "var(--lime)", marginBottom: 12 }),
          }),
        text(props.title, {
          name: "Title",
          tag: "h1",
          preset: "hero",
          motion: appear(0.2),
          style: sx({ maxWidth: 724 }, { maxWidth: 592 }),
        }),
      ]),
      stack(
        {
          name: "Rule",
          motion: appear(0.3, 0),
          style: sx({ marginTop: 96 }, { marginTop: 57 }, { marginTop: 41 }),
        },
        [
          divider({
            motion: { type: "line" },
            style: sx({ background: FAINT }),
          }),
        ],
      ),
      stack(
        {
          name: "Intro row",
          style: sx(
            {
              ...wrap,
              flexDirection: "row",
              alignItems: "stretch",
              paddingBottom: 40,
            },
            { paddingBottom: 32 },
            { paddingBottom: 20 },
          ),
        },
        row,
      ),
    ],
  );
};
