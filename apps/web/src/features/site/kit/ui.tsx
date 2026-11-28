/*
 * Shared pieces of the site's sections: the connected section shell, the
 * kicker label, and the block definition helper that wires a section into the
 * editor with its generated Style panel.
 */
import type { UserComponent } from "@craftjs/core";
import type { CSSProperties, ElementType, ReactNode } from "react";
import { EText, useBlockRoot } from "./editable";
import { type Field, SchemaSettings } from "./fields";

/** A section's root element, connected to the editor for select and drag. */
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
  return (
    <Tag ref={ref} id={id || undefined} className={className} style={style}>
      {children}
    </Tag>
  );
}

/** "▪ Label": a 6px square and a muted 16px label above a heading. */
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
      style={{ color: tone === "dark" ? "var(--muted)" : "#ffffffb3" }}
    />
  );
}

/**
 * Wires a section component into the editor: its name in the layers panel and
 * a Style panel generated from its fields. Content comes from the page's saved
 * props; the Insert tab adds a section with the template's content.
 */
export function defineBlock<P extends object>(
  component: (props: P) => ReactNode,
  config: { label: string; fields: Field[] },
): UserComponent<P> {
  const block = component as UserComponent<P>;
  block.craft = {
    displayName: config.label,
    props: {},
    related: {
      settings: () => (
        <SchemaSettings title={config.label} fields={config.fields} />
      ),
    },
  };
  return block;
}
