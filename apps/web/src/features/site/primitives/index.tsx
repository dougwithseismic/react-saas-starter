/*
 * The layout primitives pages are built from (PRD 23): Section, Stack and
 * Grid hold other layers; Text, Heading, Button, Image, Icon, Divider and
 * Spacer don't (PRD 79's embeds, tabs, accordion and slideshow live in
 * embeds.tsx and interactive.tsx). Each renders the same in the editor and
 * for visitors. A
 * layer's look is its `style` (desktop, tablet, phone and hover buckets),
 * compiled to one class; its motion is a prop. Style panels are attached by
 * the editors (features/editor/panels.tsx), so visitors never download them.
 */
import { Element, type UserComponent } from "@craftjs/core";
import {
  hasOverlay,
  hiddenNote,
  isSafeUrl,
  isTextStyleId,
  type Motion,
  type NavMode,
  overlayAnchorRule,
  overlayTeaserSlot,
  type PageContent,
  primitiveTags,
  type StyleMap,
  type Styles,
  textStyleClass,
} from "@repo/contracts";
import { Check } from "lucide-react";
import {
  type CSSProperties,
  type ElementType,
  type ReactNode,
  useContext,
} from "react";
import { TermPlanProvider } from "../../glossary/page-plan";
import {
  EText,
  RollLabel,
  SiteLink,
  useBlockProp,
  useBlockRoot,
  useBoundValue,
  useEditing,
  useFieldWords,
  useInViewRef,
  useSite,
} from "../kit/editable";
import {
  ButtonArrow,
  FeatureIconView,
  featureIcons,
  Glyph,
} from "../kit/glyph";
import { type GlyphName, glyphs } from "../kit/glyph-data";
import { useMediaImage } from "../kit/media";
import { prefersReducedMotion, useStill } from "../kit/motion";
import { mergeRefs } from "../kit/refs";
import { HtmlEmbed, MapEmbed, VideoEmbed } from "./embeds";
import { Accordion, Item, Slideshow, Tabs } from "./interactive";
import { cx, EmptyHint, useEmptyInEditor, useMotion } from "./layer";
import { InsideLink, LightboxTrigger } from "./lightbox";
import { useStyleClass } from "./style";
import "./primitives.css";

type Props = Record<string, unknown>;

function tagFor(name: keyof typeof primitiveTags, tag: unknown): ElementType {
  const allowed: readonly string[] = primitiveTags[name];
  return (
    typeof tag === "string" && allowed.includes(tag) ? tag : allowed[0]
  ) as ElementType;
}

/* The page ---------------------------------------------------------- */

/**
 * The page's root as a visitor sees it: its colours, the site template's
 * styles (kit/site.css), and a height that keeps a short page's footer at
 * the bottom. A page on white already has the header's spacer above it.
 */
export function pageRoot({
  background = "#ffffff",
  color = "#111111",
  nav,
  part,
  editing = false,
  screen = false,
  overlay = false,
}: {
  background?: string;
  color?: string;
  nav: NavMode;
  part: boolean;
  editing?: boolean;
  /** A form's screen: no container or height of its own. */
  screen?: boolean;
  /**
   * An overlay's content: the overlay's own box is its container, the
   * frame (or the screen, for full screen; overlays.css).
   */
  overlay?: boolean;
}) {
  return {
    className: screen
      ? "w-full"
      : overlay
        ? "site w-full"
        : "site @container/page w-full",
    style: {
      background,
      color,
      minHeight: screen
        ? editing
          ? 160
          : undefined
        : part
          ? undefined
          : editing
            ? 760
            : // A preview's screen (Admin → Design draws pages in its own
              // page) where it sets one; the browser's otherwise.
              nav === "transparent"
              ? "var(--site-screen, 100dvh)"
              : "calc(var(--site-screen, 100dvh) - 98px)",
    },
  };
}

/**
 * A component's main drawn on its own (PRD 78): at the width it had where
 * it was made, else its own up to 640px; never wider than the page.
 */
export const mainBox = (width?: number): CSSProperties =>
  width
    ? { width: `min(100%, ${width}px)` }
    : { width: "fit-content", maxWidth: "min(100%, 640px)" };

// The page itself. Its width is the container the blocks size against.
export const Page: UserComponent<{
  background?: string;
  color?: string;
  nav?: NavMode;
  children?: ReactNode;
}> = ({ background, color, children }) => {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const still = useStill();
  const empty = useEmptyInEditor();
  const { part, nav, screen, overlay, teaser, main } = useSite();
  // The editor's Teaser screen (PRD 88, part C): the teaser canvas alone,
  // made with a starting tab the first time. The site draws it on its own
  // (overlayTeaserContent), never inside the overlay.
  if (teaser)
    return (
      <div
        ref={connect}
        data-block="page"
        data-editor={enabled || undefined}
        className="site w-full"
        style={{ color, background: "transparent" }}
      >
        <Element
          id={overlayTeaserSlot}
          is={Stack}
          canvas
          custom={{ displayName: "Teaser" }}
          style={teaserStyle}
        >
          <Element
            is={Text}
            text="Open the offer"
            style={{
              desktop: {
                fontSize: 14,
                fontWeight: 550,
                whiteSpace: "pre-wrap",
              },
            }}
          />
        </Element>
      </div>
    );
  return (
    <div
      ref={connect}
      data-block="page"
      data-editor={enabled || undefined}
      data-motion={
        !enabled && !still && !prefersReducedMotion() ? "on" : undefined
      }
      {...pageRoot({
        background,
        color,
        nav,
        part,
        editing: enabled,
        screen: Boolean(screen),
        overlay,
      })}
    >
      {/* Glossary term links in the page's own text (PRD 96). */}
      <TermPlanProvider active={!part && !screen && !overlay}>
        {main ? (
          <div className="mx-auto py-10" style={mainBox(main.width)}>
            {children}
          </div>
        ) : (
          children
        )}
      </TermPlanProvider>
      {empty && (
        <EmptyHint>
          {screen
            ? "This screen is empty. Add a heading, text or any block from Insert."
            : overlay
              ? "This overlay is empty. Add a heading, text, a form or any block from Insert."
              : "This page is empty. Drag a section here from Insert, or click one to add it."}
        </EmptyHint>
      )}
    </div>
  );
};
/** A new teaser's tab: a dark pill, ringed so it shows on a dark page. */
const teaserStyle: Styles = {
  desktop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 16,
    paddingRight: 16,
    borderRadius: 999,
    background: "#111111",
    color: "#ffffff",
    boxShadow: "0 0 0 1px #ffffff2e, 0 6px 20px #00000033",
  },
};
Page.craft = {
  displayName: "Page",
  props: { background: "#ffffff", color: "#111111", nav: "light" },
  rules: { canDrag: () => false },
};

/* Containers -------------------------------------------------------- */

/**
 * A layer's anchor id as its element's id, when it's a usable one: a link
 * to #it scrolls there, and an overlay can open on seeing or clicking it
 * (PRD 88, part B).
 */
const anchorId = (anchor: string | undefined) =>
  anchor && overlayAnchorRule.test(anchor.trim()) ? anchor.trim() : undefined;

export type BoxProps = {
  tag?: string;
  style?: Styles;
  motion?: Motion;
  /** The whole box links here (a card). */
  href?: string;
  /** Its element's id ("pricing"), for links to #pricing and overlays. */
  anchor?: string;
  /** A cover image behind the content. */
  image?: { src?: string; alt?: string };
  imageMotion?: "appear-zoom" | "zoom";
  imageEager?: boolean;
  children?: ReactNode;
};

function BoxImage({
  image,
  motion,
  eager,
}: {
  image: { src?: string; alt?: string };
  motion?: "appear-zoom" | "zoom";
  eager?: boolean;
}) {
  const enabled = useEditing();
  const ref = useInViewRef<HTMLImageElement>(motion === "zoom" && !enabled);
  // A background bound to a field (PRD 155): the event's cover.
  const picture = useBoundValue(image.src);
  const alt = useFieldWords(image.alt ?? "").text;
  const src = picture.value && isSafeUrl(picture.value) ? picture.value : "";
  const attributes = useMediaImage(src, alt, {
    eager,
    // A background fills a box whose size doesn't depend on it, so a lazy one
    // can let the browser pick by its laid-out width (`auto`). Anywhere else
    // `auto` is unsafe: it sizes the image 300 × 150 until it loads.
    sizes: eager ? "100vw" : "auto, 100vw",
  });
  if (!src) return null;
  return (
    <div
      aria-hidden={alt ? undefined : true}
      className={cx(
        "lp-bg",
        motion === "appear-zoom" && "site-appear site-appear-zoom",
      )}
    >
      <img
        ref={ref}
        {...attributes}
        alt={alt}
        data-reveal={motion === "zoom" ? "zoom" : undefined}
      />
    </div>
  );
}

function Box({
  kind,
  tag,
  style,
  motion,
  href,
  anchor,
  image,
  imageMotion,
  imageEager,
  children,
}: BoxProps & { kind: "Section" | "Stack" | "Grid" }) {
  const connect = useBlockRoot<HTMLElement>();
  const empty = useEmptyInEditor();
  const className = useStyleClass(style);
  const move = useMotion(motion, kind.toLowerCase());
  // A link bound to a field (the event's page, its map) (PRD 155).
  const link = useBoundValue(href);
  const layered = Boolean(image?.src) || hasOverlay(style);
  const classes = cx(
    "lp-box",
    `lp-${kind.toLowerCase()}`,
    layered && "lp-layered",
    href !== undefined && "lp-link",
    className,
    move.className,
  );
  const content = (
    <>
      {image && (
        <BoxImage image={image} motion={imageMotion} eager={imageEager} />
      )}
      {children}
      {empty && (
        <EmptyHint>
          Empty {empty}. Drag blocks here, or select it and click a block in
          Insert.
        </EmptyHint>
      )}
    </>
  );
  if (href !== undefined)
    return (
      <SiteLink
        ref={mergeRefs(connect, move.ref)}
        id={anchorId(anchor)}
        href={isSafeUrl(link.value) ? link.value : ""}
        className={classes}
        style={move.style}
        {...move.attributes}
      >
        <InsideLink.Provider value={true}>{content}</InsideLink.Provider>
      </SiteLink>
    );
  const Tag = tagFor(kind, tag);
  return (
    <Tag
      ref={mergeRefs(connect, move.ref)}
      id={anchorId(anchor)}
      className={classes}
      style={move.style}
      {...move.attributes}
    >
      {content}
    </Tag>
  );
}

// Pages saved before PRD 23 keep their first blocks' props; read them as styles.
const flex = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  between: "space-between",
} as const;
const textAlign = { start: "left", center: "center", end: "right" } as const;

// The first blocks' defaults (PRD 20). Craft filled them in when a page
// loaded, so pages saved then may leave any of them out.
const legacyDefaults: Record<string, Props> = {
  Section: {
    background: "transparent",
    paddingY: 80,
    paddingX: 24,
    maxWidth: 960,
    gap: 20,
    align: "center",
  },
  Stack: {
    direction: "row",
    gap: 16,
    align: "center",
    justify: "start",
    padding: 0,
    background: "transparent",
    radius: 0,
  },
  Heading: { level: 2, size: 40, weight: 650, color: "inherit" },
  Text: { size: 18, color: "inherit", maxWidth: 640 },
  Button: { variant: "primary", background: "#0099ff", color: "#ffffff" },
};
const withDefaults = (name: string, props: Props): Props => ({
  ...legacyDefaults[name],
  ...props,
});

function legacySection(raw: Props): Props {
  if (raw.style !== undefined) return raw;
  const props = withDefaults("Section", raw);
  const align = (props.align as keyof typeof flex | undefined) ?? "center";
  const maxWidth = Number(props.maxWidth ?? 960);
  return {
    style: {
      desktop: {
        background: (props.background as string) ?? "transparent",
        paddingBlock: Number(props.paddingY ?? 80),
        paddingInline: `max(${Number(props.paddingX ?? 24)}px, calc((100% - ${maxWidth}px) / 2))`,
        gap: Number(props.gap ?? 20),
        alignItems: flex[align] ?? "center",
        textAlign: textAlign[align as keyof typeof textAlign] ?? "center",
        minHeight: 40,
      },
    },
  };
}
function legacyStack(raw: Props): Props {
  if (raw.style !== undefined) return raw;
  const props = withDefaults("Stack", raw);
  const row = props.direction === "row";
  return {
    style: {
      desktop: {
        flexDirection: row ? "row" : "column",
        flexWrap: "wrap",
        width: "100%",
        minHeight: 40,
        gap: Number(props.gap ?? 16),
        padding: Number(props.padding ?? 0),
        background: (props.background as string) ?? "transparent",
        borderRadius: Number(props.radius ?? 0),
        alignItems: flex[(props.align as keyof typeof flex) ?? "center"],
        justifyContent: flex[(props.justify as keyof typeof flex) ?? "start"],
      },
      ...(row
        ? { phone: { flexDirection: "column", alignItems: "stretch" } }
        : {}),
    },
  };
}

export const Section: UserComponent<BoxProps> = (props) => (
  <Box kind="Section" {...props}>
    {props.children}
  </Box>
);
Section.craft = { displayName: "Section", props: {} };

export const Stack: UserComponent<BoxProps> = (props) => (
  <Box kind="Stack" {...props}>
    {props.children}
  </Box>
);
Stack.craft = { displayName: "Stack", props: {} };

export const Grid: UserComponent<BoxProps> = (props) => (
  <Box kind="Grid" {...props} />
);
Grid.craft = { displayName: "Grid", props: {} };

/* Text -------------------------------------------------------------- */

export type TextProps = {
  text?: string;
  /** "markdown" once its words have formatting (PRD 97 part B). */
  format?: "markdown";
  tag?: string;
  /** A text style (PRD 77, part B): the template's, or the site's own. */
  preset?: string;
  style?: Styles;
  motion?: Motion;
  effect?: "fill" | "chars" | "count";
  fill?: { from: string; to: string };
  placeholder?: string;
};

const presetClass = (preset: string | undefined) =>
  preset === "kicker"
    ? "site-kicker t-body"
    : isTextStyleId(preset)
      ? textStyleClass(preset as string)
      : "";

// A heading's size from PRD 20 shrank with the page, down to 60% on a phone.
const fluid = (size: number) =>
  `clamp(${Math.round(size * 0.6)}px, ${(size / 12).toFixed(2)}cqi, ${size}px)`;
function legacyText(kind: "Text" | "Heading", raw: Props): Props {
  // Text from PRD 23 on always has a tag or a preset.
  if (
    raw.style !== undefined ||
    raw.preset !== undefined ||
    raw.tag !== undefined
  )
    return raw;
  const props = withDefaults(kind, raw);
  const align = props.align as keyof typeof textAlign | "inherit" | undefined;
  const color = (props.color as string | undefined) ?? "inherit";
  const desktop: StyleMap =
    kind === "Heading"
      ? {
          fontSize: fluid(Number(props.size)),
          fontWeight: Number(props.weight ?? 650),
          lineHeight: 1.1,
          letterSpacing: "-0.02em",
          color,
        }
      : {
          fontSize: Number(props.size),
          lineHeight: 1.6,
          color,
          maxWidth: Number(props.maxWidth ?? 640),
          opacity: color === "inherit" ? 0.75 : 1,
        };
  if (align && align !== "inherit") desktop.textAlign = textAlign[align];
  return {
    text: props.text,
    // Its formatting (PRD 97 part B), when an agent or an import wrote
    // formatted words in the old shape.
    ...(props.format !== undefined ? { format: props.format } : {}),
    tag:
      kind === "Heading"
        ? (({ 1: "h1", 3: "h3" } as Record<number, string>)[
            Number(props.level)
          ] ?? "h2")
        : "p",
    style: { desktop: { whiteSpace: "pre-wrap", ...desktop } },
  };
}

function TextLayer({
  kind,
  tag,
  preset,
  style,
  motion,
  effect,
  fill,
  placeholder,
}: TextProps & { kind: "Text" | "Heading" }) {
  const connect = useBlockRoot<HTMLElement>();
  const className = useStyleClass(style);
  const move = useMotion(motion, kind.toLowerCase());
  const insideLink = useContext(InsideLink);
  return (
    <EText
      path="text"
      as={tagFor(kind, tag)}
      multiline
      // Bold, italic, code and links (PRD 97 part B), kept with `format`.
      formattable
      insideLink={insideLink}
      // A Heading, or text set as h1–h6 (EText reads the tag): Enter finishes.
      heading={kind === "Heading" || undefined}
      className={
        cx(presetClass(preset), className, move.className) || undefined
      }
      style={move.style}
      effect={effect}
      fill={fill}
      placeholder={placeholder ?? (kind === "Heading" ? "Heading" : "Text")}
      rootRef={mergeRefs(connect, move.ref)}
      attributes={move.attributes}
    />
  );
}

export const Text: UserComponent<TextProps> = (props) => (
  <TextLayer kind="Text" {...props} />
);
Text.craft = { displayName: "Text", props: { text: "Text" } };

export const Heading: UserComponent<TextProps> = (props) => (
  <TextLayer kind="Heading" {...props} />
);
Heading.craft = { displayName: "Heading", props: { text: "Heading" } };

/* Button ------------------------------------------------------------ */

export type ButtonProps = {
  label?: string;
  href?: string;
  variant?:
    | "accent"
    | "light"
    | "dark"
    | "outline-light"
    | "outline-dark"
    | "link";
  arrow?: boolean;
  /** Its element's id, as a box's. */
  anchor?: string;
  style?: Styles;
  motion?: Motion;
};

function legacyButton(raw: Props): ButtonProps {
  const props = raw.variant === undefined ? withDefaults("Button", raw) : raw;
  const variant = props.variant as string | undefined;
  if (variant !== "primary" && variant !== "secondary")
    return props as ButtonProps;
  const base: StyleMap = {
    display: "inline-flex",
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingInline: 24,
    borderRadius: 10,
    fontWeight: 550,
    fontSize: 16,
  };
  return {
    label: props.label as string,
    href: props.href as string,
    variant: "link",
    style: {
      desktop:
        variant === "primary"
          ? {
              ...base,
              background: (props.background as string) ?? "#0099ff",
              color: (props.color as string) ?? "#ffffff",
            }
          : { ...base, boxShadow: "inset 0 0 0 1px currentColor" },
    },
  };
}

function ButtonLayer({
  href = "",
  variant = "accent",
  arrow = false,
  anchor,
  style,
  motion,
}: ButtonProps) {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const [label] = useBlockProp<string>("label");
  const className = useStyleClass(style);
  const move = useMotion(motion, "button");
  // Its link or words from a field (PRD 155): a Register button, a map.
  const link = useBoundValue(href);
  const words = useFieldWords(label ?? "");
  const hidden =
    link.hidden ??
    (words.empty.length > 0 ? hiddenNote(words.empty) : undefined);
  if (!enabled && (!label || hidden)) return null;
  const pill = variant !== "link";
  return (
    <SiteLink
      ref={mergeRefs(connect, move.ref)}
      id={anchorId(anchor)}
      href={isSafeUrl(link.value) ? link.value : ""}
      className={cx("lp-button", pill && "site-btn", className, move.className)}
      data-variant={pill ? variant : undefined}
      data-field-hidden={hidden ? true : undefined}
      title={hidden}
      style={move.style}
      {...move.attributes}
    >
      {pill ? (
        <RollLabel path="label" placeholder="Button" />
      ) : (
        <EText path="label" placeholder="Button" />
      )}
      {pill && arrow && <ButtonArrow />}
    </SiteLink>
  );
}

export const Button: UserComponent<ButtonProps> = (props) => (
  <ButtonLayer {...props} />
);
Button.craft = {
  displayName: "Button",
  props: { label: "Button", href: "" },
};

/* Image ------------------------------------------------------------- */

export type ImageProps = {
  src?: string;
  alt?: string;
  style?: Styles;
  motion?: Motion;
  eager?: boolean;
  hoverZoom?: boolean;
  fit?: "cover" | "contain";
  /** Opens full screen on click, with the section's other such images. */
  lightbox?: boolean;
};

function legacyImage(props: Props): ImageProps {
  if (props.style !== undefined || props.ratio === undefined)
    return props as ImageProps;
  return {
    src: props.src as string,
    alt: props.alt as string,
    style: {
      desktop: {
        width: `${Number(props.width ?? 100)}%`,
        borderRadius: Number(props.radius ?? 12),
        aspectRatio: String(props.ratio),
        background: "#0000000d",
      },
    },
  };
}

function ImageLayer({
  src = "",
  alt = "",
  style,
  motion,
  eager,
  hoverZoom,
  fit,
  lightbox,
}: ImageProps) {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const className = useStyleClass(style);
  const zoom = motion?.type === "zoom";
  const move = useMotion(zoom ? undefined : motion, "image");
  const imgRef = useInViewRef<HTMLImageElement>(zoom && !enabled);
  // A picture bound to a field (PRD 155): the event's cover, a host's photo.
  const picture = useBoundValue(src);
  const words = useFieldWords(alt);
  const safe = picture.value && isSafeUrl(picture.value) ? picture.value : "";
  const attributes = useMediaImage(safe, words.text, {
    eager,
    fit,
    style: {
      "--reveal-delay": zoom && motion?.delay ? `${motion.delay}s` : undefined,
    } as CSSProperties,
  });
  // Nothing to show on the site: no gap where the event's cover would be.
  if (!enabled && picture.hidden) return null;
  const image = safe ? (
    <img
      ref={imgRef}
      {...attributes}
      alt={attributes.alt}
      data-reveal={zoom ? "zoom" : undefined}
    />
  ) : null;
  return (
    <div
      ref={mergeRefs(connect, move.ref)}
      className={cx(
        "lp-image",
        hoverZoom && "lp-hover-zoom",
        className,
        move.className,
      )}
      style={move.style}
      {...move.attributes}
    >
      {image ? (
        <LightboxTrigger on={Boolean(lightbox)} alt={words.text}>
          {hoverZoom ? (
            // The frame scales on hover; the image keeps its own transition.
            <span className="lp-image-frame">{image}</span>
          ) : (
            image
          )}
        </LightboxTrigger>
      ) : (
        enabled && (
          <div
            className="lp-image-empty"
            data-field-hidden={picture.hidden ? true : undefined}
          >
            {picture.use?.field
              ? (picture.hidden ??
                `${picture.use.field.label}, from the ${picture.use.source}`)
              : "Add an image"}
          </div>
        )
      )}
    </div>
  );
}

export const Image: UserComponent<ImageProps> = (props) => (
  <ImageLayer {...props} />
);
Image.craft = { displayName: "Image", props: { src: "", alt: "" } };

/* Icon, divider, spacer --------------------------------------------- */

export type IconProps = {
  name?: string;
  size?: number;
  strokeWidth?: number;
  style?: Styles;
  motion?: Motion;
};

/**
 * Every icon a layer can show: feature icons, the template's glyphs, a tick.
 * Once each: a name in both (like `mail`) draws the feature icon.
 */
export const iconNames = [
  ...new Set([...Object.keys(featureIcons), "check", ...Object.keys(glyphs)]),
];

export const Icon: UserComponent<IconProps> = ({
  name = "layers",
  size = 24,
  strokeWidth,
  style,
  motion,
}) => {
  const connect = useBlockRoot<HTMLElement>();
  const className = useStyleClass(style);
  const move = useMotion(motion, "icon");
  let glyph: ReactNode;
  if (name in featureIcons) glyph = <FeatureIconView name={name} size={size} />;
  else if (name in glyphs)
    glyph = <Glyph name={name as GlyphName} size={size} />;
  else
    glyph = (
      <Check aria-hidden="true" size={size} strokeWidth={strokeWidth ?? 2} />
    );
  return (
    <span
      ref={mergeRefs(connect, move.ref)}
      className={cx("lp-icon", className, move.className)}
      style={move.style}
      {...move.attributes}
    >
      {glyph}
    </span>
  );
};
Icon.craft = { displayName: "Icon", props: { name: "layers", size: 24 } };

export const Divider: UserComponent<{
  style?: Styles;
  motion?: Motion;
  vertical?: boolean;
}> = ({ style, motion, vertical }) => {
  const connect = useBlockRoot<HTMLElement>();
  const className = useStyleClass(style);
  const move = useMotion(motion, "divider");
  return (
    <div
      ref={mergeRefs(connect, move.ref)}
      aria-hidden="true"
      data-vertical={vertical || undefined}
      className={cx("lp-divider", className, move.className)}
      style={move.style}
      {...move.attributes}
    />
  );
};
Divider.craft = { displayName: "Divider", props: {} };

export const Spacer: UserComponent<{ style?: Styles }> = ({ style }) => {
  const connect = useBlockRoot<HTMLElement>();
  const className = useStyleClass(style);
  return (
    <div
      ref={connect}
      aria-hidden="true"
      data-block="spacer"
      className={cx("lp-spacer", className)}
    />
  );
};
Spacer.craft = { displayName: "Spacer", props: {} };

/** A primitive's props in the current model, from PRD 20's if need be. */
function normalizeLegacy(name: string, props: Props): Props {
  switch (name) {
    case "Section":
      return legacySection(props);
    case "Stack":
      return legacyStack(props);
    case "Text":
    case "Heading":
      return legacyText(name, props);
    case "Button":
      return legacyButton(props) as Props;
    case "Image":
      return legacyImage(props) as Props;
    case "Divider":
      return props.style === undefined && typeof props.color === "string"
        ? { style: { desktop: { background: props.color } } }
        : props;
    case "Spacer":
      return props.style === undefined
        ? {
            style: {
              desktop: {
                height: typeof props.height === "number" ? props.height : 40,
              },
            },
          }
        : props;
    default:
      return props;
  }
}

/**
 * A page as the primitives read it. Pages saved before PRD 23 keep their first
 * blocks' props (which Craft completed with defaults on load); they're
 * converted to styles once, here, before Craft sees them.
 */
export function upgradeContent(content: PageContent): PageContent {
  const out: PageContent = {};
  for (const [id, node] of Object.entries(content)) {
    const props = node.props as Props;
    const next = normalizeLegacy(node.type.resolvedName, props);
    out[id] = next === props ? node : { ...node, props: next };
  }
  return out;
}

/** The primitives by the names pages store (pages.ts and layout.ts). */
export const primitives = {
  Page,
  Section,
  Stack,
  Grid,
  Heading,
  Text,
  Button,
  Image,
  Icon,
  Spacer,
  Divider,
  // PRD 79
  VideoEmbed,
  MapEmbed,
  HtmlEmbed,
  Tabs,
  Accordion,
  Slideshow,
  Item,
};
