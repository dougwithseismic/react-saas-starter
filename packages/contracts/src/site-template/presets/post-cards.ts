// PostCards (blocks/home/contact.tsx) as primitives: a 64px heading beside
// a dark pill, over three post cards (a fourth shows only in the two-column
// tablet grid). Each card is a link: an image that zooms in from 1.2x with
// its date and tags on it, then a title and a line of text.
import type { StyleMap } from "../../layout.js";
import type { Preset } from "../build.js";
import {
  button,
  grid,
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

type Post = {
  image?: { src?: string; alt?: string };
  date?: string;
  tags?: string;
  title?: string;
  text?: string;
  href?: string;
};
type Props = {
  title?: string;
  cta?: { label?: string; href?: string };
  posts?: Post[];
};

/** The home sections' pill: 44px tall with 13/20 padding on phones. */
const pill = sx({}, {}, { height: 44, paddingBlock: 13, paddingInline: 20 });

const tag = (value: string | undefined, name: string, colors: StyleMap) =>
  text(value, {
    name,
    tag: "span",
    preset: "tag",
    style: sx({
      borderRadius: 1,
      paddingInline: 6,
      paddingBlock: 4,
      ...colors,
    }),
  });

function card(post: Post, i: number, tabletOnly: boolean) {
  return stack(
    {
      name: "Post",
      href: post.href ?? "",
      motion: reveal((i % 3) * 0.1),
      style: merge(
        sx({ gap: 20 }),
        tabletOnly
          ? sx({ display: "none" }, { display: "flex" }, { display: "none" })
          : undefined,
      ),
    },
    [
      stack(
        {
          name: "Media",
          style: sx(
            {
              display: "block",
              position: "relative",
              height: 256,
              overflow: "hidden",
            },
            {},
            { height: 230 },
          ),
        },
        [
          image(post.image, {
            name: "Image",
            motion: { type: "zoom" },
            hoverZoom: true,
            style: sx({ width: "100%", height: "100%" }),
          }),
          stack(
            {
              name: "Tags",
              style: sx({
                position: "absolute",
                bottom: 8,
                left: 8,
                flexDirection: "row",
                gap: 6,
              }),
            },
            [
              tag(post.date, "Date", {
                background: "#ffffff",
                color: "var(--ink)",
              }),
              tag(post.tags, "Tags", {
                background: "var(--ink-2)",
                color: "var(--lime)",
              }),
            ],
          ),
        ],
      ),
      stack({ name: "Body", style: sx({ gap: 12 }) }, [
        text(post.title, {
          name: "Title",
          tag: "h3",
          preset: "h4",
          style: sx({ maxWidth: 410, color: "var(--ink-2)" }),
        }),
        text(post.text, {
          name: "Text",
          tag: "p",
          preset: "body",
          style: sx({ maxWidth: 389, color: "var(--muted)" }),
        }),
      ]),
    ],
  );
}

export const postCards: Preset = (raw) => {
  const props = raw as Props;
  const posts = props.posts ?? [];
  return section(
    {
      name: "Post cards",
      style: merge(
        sx(
          { ...wrap, background: "#ffffff", color: "var(--ink)", gap: 48 },
          { gap: 36 },
          { gap: 28 },
        ),
        padY,
      ),
    },
    [
      stack(
        {
          name: "Heading",
          style: sx(
            {
              flexDirection: "row",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: 32,
            },
            {},
            { flexDirection: "column", alignItems: "flex-start", gap: 16 },
          ),
        },
        [
          text(props.title, {
            name: "Title",
            tag: "h2",
            preset: "h1",
            style: sx({ maxWidth: 680, lineHeight: 1.1 }, { maxWidth: 608 }),
          }),
          stack(
            {
              name: "Actions",
              style: sx(
                { display: "block", flex: "none", paddingBottom: 13 },
                {},
                { paddingBottom: 0 },
              ),
            },
            [
              button(props.cta, {
                name: "Button",
                variant: "dark",
                style: pill,
              }),
            ],
          ),
        ],
      ),
      grid(
        {
          name: "Posts",
          style: sx(
            {
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              columnGap: 32,
              rowGap: 48,
            },
            { gridTemplateColumns: "repeat(2, minmax(0, 1fr))", columnGap: 28 },
            { gridTemplateColumns: "repeat(1, minmax(0, 1fr))", rowGap: 60 },
          ),
        },
        posts.map((post, i) => card(post, i, posts.length === 4 && i === 3)),
      ),
    ],
  );
};
