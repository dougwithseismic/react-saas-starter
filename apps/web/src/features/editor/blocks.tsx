/*
 * The building blocks of a page. Each renders the same in the editor and on
 * the published page; only the editor connects them for selection and drag.
 * User-chosen values (colours, sizes) are inline styles because they are data.
 */

import { Element, type UserComponent, useEditor, useNode } from "@craftjs/core";
import { isSafeUrl, type NavMode, type SiteBlockName } from "@repo/contracts";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { SplitArm, SplitTest } from "../experiments/split-test";
import { useSite } from "../site/kit/editable";
import { prefersReducedMotion } from "../site/kit/motion";
import { siteResolver, templateProps } from "../site/registry";
import {
  ButtonSettings,
  DividerSettings,
  HeadingSettings,
  ImageSettings,
  PageSettingsPanel,
  SectionSettings,
  SpacerSettings,
  StackSettings,
  TextSettings,
} from "./settings";

export type Align = "start" | "center" | "end";
const textAlign = { start: "left", center: "center", end: "right" } as const;

/** Connects a block's root element to the editor (select, hover, drag). */
function useBlockRef<T extends HTMLElement>() {
  const {
    connectors: { connect, drag },
  } = useNode();
  const { enabled } = useEditor((state) => ({
    enabled: state.options.enabled,
  }));
  return (element: T | null) => {
    if (element && enabled) connect(drag(element));
  };
}

/** Text edited in place: double-click on the canvas, Escape or click away to stop. */
function useInlineText(prop: string, multiline: boolean) {
  const { selected, actions } = useNode((node) => ({
    selected: node.events.selected,
  }));
  const { enabled } = useEditor((state) => ({
    enabled: state.options.enabled,
  }));
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!selected) setEditing(false);
  }, [selected]);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Dragging and selecting text compete; drag is off while typing.
    element.setAttribute("draggable", editing ? "false" : "true");
    if (editing) {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }, [editing]);
  function commit() {
    const value = ref.current?.innerText ?? "";
    actions.setProp((props: Record<string, unknown>) => {
      props[prop] = multiline ? value : value.replace(/\n+/g, " ");
    });
    setEditing(false);
  }
  return {
    ref,
    editing,
    props: enabled
      ? {
          contentEditable: editing ? ("plaintext-only" as const) : undefined,
          suppressContentEditableWarning: true,
          spellCheck: editing,
          "data-editing": editing || undefined,
          onDoubleClick: () => setEditing(true),
          onBlur: () => editing && commit(),
          onKeyDown: (event: KeyboardEvent) => {
            if (!editing) return;
            event.stopPropagation();
            if (
              event.key === "Escape" ||
              (event.key === "Enter" && !multiline)
            ) {
              event.preventDefault();
              (event.currentTarget as HTMLElement).blur();
            }
          },
        }
      : {},
  };
}

// The page itself. Its width is the container the blocks size against, and
// it carries the site template's styles (kit/site.css).
export const Page: UserComponent<{
  background?: string;
  color?: string;
  nav?: NavMode;
  children?: ReactNode;
}> = ({ background = "#ffffff", color = "#0b2427", children }) => {
  const ref = useBlockRef<HTMLDivElement>();
  const { enabled } = useEditor((state) => ({
    enabled: state.options.enabled,
  }));
  const { part, nav } = useSite();
  return (
    <div
      ref={ref}
      data-block="page"
      data-editor={enabled || undefined}
      data-motion={!enabled && !prefersReducedMotion() ? "on" : undefined}
      className="site @container/page w-full"
      style={{
        background,
        color,
        // Short pages still push the footer to the bottom; a page on white
        // already has the header's spacer above it.
        minHeight: part
          ? undefined
          : enabled
            ? 760
            : nav === "transparent"
              ? "100dvh"
              : "calc(100dvh - 98px)",
      }}
    >
      {children}
    </div>
  );
};
Page.craft = {
  displayName: "Page",
  props: { background: "#ffffff", color: "#0b2427", nav: "light" },
  rules: { canDrag: () => false },
  related: { settings: PageSettingsPanel },
};

export type SectionProps = {
  background?: string;
  paddingY?: number;
  paddingX?: number;
  maxWidth?: number;
  gap?: number;
  align?: Align;
  children?: ReactNode;
};
export const Section: UserComponent<SectionProps> = ({
  background = "transparent",
  paddingY = 80,
  paddingX = 24,
  maxWidth = 960,
  gap = 20,
  align = "center",
  children,
}) => {
  const ref = useBlockRef<HTMLElement>();
  return (
    <section
      ref={ref}
      data-block="section"
      style={{ background, padding: `${paddingY}px ${paddingX}px` }}
    >
      <div
        className="mx-auto flex min-h-10 flex-col"
        style={{
          maxWidth,
          gap,
          alignItems:
            align === "start"
              ? "flex-start"
              : align === "end"
                ? "flex-end"
                : "center",
          textAlign: textAlign[align],
        }}
      >
        {children}
      </div>
    </section>
  );
};
Section.craft = {
  displayName: "Section",
  props: {
    background: "transparent",
    paddingY: 80,
    paddingX: 24,
    maxWidth: 960,
    gap: 20,
    align: "center",
  },
  related: { settings: SectionSettings },
};

export type StackProps = {
  direction?: "row" | "column";
  gap?: number;
  align?: Align;
  justify?: Align | "between";
  padding?: number;
  background?: string;
  radius?: number;
  children?: ReactNode;
};
export const Stack: UserComponent<StackProps> = ({
  direction = "row",
  gap = 16,
  align = "center",
  justify = "start",
  padding = 0,
  background = "transparent",
  radius = 0,
  children,
}) => {
  const ref = useBlockRef<HTMLDivElement>();
  const flex = {
    start: "flex-start",
    center: "center",
    end: "flex-end",
    between: "space-between",
  };
  return (
    <div
      ref={ref}
      data-block="stack"
      // Rows fold into a column on narrow pages.
      className={`flex min-h-10 w-full flex-wrap ${direction === "row" ? "flex-row @max-2xl/page:flex-col @max-2xl/page:items-stretch" : "flex-col"}`}
      style={{
        gap,
        padding,
        background,
        borderRadius: radius,
        alignItems: flex[align],
        justifyContent: flex[justify],
      }}
    >
      {children}
    </div>
  );
};
Stack.craft = {
  displayName: "Stack",
  props: {
    direction: "row",
    gap: 16,
    align: "center",
    justify: "start",
    padding: 0,
    background: "transparent",
    radius: 0,
  },
  related: { settings: StackSettings },
};

// Sizes shrink with the page width, down to 60% on a phone.
const fluid = (size: number) =>
  `clamp(${Math.round(size * 0.6)}px, ${(size / 12).toFixed(2)}cqi, ${size}px)`;

export type HeadingProps = {
  text?: string;
  level?: 1 | 2 | 3;
  size?: number;
  weight?: number;
  color?: string;
  align?: Align | "inherit";
};
export const Heading: UserComponent<HeadingProps> = ({
  text = "Heading",
  level = 2,
  size = 40,
  weight = 650,
  color = "inherit",
  align = "inherit",
}) => {
  const connect = useBlockRef<HTMLElement>();
  const inline = useInlineText("text", false);
  const Tag = ({ 1: "h1", 3: "h3" } as const)[level as 1 | 3] ?? "h2";
  return (
    <Tag
      ref={(element) => {
        inline.ref.current = element;
        connect(element);
      }}
      data-block="heading"
      className="m-0 max-w-full outline-none"
      style={{
        fontSize: fluid(size),
        fontWeight: weight,
        lineHeight: 1.1,
        letterSpacing: "-0.02em",
        color,
        textAlign: align === "inherit" ? undefined : textAlign[align],
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
      }}
      {...inline.props}
    >
      {text}
    </Tag>
  );
};
Heading.craft = {
  displayName: "Heading",
  props: {
    text: "Heading",
    level: 2,
    size: 40,
    weight: 650,
    color: "inherit",
    align: "inherit",
  },
  related: { settings: HeadingSettings },
};

export type TextProps = {
  text?: string;
  size?: number;
  color?: string;
  align?: Align | "inherit";
  maxWidth?: number;
};
export const Text: UserComponent<TextProps> = ({
  text = "Text",
  size = 18,
  color = "inherit",
  align = "inherit",
  maxWidth = 640,
}) => {
  const connect = useBlockRef<HTMLParagraphElement>();
  const inline = useInlineText("text", true);
  return (
    <p
      ref={(element) => {
        inline.ref.current = element;
        connect(element);
      }}
      data-block="text"
      className="m-0 outline-none"
      style={{
        fontSize: size,
        lineHeight: 1.6,
        color,
        maxWidth,
        opacity: color === "inherit" ? 0.75 : 1,
        textAlign: align === "inherit" ? undefined : textAlign[align],
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
      }}
      {...inline.props}
    >
      {text}
    </p>
  );
};
Text.craft = {
  displayName: "Text",
  props: {
    text: "Text",
    size: 18,
    color: "inherit",
    align: "inherit",
    maxWidth: 640,
  },
  related: { settings: TextSettings },
};

export type ButtonProps = {
  label?: string;
  href?: string;
  variant?: "primary" | "secondary";
  background?: string;
  color?: string;
};
export const PageButton: UserComponent<ButtonProps> = ({
  label = "Button",
  href = "",
  variant = "primary",
  background = "#0099ff",
  color = "#ffffff",
}) => {
  const connect = useBlockRef<HTMLAnchorElement>();
  const inline = useInlineText("label", false);
  const { enabled } = useEditor((state) => ({
    enabled: state.options.enabled,
  }));
  const style: CSSProperties =
    variant === "primary"
      ? { background, color }
      : {
          background: "transparent",
          color: "inherit",
          boxShadow: "inset 0 0 0 1px currentColor",
        };
  return (
    <a
      ref={(element) => {
        inline.ref.current = element;
        connect(element);
      }}
      data-block="button"
      // In the editor a click selects; links only work on the published page.
      href={enabled || !isSafeUrl(href) || !href ? undefined : href}
      className="inline-flex h-12 items-center justify-center rounded-[10px] px-6 font-[550] text-[16px] no-underline outline-none hover:no-underline"
      style={style}
      {...inline.props}
    >
      {label}
    </a>
  );
};
PageButton.craft = {
  displayName: "Button",
  props: {
    label: "Button",
    href: "",
    variant: "primary",
    background: "#0099ff",
    color: "#ffffff",
  },
  related: { settings: ButtonSettings },
};

export type ImageProps = {
  src?: string;
  alt?: string;
  width?: number;
  radius?: number;
  ratio?: string;
};
export const PageImage: UserComponent<ImageProps> = ({
  src = "",
  alt = "",
  width = 100,
  radius = 12,
  ratio = "16 / 9",
}) => {
  const ref = useBlockRef<HTMLDivElement>();
  return (
    <div
      ref={ref}
      data-block="image"
      className="max-w-full overflow-hidden"
      style={{
        width: `${width}%`,
        borderRadius: radius,
        aspectRatio: ratio,
        background: "#0000000d",
      }}
    >
      {src && isSafeUrl(src) ? (
        <img
          src={src}
          alt={alt}
          className="block size-full object-cover"
          loading="lazy"
        />
      ) : (
        <div className="grid size-full place-content-center text-[14px] opacity-50">
          Add an image address
        </div>
      )}
    </div>
  );
};
PageImage.craft = {
  displayName: "Image",
  props: { src: "", alt: "", width: 100, radius: 12, ratio: "16 / 9" },
  related: { settings: ImageSettings },
};

export const Spacer: UserComponent<{ height?: number }> = ({ height = 40 }) => {
  const ref = useBlockRef<HTMLDivElement>();
  return (
    <div
      ref={ref}
      data-block="spacer"
      aria-hidden
      className="w-full shrink-0"
      style={{ height }}
    />
  );
};
Spacer.craft = {
  displayName: "Spacer",
  props: { height: 40 },
  related: { settings: SpacerSettings },
};

export const Divider: UserComponent<{ color?: string }> = ({
  color = "#e5e5e5",
}) => {
  const ref = useBlockRef<HTMLHRElement>();
  return (
    <hr
      ref={ref}
      data-block="divider"
      className="m-0 h-px w-full border-0"
      style={{ background: color }}
    />
  );
};
Divider.craft = {
  displayName: "Divider",
  props: { color: "#e5e5e5" },
  related: { settings: DividerSettings },
};

// Names match pageComponentNames in packages/contracts.
export const resolver = {
  Page,
  Section,
  Stack,
  Heading,
  Text,
  Button: PageButton,
  Image: PageImage,
  Spacer,
  Divider,
  ...siteResolver,
  SplitTest,
  SplitArm,
};

/** What the Insert tab offers, with the element a drag or click adds. */
export const insertables: Record<string, () => ReactElement> = {
  Section: () => (
    <Element is={Section} canvas>
      <Heading text="New section" level={2} />
      <Text text="Say what this section is about." />
    </Element>
  ),
  Stack: () => <Element is={Stack} canvas />,
  Heading: () => <Heading />,
  Text: () => <Text />,
  Button: () => <PageButton />,
  Image: () => <PageImage />,
  Spacer: () => <Spacer />,
  Divider: () => <Divider />,
  SplitTest: () => <SplitTest />,
  ...Object.fromEntries(
    Object.entries(siteResolver).map(([name, Block]) => {
      const Component = Block as unknown as (props: object) => ReactNode;
      return [
        name,
        () => <Component {...templateProps(name as SiteBlockName)} />,
      ];
    }),
  ),
};
/** The site's sections, in the order the Insert tab lists them. */
export const siteInsertables = Object.keys(siteResolver);
