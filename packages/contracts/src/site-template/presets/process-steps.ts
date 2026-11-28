// ProcessSteps (blocks/home/process.tsx) as primitives: a label and a 64px
// statement that fills as it scrolls, over numbered steps that stick under
// the header and stack as the page scrolls. Each step: its number, a title,
// text and a ruled checklist, and an image that zooms in from 1.2x.
// "Joined" trims the bottom padding so the next section reads as one with it.
import type { Preset } from "../build.js";
import {
  divider,
  grid,
  icon,
  image,
  kicker,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./kit.js";

type Step = {
  title?: string;
  text?: string;
  checks?: { text?: string }[];
  image?: { src?: string; alt?: string };
};
type Props = {
  kicker?: string;
  title?: string;
  steps?: Step[];
  joined?: boolean;
};

const line = () => divider({ name: "Divider", motion: { type: "line" } });

function check(item: { text?: string }, j: number) {
  return stack(
    { name: "Point", tag: "li", style: sx({ gap: 12 }, {}, { gap: 8 }) },
    [
      j > 0 && line(),
      stack(
        {
          name: "Row",
          style: sx({ flexDirection: "row", alignItems: "center", gap: 12 }),
        },
        [
          icon("check", {
            name: "Tick",
            size: 12,
            strokeWidth: 2.5,
            style: sx({ padding: 2, color: "var(--deep)" }),
          }),
          text(item.text, {
            name: "Text",
            tag: "span",
            preset: "body",
            style: sx({ color: "var(--muted)" }),
          }),
        ],
      ),
    ],
  );
}

function step(item: Step, i: number) {
  return stack(
    {
      name: `Step ${i + 1}`,
      tag: "li",
      style: sx(
        {
          display: "block",
          position: "sticky",
          top: 97,
          background: "#ffffff",
        },
        { top: 76 },
      ),
    },
    [
      line(),
      stack(
        {
          name: "Row",
          style: sx(
            {
              flexDirection: "row",
              gap: 176,
              paddingTop: 48,
              paddingBottom: 48,
            },
            { gap: 32, paddingTop: 36, paddingBottom: 36 },
            { gap: 0, paddingTop: 24, paddingBottom: 24 },
          ),
        },
        [
          text(String(i + 1), {
            name: "Number",
            tag: "span",
            preset: "step",
            style: sx({
              width: 72,
              flex: "none",
              alignSelf: "flex-end",
              color: "var(--line)",
            }),
          }),
          grid(
            {
              name: "Content",
              style: sx(
                {
                  minWidth: 0,
                  flex: "1 1 0%",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: 96,
                },
                { gap: 48 },
                { gridTemplateColumns: "repeat(1, minmax(0, 1fr))" },
              ),
            },
            [
              stack(
                {
                  name: "Copy",
                  style: sx(
                    { height: 316, justifyContent: "space-between", gap: 24 },
                    { height: 286 },
                    { height: "auto" },
                  ),
                },
                [
                  stack(
                    { name: "Text", style: sx({ gap: 16 }, {}, { gap: 12 }) },
                    [
                      text(item.title, {
                        name: "Title",
                        tag: "h3",
                        preset: "h4",
                      }),
                      text(item.text, {
                        name: "Text",
                        tag: "p",
                        preset: "body",
                        style: sx({ color: "var(--muted)" }),
                      }),
                    ],
                  ),
                  stack(
                    {
                      name: "Checklist",
                      tag: "ul",
                      style: sx({ gap: 12 }, {}, { gap: 8 }),
                    },
                    (item.checks ?? []).map(check),
                  ),
                ],
              ),
              image(item.image, {
                name: "Image",
                motion: { type: "zoom" },
                style: sx(
                  { height: 316, background: "var(--deep)" },
                  { height: 286 },
                  { height: 182 },
                ),
              }),
            ],
          ),
        ],
      ),
    ],
  );
}

export const processSteps: Preset = (raw) => {
  const props = raw as Props;
  const bottom = props.joined
    ? ([48, 32, 24] as const)
    : ([132, 96, 64] as const);
  return section(
    {
      name: "Process steps",
      style: sx(
        {
          ...wrap,
          background: "#ffffff",
          color: "var(--ink)",
          gap: 64,
          paddingTop: 132,
          paddingBottom: bottom[0],
        },
        { gap: 48, paddingTop: 96, paddingBottom: bottom[1] },
        { gap: 40, paddingTop: 64, paddingBottom: bottom[2] },
      ),
    },
    [
      grid(
        {
          name: "Heading",
          style: sx(
            { gridTemplateColumns: "472fr 109fr 779fr", alignItems: "center" },
            {
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 8,
            },
            { gap: 6 },
          ),
        },
        [
          kicker(props.kicker),
          stack({ name: "Gap", style: sx({}, { display: "none" }) }, []),
          text(props.title, {
            name: "Title",
            tag: "h2",
            preset: "h1",
            effect: "fill",
            fill: { from: "var(--fog)", to: "var(--ink)" },
            style: sx({ color: "var(--ink)" }, { maxWidth: 796 }),
          }),
        ],
      ),
      stack({ name: "Steps", tag: "ol", style: sx({ display: "block" }) }, [
        ...(props.steps ?? []).map(step),
        stack(
          {
            name: "End",
            tag: "li",
            style: sx({
              display: "block",
              position: "relative",
              background: "#ffffff",
            }),
          },
          [line()],
        ),
      ]),
    ],
  );
};
