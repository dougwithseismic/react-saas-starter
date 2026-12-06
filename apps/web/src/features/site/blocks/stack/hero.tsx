/*
 * The photo hero: the first screen of the Operator Stack look. Landscape
 * photographs cross-fade behind a shade, the title and its line sit at the
 * bottom left in white with two buttons, a small card at the bottom right
 * links to the demos, and the stack's logos run along the foot of the
 * screen. The header lies over it, clear until the page scrolls (nav.css).
 *
 * The card can name a clip (the montage, PRD 91): once it's published the
 * card opens it full screen with sound instead of following its link.
 */
import { clipOptions } from "@repo/contracts";
import { useEffect, useState } from "react";
import {
  EImage,
  ELink,
  EText,
  type ImageValue,
  type LinkValue,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import { useClipDialog, useDemoClip } from "../../kit/feature-clip";
import type { Field } from "../../kit/fields";
import { prefersReducedMotion, useStill } from "../../kit/motion";
import { Block, defineBlock } from "../../kit/ui";
import { linkField, stackMarks } from "./shared";

type Slide = { image?: ImageValue; small?: string };

export type PhotoHeroProps = {
  title?: string;
  text?: string;
  primary?: LinkValue;
  secondary?: LinkValue;
  slides?: Slide[];
  film?: LinkValue;
  filmImage?: ImageValue;
  /** The clip the card opens once it's published. */
  demo?: string;
  stackLabel?: string;
  stack?: { name?: string }[];
};

/**
 * A slide's smaller copy for narrow screens, while it is still the copy of
 * the picture shown: a picture swapped in the Style panel has none.
 */
const smallOf = (slide: Slide) => {
  const src = slide.image?.src ?? "";
  return slide.small && src && slide.small.startsWith(src.replace(/\.\w+$/, ""))
    ? slide.small
    : undefined;
};

/** The pictures, cross-fading every 3.5s on the published page. */
function Slides({ slides }: { slides: Slide[] }) {
  const editing = useEditing();
  const still = useStill();
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (editing || still || prefersReducedMotion() || slides.length < 2) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setActive((index) => (index + 1) % slides.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [editing, still, slides.length]);
  return (
    <div className="os-hero-bg" aria-hidden="true">
      {slides.map((slide, index) => {
        const src = slide.image?.src;
        if (!src) return null;
        const small = smallOf(slide);
        return (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: slides sit by position
            key={index}
            className={
              index === active % slides.length
                ? "os-hero-slide is-active"
                : "os-hero-slide"
            }
          >
            <img
              src={src}
              srcSet={small ? `${small} 1200w, ${src} 2400w` : undefined}
              sizes={small ? "100vw" : undefined}
              alt=""
              width={2400}
              height={1350}
              loading={index === 0 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : "auto"}
            />
          </div>
        );
      })}
    </div>
  );
}

function StackSet({
  stack,
  hidden = false,
}: {
  stack: { name?: string }[];
  hidden?: boolean;
}) {
  return (
    <ul className="os-strip-set" aria-hidden={hidden || undefined}>
      {stack.map((item, i) => {
        const mark = stackMarks[item.name ?? ""];
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: logos sit by position
          <li key={i}>
            {mark && (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                <path d={mark.path} />
              </svg>
            )}
            {item.name}
          </li>
        );
      })}
    </ul>
  );
}

/** The card at the bottom right: its clip once published, else its link. */
function FilmCard() {
  const editing = useEditing();
  const [film] = useBlockProp<LinkValue>("film");
  const [demo] = useBlockProp<string>("demo");
  const key = demo && demo !== "__none" ? demo : "";
  const clip = useDemoClip(key || undefined);
  const { dialog, triggerProps } = useClipDialog(key, film?.label ?? "");
  if (!film?.label) return null;
  const face = (
    <>
      <EImage
        path="filmImage"
        className="os-film-card-media"
        style={{ position: "relative" }}
      />
      <EText path="film.label" className="os-film-card-label" />
    </>
  );
  if (key && clip.published && !editing)
    return (
      <>
        <button type="button" className="os-film-card" {...triggerProps}>
          {face}
        </button>
        {dialog}
      </>
    );
  return (
    <SiteLink className="os-film-card" href={film.href ?? ""}>
      {face}
    </SiteLink>
  );
}

function PhotoHeroView({ slides = [], stack = [] }: PhotoHeroProps) {
  return (
    <Block className="os os-fold">
      <div className="os-hero">
        <Slides slides={slides} />
        <div className="os-hero-shade" aria-hidden="true" />
        <div className="os-shell os-hero-inner">
          <header className="os-hero-copy">
            <EText path="title" as="h1" multiline placeholder="Headline" />
            <EText path="text" as="p" multiline className="os-hero-desc" />
            <div className="os-hero-foot">
              <div className="os-buttons">
                <ELink path="primary" variant="accent" />
                <ELink path="secondary" variant="outline-light" />
              </div>
            </div>
          </header>
          <FilmCard />
        </div>
      </div>
      {stack.length > 0 && (
        <div className="os-shell os-strip-shell">
          <div className="os-strip">
            <EText path="stackLabel" as="p" />
            <div className="os-strip-marquee">
              <div className="os-strip-track">
                <StackSet stack={stack} />
                <StackSet stack={stack} hidden />
              </div>
            </div>
          </div>
        </div>
      )}
    </Block>
  );
}

const fields: Field[] = [
  { type: "text", key: "title", label: "Headline", multiline: true },
  { type: "text", key: "text", label: "Line under it", multiline: true },
  linkField("primary", "Main button"),
  linkField("secondary", "Second button"),
  {
    type: "list",
    key: "slides",
    label: "Pictures",
    title: "image.alt",
    fields: [{ type: "image", key: "image", label: "Picture" }],
    make: () => ({ image: { src: "/site/hero.webp", alt: "" } }),
    max: 6,
  },
  linkField("film", "Card link"),
  { type: "image", key: "filmImage", label: "Card picture" },
  {
    type: "choice",
    key: "demo",
    label: "Card clip",
    options: clipOptions,
  },
  { type: "text", key: "stackLabel", label: "Logos label" },
  {
    type: "list",
    key: "stack",
    label: "Logos",
    title: "name",
    fields: [
      {
        type: "choice",
        key: "name",
        label: "Logo",
        options: Object.keys(stackMarks).map((name) => [name, name]),
      },
    ],
    make: () => ({ name: "React" }),
    max: 10,
  },
];

export const PhotoHero = defineBlock(PhotoHeroView, {
  label: "Photo hero",
  fields,
});
