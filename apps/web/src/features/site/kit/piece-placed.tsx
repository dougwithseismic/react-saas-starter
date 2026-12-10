/*
 * How a block that shows one of our items sits on the page: an event's
 * blocks (PRD 155, part B) and a product's (PRD 156, part A1). Dropped on
 * the page itself it brings its own white band; in a column it's a box of
 * its own size. `note` goes first, for whoever designs the page; `hidden`
 * fades the rest with the reason (the editor only: the site draws nothing).
 */
import { useNode } from "@craftjs/core";
import type { ReactNode } from "react";
import { cx, PAD_Y, Section, WRAP } from "../blocks/pages/shared";
import { Block } from "./ui";

export function PiecePlaced({
  note,
  hidden,
  narrow,
  id,
  className,
  children,
}: {
  note?: ReactNode;
  hidden?: string;
  /** Kept to a sensible width when it has a band to itself. */
  narrow?: boolean;
  /** An anchor on the page: `#buy`. */
  id?: string;
  /** The piece's own class: `ev-piece`, `st-piece` (`-box` in a column). */
  className: string;
  children?: ReactNode;
}) {
  // A field, not a bare boolean: useNode spreads what this returns.
  const { top } = useNode((node) => ({ top: node.data.parent === "ROOT" }));
  const inner = (
    <div
      className={className}
      data-top={top ? "" : undefined}
      data-narrow={narrow ? "" : undefined}
    >
      {note}
      {hidden ? (
        <div data-field-hidden title={hidden}>
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
  if (!top)
    return (
      <Block as="div" id={id} className={`${className}-box`}>
        {inner}
      </Block>
    );
  return (
    <Section className="bg-white" id={id}>
      <div className={cx(WRAP, PAD_Y)}>{inner}</div>
    </Section>
  );
}
