/*
 * A template spec as the element tree Craft parses into nodes, from the
 * components given: the editor's whole resolver for Insert (blocks.tsx), the
 * primitives alone for a container's new items (items.tsx, which the
 * editor's block list imports, so it can't import blocks.tsx back).
 */
import { Element } from "@craftjs/core";
import type { BlockSpec } from "@repo/contracts";
import type { ElementType, ReactElement } from "react";

export function specElement(
  spec: BlockSpec,
  components: Readonly<Record<string, unknown>>,
  key?: number,
): ReactElement {
  const Component = components[spec.block] as ElementType;
  const custom = spec.name ? { displayName: spec.name } : undefined;
  return (
    <Element
      key={key}
      is={Component}
      canvas={spec.children !== undefined}
      custom={custom}
      {...(spec.props ?? {})}
    >
      {spec.children?.length
        ? spec.children.map((child, index) =>
            specElement(child, components, index),
          )
        : undefined}
    </Element>
  );
}
