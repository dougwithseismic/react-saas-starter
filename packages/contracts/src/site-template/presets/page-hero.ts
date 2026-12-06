// The inner pages' hero (blocks/pages/hero.tsx) as primitives: a white band
// with a soft yellow and blue glow under the floating header, an optional
// breadcrumb, the title in the hero size in ink (the project's mark after
// its last line when asked for), a grey intro and up to two buttons, all
// centred. The content grows in from 0.75 over 1s on first
// paint. Sizes that step at the reference's 991 / 767 / 479 come from
// blocks/pages/pages.css (--pages-hero-*).
import type { Preset } from "../build.js";
import { button, merge, section, stack, sx, text, wrap } from "./kit.js";

type Link = { label?: string; href?: string };
type Props = {
  /** Links back up the site; the last one without a link is this page. */
  crumbs?: Link[];
  /** A line break in the title starts the second line. */
  title?: string;
  text?: string;
  cta?: Link;
  cta2?: Link;
  /** The project's mark after the title (off unless set). */
  badge?: boolean;
  /** A photo behind the band, under a near-black shade (imported pages):
   *  the words then read white. */
  image?: { src?: string; alt?: string };
  /** A short line over the title when there are no crumbs. */
  kicker?: string;
  // Older heroes (variant, label, note, compact) keep their props; the band
  // draws them with the same design.
};

/** The project's mark: an ink disc with a white square at its centre. */
const badge = () =>
  stack(
    {
      name: "Badge",
      style: sx({
        display: "inline-block",
        position: "relative",
        width: "var(--pages-hero-badge)",
        height: "var(--pages-hero-badge)",
        marginLeft: "0.3em",
        borderRadius: "50%",
        background: "var(--neutral)",
      }),
    },
    [
      stack(
        {
          name: "Mark",
          style: sx({
            display: "block",
            width: "33.333%",
            height: "33.333%",
            marginTop: "33.333%",
            marginInline: "auto",
            background: "#ffffff",
          }),
        },
        [],
      ),
    ],
  );

const crumbRow = (crumbs: Link[], dark: boolean) =>
  stack(
    {
      name: "Breadcrumb",
      tag: "nav",
      style: sx({
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
      }),
    },
    crumbs.flatMap((crumb, index) => {
      const last = index === crumbs.length - 1;
      const label = text(crumb.label, {
        name: last ? "Current page" : "Crumb",
        tag: "span",
        preset: "lg",
        style: sx({
          color: last
            ? dark
              ? "var(--light-text)"
              : "var(--neutral)"
            : "var(--grey)",
        }),
      });
      const item =
        crumb.href && !last
          ? stack(
              {
                name: "Crumb link",
                href: crumb.href,
                style: sx({ display: "block" }),
              },
              [label],
            )
          : label;
      return index === 0
        ? [item]
        : [
            stack(
              {
                name: "Dot",
                style: sx({
                  width: 4,
                  height: 4,
                  borderRadius: 8,
                  background: dark ? "var(--light-text)" : "var(--grey)",
                }),
              },
              [],
            ),
            item,
          ];
    }),
  );

const heroButton = (
  link: Link | undefined,
  variant: "accent" | "outline-light" | "outline-dark",
  name: string,
) =>
  link?.label && link.href
    ? button(link, {
        name,
        variant,
        style: sx({
          padding: "var(--pages-btn-pad)",
          width: "var(--pages-hero-actions-width)",
        }),
      })
    : null;

export const pageHero: Preset = (raw) => {
  const props = raw as Props;
  const crumbs = (props.crumbs ?? []).filter((crumb) => crumb.label);
  // An older hero's kicker reads as the one crumb it would have had.
  if (crumbs.length === 0 && props.kicker) crumbs.push({ label: props.kicker });
  const photo = props.image?.src ? props.image : undefined;
  // Over a photo the words stay white; on the light band they're ink.
  const dark = Boolean(photo);
  const ink = dark ? "var(--off-white)" : "var(--neutral)";
  const actions = [
    heroButton(props.cta, "accent", "Button"),
    heroButton(
      props.cta2,
      dark ? "outline-light" : "outline-dark",
      "Second button",
    ),
  ].filter(Boolean);
  return section(
    {
      name: "Page hero",
      image: photo,
      imageMotion: photo ? "appear-zoom" : undefined,
      imageEager: photo ? true : undefined,
      style: merge(
        sx({
          ...(photo && { overlay: "#111111cc" }),
          ...wrap,
          paddingTop: "calc(var(--nav-space) + var(--pages-hero-pad-top))",
          paddingBottom: "var(--pages-hero-pad-bottom)",
          background: "var(--pages-hero-bg)",
          color: ink,
          textAlign: "center",
          overflow: "hidden",
        }),
      ),
    },
    [
      stack(
        {
          name: "Content",
          motion: { type: "appear-grow" },
          style: sx({ alignItems: "center", width: "100%" }),
        },
        [
          crumbs.length > 0 && crumbRow(crumbs, dark),
          stack(
            {
              name: "Title",
              style: sx({
                display: "block",
                width: "100%",
                marginTop: "var(--pages-hero-title-gap)",
                lineHeight: 0,
              }),
            },
            [
              text(props.title, {
                name: "Title",
                tag: "h1",
                preset: "hero",
                style: sx({
                  display: "inline",
                  whiteSpace: "pre-line",
                  color: ink,
                }),
              }),
              props.badge === true && badge(),
            ],
          ),
          text(props.text, {
            name: "Intro",
            tag: "p",
            preset: "lg",
            style: sx({
              maxWidth: 730,
              marginTop: "var(--pages-hero-text-gap)",
              color: dark ? "var(--light-text)" : "var(--grey)",
            }),
          }),
          actions.length > 0 &&
            stack(
              {
                name: "Buttons",
                style: sx({
                  flexDirection: "var(--pages-hero-actions-dir)",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "var(--pages-hero-actions-spacing)",
                  width: "var(--pages-hero-actions-width)",
                  marginTop: "var(--pages-hero-actions-gap)",
                }),
              },
              actions,
            ),
        ],
      ),
    ],
  );
};
