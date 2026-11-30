/*
 * The layout primitives pages are built from (PRD 23): Section, Stack and
 * Grid hold other layers; Text, Heading, Button, Image, Icon, Divider and
 * Spacer don't. Each renders the same in the editor and for visitors. A
 * layer's look is its `style` (desktop, tablet, phone and hover buckets),
 * compiled to one class; its motion is a prop. Style panels are attached by
 * the editors (features/editor/panels.tsx), so visitors never download them.
 */
import { type UserComponent, useNode } from "@craftjs/core";
import {
  hasOverlay,
  isSafeUrl,
  type Motion,
  type NavMode,
  type PageContent,
  primitiveTags,
  type StyleMap,
  type Styles,
  type TypePreset,
} from "@repo/contracts";
import { Check } from "lucide-react";
import type { CSSProperties, ElementType, ReactNode } from "react";
import {
  EText,
  RollLabel,
  SiteLink,
  useBlockProp,
  useBlockRoot,
  useEditing,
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
import { prefersReducedMotion } from "../kit/motion";
import { mergeRefs } from "../kit/refs";
import { useStyleClass } from "./style";
import "./primitives.css";

type Props = Record<string, unknown>;
const cx = (...names: (string | false | undefined | null)[]) =>
  names.filter(Boolean).join(" ");

/**
 * A motion prop as the attributes the site's motion CSS reads: a first-fold
 * entrance (CSS), or a reveal, line or zoom-out once in view.
 */
function useMotion(motion: Motion | undefined, block: string) {
  const enabled = useEditing();
  const type = motion?.type;
  const watch =
    type === "reveal" ||
    type === "grow" ||
    type === "fade" ||
    type === "wipe" ||
    type === "line" ||
    type === "zoom-out";
  const ref = useInViewRef<HTMLElement>(watch && !enabled);
  const style: Record<string, string> = {};
  let className: string | undefined;
  let reveal: string | undefined;
  if (type === "appear" || type === "appear-zoom" || type === "appear-grow") {
    className = cx(
      "site-appear",
      type === "appear-zoom" && "site-appear-zoom",
      type === "appear-grow" && "site-appear-grow",
    );
    if (motion?.delay !== undefined)
      style["--appear-delay"] = `${motion.delay}s`;
    if (motion?.y !== undefined) style["--appear-y"] = `${motion.y}px`;
  } else if (type === "wipe") {
    // The heading stays put; a band of the section's colour slides off it.
    className = "site-wipe";
  } else if (watch) {
    reveal =
      type === "line" ? "line" : type === "grow" || type === "fade" ? type : "";
    if (type === "zoom-out") className = "home-zoom-out";
    style["--reveal-delay"] = `${motion?.delay ?? 0}s`;
    if (type === "reveal") {
      style["--reveal-y"] = `${motion?.y ?? 30}px`;
      style["--reveal-x"] = `${motion?.x ?? 0}px`;
    }
  }
  return {
    ref: watch ? (ref as (element: HTMLElement | null) => void) : () => {},
    className,
    style: style as CSSProperties,
    // data-block names the layer's type, for the site's CSS and for tests.
    attributes: { "data-reveal": reveal, "data-block": block },
  };
}

function tagFor(name: keyof typeof primitiveTags, tag: unknown): ElementType {
  const allowed: readonly string[] = primitiveTags[name];
  return (
    typeof tag === "string" && allowed.includes(tag) ? tag : allowed[0]
  ) as ElementType;
}

/* Empty containers ---------------------------------------------------- */

/**
 * In the editor, when this node holds no blocks yet, its name as the Layers
 * panel shows it ("row", "grid"); otherwise null.
 */
function useEmptyInEditor() {
  const enabled = useEditing();
  const { empty, name } = useNode((node) => ({
    empty: node.data.nodes.length === 0,
    name: String(
      node.data.custom?.displayName ?? node.data.displayName ?? "",
    ).toLowerCase(),
  }));
  return enabled && empty ? name || "container" : null;
}

// What an empty container says in the editor: where blocks go and how to
// put them there. Visitors never see it, and it never takes a drop itself.
function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="lp-empty-hint" contentEditable={false}>
      {children}
    </div>
  );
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
}: {
  background?: string;
  color?: string;
  nav: NavMode;
  part: boolean;
  editing?: boolean;
}) {
  return {
    className: "site @container/page w-full",
    style: {
      background,
      color,
      minHeight: part
        ? undefined
        : editing
          ? 760
          : nav === "transparent"
            ? "100dvh"
            : "calc(100dvh - 98px)",
    },
  };
}

// The page itself. Its width is the container the blocks size against.
export const Page: UserComponent<{
  background?: string;
  color?: string;
  nav?: NavMode;
  children?: ReactNode;
}> = ({ background, color, children }) => {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const empty = useEmptyInEditor();
  const { part, nav } = useSite();
  return (
    <div
      ref={connect}
      data-block="page"
      data-editor={enabled || undefined}
      data-motion={!enabled && !prefersReducedMotion() ? "on" : undefined}
      {...pageRoot({ background, color, nav, part, editing: enabled })}
    >
      {children}
      {empty && (
        <EmptyHint>
          This page is empty. Drag a section here from Insert, or click one to
          add it.
        </EmptyHint>
      )}
    </div>
  );
};
Page.craft = {
  displayName: "Page",
  props: { background: "#ffffff", color: "#111111", nav: "light" },
  rules: { canDrag: () => false },
};

/* Containers -------------------------------------------------------- */

export type BoxProps = {
  tag?: string;
  style?: Styles;
  motion?: Motion;
  /** The whole box links here (a card). */
  href?: string;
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
  const src = image.src && isSafeUrl(image.src) ? image.src : "";
  const attributes = useMediaImage(src, image.alt ?? "", {
    eager,
    // A background fills a box whose size doesn't depend on it, so a lazy one
    // can let the browser pick by its laid-out width (`auto`). Anywhere else
    // `auto` is unsafe: it sizes the image 300 × 150 until it loads.
    sizes: eager ? "100vw" : "auto, 100vw",
  });
  if (!src) return null;
  return (
    <div
      aria-hidden={image.alt ? undefined : true}
      className={cx(
        "lp-bg",
        motion === "appear-zoom" && "site-appear site-appear-zoom",
      )}
    >
      <img
        ref={ref}
        {...attributes}
        alt={image.alt ?? ""}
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
  image,
  imageMotion,
  imageEager,
  children,
}: BoxProps & { kind: "Section" | "Stack" | "Grid" }) {
  const connect = useBlockRoot<HTMLElement>();
  const empty = useEmptyInEditor();
  const className = useStyleClass(style);
  const move = useMotion(motion, kind.toLowerCase());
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
        href={isSafeUrl(href) ? href : ""}
        className={classes}
        style={move.style}
        {...move.attributes}
      >
        {content}
      </SiteLink>
    );
  const Tag = tagFor(kind, tag);
  return (
    <Tag
      ref={mergeRefs(connect, move.ref)}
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
  tag?: string;
  preset?: TypePreset;
  style?: Styles;
  motion?: Motion;
  effect?: "fill" | "chars" | "count";
  fill?: { from: string; to: string };
  placeholder?: string;
};

const presetClass = (preset: TypePreset | undefined) =>
  preset === "kicker" ? "site-kicker t-body" : preset ? `t-${preset}` : "";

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
  return (
    <EText
      path="text"
      as={tagFor(kind, tag)}
      multiline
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
  style,
  motion,
}: ButtonProps) {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const [label] = useBlockProp<string>("label");
  const className = useStyleClass(style);
  const move = useMotion(motion, "button");
  if (!enabled && !label) return null;
  const pill = variant !== "link";
  return (
    <SiteLink
      ref={mergeRefs(connect, move.ref)}
      href={isSafeUrl(href) ? href : ""}
      className={cx("lp-button", pill && "site-btn", className, move.className)}
      data-variant={pill ? variant : undefined}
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
}: ImageProps) {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const className = useStyleClass(style);
  const zoom = motion?.type === "zoom";
  const move = useMotion(zoom ? undefined : motion, "image");
  const imgRef = useInViewRef<HTMLImageElement>(zoom && !enabled);
  const safe = src && isSafeUrl(src) ? src : "";
  const attributes = useMediaImage(safe, alt, {
    eager,
    fit,
    style: {
      "--reveal-delay": zoom && motion?.delay ? `${motion.delay}s` : undefined,
    } as CSSProperties,
  });
  const picture = safe ? (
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
      {picture ? (
        hoverZoom ? (
          // The frame scales on hover; the image keeps its own transition.
          <span className="lp-image-frame">{picture}</span>
        ) : (
          picture
        )
      ) : (
        enabled && <div className="lp-image-empty">Add an image</div>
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

/** Every icon a layer can show: feature icons, the template's glyphs, a tick. */
export const iconNames = [
  ...Object.keys(featureIcons),
  "check",
  ...Object.keys(glyphs),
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
};
