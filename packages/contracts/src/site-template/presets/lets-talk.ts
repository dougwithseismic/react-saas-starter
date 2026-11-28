// LetsTalk (blocks/home/contact.tsx) as primitives: a band as tall as the
// window whose image zooms in from 1.2x under two teal shades, the 144px
// title settling from twice its size, and a light pill below it.
import type { Preset } from "../build.js";
import { button, section, sx, text } from "./kit.js";

type Props = {
  image?: { src?: string; alt?: string };
  title?: string;
  cta?: { label?: string; href?: string };
};

// The block's two shades, top one first: a fade to teal over the lower half,
// and a 35% wash that is already full at 41% of the height.
const shade =
  "linear-gradient(rgba(0, 28, 33, 0) 45%, #001c21 100%), linear-gradient(rgba(0, 28, 33, 0) 0%, rgba(0, 28, 33, 0.35) 41.27%)";

export const letsTalk: Preset = (raw) => {
  const props = raw as Props;
  return section(
    {
      name: "Let's talk",
      image: props.image,
      imageMotion: "zoom",
      style: sx(
        {
          background: "var(--deep)",
          color: "#ffffff",
          overflow: "hidden",
          overlay: shade,
          height: "100svh",
          minHeight: 420,
          alignItems: "center",
          justifyContent: "center",
          gap: 32,
          paddingInline: 20,
        },
        { height: "80svh" },
        { height: "70svh" },
      ),
    },
    [
      text(props.title, {
        name: "Title",
        tag: "h2",
        preset: "display",
        motion: { type: "zoom-out" },
        style: sx({ whiteSpace: "nowrap", textAlign: "center" }),
      }),
      button(props.cta, {
        name: "Button",
        variant: "light",
        style: sx({}, {}, { height: 44, paddingBlock: 13, paddingInline: 20 }),
      }),
    ],
  );
};
