// NotFound (blocks/pages/legal.tsx) as primitives: a centred heading, a line
// and a button in the middle of the screen.
import type { Preset } from "../build.js";
import { appear, button, section, stack, sx, text, wrap } from "./kit.js";

type Props = {
  title?: string;
  text?: string;
  cta?: { label?: string; href?: string };
};

export const notFound: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Not found",
      style: sx({ display: "block", background: "#ffffff" }),
    },
    [
      stack(
        {
          name: "Content",
          style: sx(
            {
              ...wrap,
              height: 802,
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
            },
            {},
            { height: 820 },
          ),
        },
        [
          text(props.title, {
            name: "Title",
            tag: "h1",
            preset: "hero",
            motion: appear(0.1, 24),
            style: sx({ maxWidth: 688 }, { maxWidth: 668 }, { maxWidth: 286 }),
          }),
          text(props.text, {
            name: "Text",
            tag: "p",
            preset: "lg",
            motion: appear(0.2, 16),
            style: sx(
              { marginTop: 24, maxWidth: 688, color: "var(--ink)" },
              {},
              { maxWidth: 286, fontSize: 16 },
            ),
          }),
          stack(
            {
              name: "Actions",
              motion: appear(0.3, 16),
              style: sx({ display: "block", marginTop: 24 }),
            },
            [button(props.cta, { variant: "dark" })],
          ),
        ],
      ),
    ],
  );
};
