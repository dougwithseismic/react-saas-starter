/*
 * ImageCallout (an image band in the reference's language), Testimonials
 * (its "Hear from" band of pastel cards) and LogoWall (the "Built with" grid
 * of dark tiles). ImageCallout: a rounded photo that settles into place with
 * a near-black card on its lower right.
 */
import { blockListLimits } from "@repo/contracts";
import { ChevronRight } from "lucide-react";
import { useRef } from "react";
import {
  type Tone as BrandTone,
  toneField as brandToneField,
  toneOf as brandToneOf,
  Wipe,
} from "../../kit/brand";
import {
  EImage,
  ELink,
  EText,
  type LinkValue,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import { FeatureIconView, Glyph } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { keyframe, textField, titleField, useScrollProgress } from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/* ------------------------------------------------------------------ */

export type ImageCalloutProps = {
  image?: Image;
  icons?: { icon?: string }[];
  title?: string;
  text?: string;
  cta?: Link;
};

// The reference's trust icons, in its order: pink, green, lilac, orange.
const calloutTones = [
  "var(--pink)",
  "var(--leaf)",
  "var(--lilac)",
  "var(--primary)",
  "var(--peach)",
];

/**
 * An image band: a full-width photo on 8px corners that settles from 1.2x as
 * it comes into view, with a near-black card on its lower right holding
 * pastel icon tiles, a Tanker title, a line and the orange button. On phones
 * the card sits under the photo.
 */
function ImageCalloutView({ icons = [] }: ImageCalloutProps) {
  const editing = useEditing();
  const [cta] = useBlockProp<LinkValue>("cta");
  return (
    <Block className="home-callout">
      <div className="site-wrap">
        <div className="home-callout-band">
          <div className="home-callout-media">
            <EImage path="image" reveal="zoom" className="home-callout-img" />
          </div>
          <Reveal className="home-callout-card">
            {icons.length > 0 && (
              <div className="home-callout-icons">
                {icons.slice(0, 5).map((item, i) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: icons have no ids
                    key={i}
                    className="home-callout-icon"
                    style={{ background: calloutTones[i] }}
                  >
                    <FeatureIconView name={item.icon ?? "layers"} size={24} />
                  </span>
                ))}
              </div>
            )}
            <EText
              path="title"
              as="h2"
              multiline
              className="home-callout-title t-h4"
            />
            <EText
              path="text"
              as="p"
              multiline
              className="home-callout-text t-body"
            />
            {(editing || cta?.label) && (
              <ELink path="cta" variant="accent" className="home-callout-btn" />
            )}
          </Reveal>
        </div>
      </div>
    </Block>
  );
}

export const ImageCallout = defineBlock(ImageCalloutView, {
  label: "Image call-out",
  fields: [
    { type: "image", key: "image", label: "Image" },
    {
      type: "list",
      key: "icons",
      label: "Icons",
      fields: [{ type: "icon", key: "icon", label: "Icon" }],
      make: () => ({ icon: "layers" }),
      max: 5,
    },
    titleField,
    textField(),
    { type: "link", key: "cta", label: "Button" },
  ],
});

/* ------------------------------------------------------------------ */

export type TestimonialItem = {
  quote?: string;
  question?: string;
  source?: string;
  href?: string;
  icon?: string;
  tone?: string;
};
export type TestimonialsProps = {
  title?: string;
  items?: TestimonialItem[];
  /** Kept from the earlier design; not shown. */
  tone?: string;
  text?: string;
};

// The reference's card fills, in order: sky, rose, mint, lemon, apricot.
const reviewTones: BrandTone[] = ["sky", "rose", "mint", "lemon", "apricot"];

// a-50: the row slides from 8vw to -82vw while the block's scroll progress
// runs from 18% to 78%, smoothed at 85.
const reviewFrames: [number, number][] = [
  [0.18, 8],
  [0.78, -82],
];

/**
 * Testimonials: the reference's "Hear from" band. On wide screens the block
 * is one and a half widths tall and its content sticks under the header,
 * while the row of pastel cards slides sideways with the scroll. Below 992px
 * (and with reduced motion, and in the editor) the row scrolls by itself,
 * with two round arrows under it. Each card quotes an answer, the question
 * it answers and a link to where the answer comes from.
 */
function TestimonialsView({ items = [] }: TestimonialsProps) {
  const track = useRef<HTMLDivElement | null>(null);
  const row = useRef<HTMLDivElement | null>(null);
  const block = useScrollProgress<HTMLDivElement>((progress, element) => {
    const target = row.current;
    if (!target) return;
    const width = element.offsetWidth;
    if (width < 992) {
      target.style.transform = "";
      return;
    }
    const x = (keyframe(progress, reviewFrames) * width) / 100;
    target.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
  }, 85);
  const step = (by: number) => {
    const element = track.current;
    const card = element?.querySelector<HTMLElement>(".home-review-slide");
    if (!element || !card) return;
    element.scrollBy({ left: by * card.offsetWidth, behavior: "smooth" });
  };
  return (
    <Block className="home-review">
      <div ref={block} className="home-review-block">
        <div className="home-review-sticky">
          <div className="site-wrap home-review-head">
            <Wipe>
              <EText
                path="title"
                as="h2"
                multiline
                className="home-review-title t-h2"
              />
            </Wipe>
          </div>
          <Reveal kind="fade" className="home-review-cards">
            <div ref={track} className="home-review-track">
              <div ref={row} className="home-review-row">
                {items.map((item, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: quotes have no ids
                    key={i}
                    className="home-review-slide"
                  >
                    <ReviewCard
                      index={i}
                      item={item}
                      tone={brandToneOf(
                        item.tone,
                        reviewTones[i % reviewTones.length] ?? "sky",
                      )}
                    />
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
          {items.length > 1 && (
            <div className="home-review-arrows">
              {[-1, 1].map((by) => (
                <button
                  key={by}
                  type="button"
                  aria-label={by < 0 ? "Previous" : "Next"}
                  onClick={() => step(by)}
                  className="home-review-arrow"
                >
                  <ChevronRight
                    aria-hidden="true"
                    size={20}
                    strokeWidth={2}
                    style={by < 0 ? { transform: "scaleX(-1)" } : undefined}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Block>
  );
}

function ReviewCard({
  index,
  item,
  tone,
}: {
  index: number;
  item: TestimonialItem;
  tone: BrandTone;
}) {
  const editing = useEditing();
  const base = `items.${index}`;
  const source = (
    <EText path={`${base}.source`} className="home-review-source t-body" />
  );
  return (
    <figure className="home-review-card" data-tone={tone}>
      <span aria-hidden="true" className="home-review-icon">
        <Glyph name="quote" size={48} />
      </span>
      <EText
        path={`${base}.quote`}
        as="blockquote"
        multiline
        className="home-review-text"
      />
      <figcaption className="home-review-info">
        <span aria-hidden="true" className="home-review-image">
          <FeatureIconView name={item.icon ?? "help"} size={20} />
        </span>
        <span className="home-review-details">
          <EText path={`${base}.question`} className="home-review-author" />
          {item.href && !editing ? (
            <SiteLink href={item.href} className="home-review-link">
              {source}
            </SiteLink>
          ) : (
            source
          )}
        </span>
      </figcaption>
    </figure>
  );
}

export const Testimonials = defineBlock(TestimonialsView, {
  label: "Testimonials",
  fields: [
    titleField,
    {
      type: "list",
      key: "items",
      label: "Cards",
      title: "question",
      fields: [
        textField("quote", "Answer"),
        { type: "text", key: "question", label: "Question" },
        { type: "text", key: "source", label: "Source" },
        { type: "href", key: "href", label: "Source link" },
        { type: "icon", key: "icon", label: "Icon" },
        brandToneField("tone", "Colour"),
      ],
      make: () => ({
        quote: "A short, true answer.",
        question: "A question?",
        source: "Where the answer comes from",
        href: "/docs",
        icon: "help",
        tone: "sky",
      }),
      max: blockListLimits.Testimonials.items,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type LogoItem = { name?: string; label?: string; text?: string };
export type LogoWallProps = {
  title?: string;
  note?: string;
  items?: LogoItem[];
  cta?: Link;
  joined?: boolean;
};

/**
 * LogoWall: the second half of the reference's dark band. A "• Built with"
 * label and a heading at heading 1 size, wiped in on near-black, over a grid
 * of dark tiles that grow in, each naming a tool in grey type (no logos), and
 * a last tile that links on: "Let's talk" beside a small round arrow.
 */
function LogoWallView({ items = [], joined = false }: LogoWallProps) {
  const editing = useEditing();
  const [cta] = useBlockProp<LinkValue>("cta");
  const showCta = editing || Boolean(cta?.href);
  return (
    <Block className={joined ? "home-logos home-logos-joined" : "home-logos"}>
      <div className="site-wrap">
        <Reveal className="home-logos-info">
          <EText path="note" className="home-logos-kicker site-kicker t-body" />
        </Reveal>
        <div className="home-logos-head">
          <Wipe wipe="var(--neutral)">
            <EText
              path="title"
              as="h2"
              multiline
              className="home-logos-title t-h1"
            />
          </Wipe>
        </div>
        <div className="home-logos-grid">
          {items.map((_, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: tiles have no ids
              key={i}
              kind="grow"
              className="home-logo"
            >
              <EText path={`items.${i}.name`} className="home-logo-name" />
            </Reveal>
          ))}
          {showCta && (
            <Reveal kind="grow" className="home-logo-cell">
              <SiteLink
                href={cta?.href ?? ""}
                className="home-logo home-logo-cta"
              >
                <EText
                  path="cta.label"
                  placeholder="Let's talk"
                  className="t-btn"
                />
                <span aria-hidden="true" className="home-logo-arrow">
                  <Glyph name="arrowUpRight" size={12} />
                </span>
              </SiteLink>
            </Reveal>
          )}
        </div>
      </div>
    </Block>
  );
}

export const LogoWall = defineBlock(LogoWallView, {
  label: "Logo wall",
  fields: [
    { type: "text", key: "note", label: "Label" },
    titleField,
    {
      type: "list",
      key: "items",
      label: "Tiles",
      title: "name",
      fields: [{ type: "text", key: "name", label: "Name" }],
      make: () => ({ name: "Tool" }),
      max: blockListLimits.LogoWall.items,
    },
    { type: "link", key: "cta", label: "Last tile" },
    { type: "toggle", key: "joined", label: "Join the section above" },
  ],
});
