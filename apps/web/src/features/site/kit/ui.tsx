/*
 * Shared pieces of the site's sections: the connected section shell, the
 * kicker label, and the block definition helper that wires a section into the
 * editor with its generated Style panel.
 */
import { type UserComponent, useNode } from "@craftjs/core";
import { isLinkStyleId, linkStyleClass, type Styles } from "@repo/contracts";
import type { CSSProperties, ElementType, ReactNode } from "react";
import { useStyleClass } from "../primitives/style";
import { spotOf } from "../spotting/blocks";
import { EText, useBlockRoot } from "./editable";
import type { Field } from "./fields";

/**
 * A section's root element, connected to the editor for select and drag.
 * It carries the section's own layout at each breakpoint (whether it shows,
 * its padding and margins) and link style (PRD 77, part B), from the
 * section's `style` and `linkStyle` props.
 */
export function Block({
  as: Tag = "section",
  id,
  className,
  style,
  children,
}: {
  as?: ElementType;
  id?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const ref = useBlockRoot<HTMLElement>();
  const { layout, linkStyle, name } = useNode((node) => ({
    layout: node.data.props.style as Styles | undefined,
    linkStyle: node.data.props.linkStyle as string | undefined,
    name: node.data.name,
  }));
  const layoutClass = useStyleClass(layout);
  const classes = [
    className,
    isLinkStyleId(linkStyle) && linkStyleClass(linkStyle as string),
    layoutClass,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Tag
      ref={ref}
      id={id || undefined}
      className={classes || undefined}
      style={style}
      // The feature it shows, for Feature spotting (PRD 106).
      data-spot={spotOf(name)}
    >
      {children}
    </Tag>
  );
}

/** "• Label": a 4px dot and a grey 16px label above a heading. */
export function Kicker({
  path,
  className,
  tone = "dark",
}: {
  path: string;
  className?: string;
  /** dark text on light sections, light text on dark ones */
  tone?: "dark" | "light";
}) {
  return (
    <EText
      path={path}
      as="p"
      placeholder="Label"
      className={["site-kicker t-body", className].filter(Boolean).join(" ")}
      style={{
        color: tone === "dark" ? "var(--disable)" : "var(--light-text)",
      }}
    />
  );
}

/**
 * A section block's Style panel, as data; the editors render it
 * (SchemaSettings). `bound` names the prop paths the block fills in itself,
 * with the text it shows, so the panel shows them read-only.
 */
export type BlockSchema = {
  label: string;
  fields: Field[];
  bound?: (props: Record<string, unknown>) => Record<string, string>;
};

/**
 * Wires a section component into the editor: its name in the layers panel and
 * the fields its Style panel is generated from. The editors attach the panel
 * (features/editor/panels.tsx), so visitors don't download it. Content comes
 * from the page's saved props; the Insert tab adds a section with the
 * template's content.
 */
export function defineBlock<P extends object>(
  component: (props: P) => ReactNode,
  config: BlockSchema,
): UserComponent<P> & { schema: BlockSchema } {
  const block = component as UserComponent<P> & { schema: BlockSchema };
  block.craft = { displayName: config.label, props: {} };
  block.schema = config;
  return block;
}
