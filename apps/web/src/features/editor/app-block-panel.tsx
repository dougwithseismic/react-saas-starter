/*
 * A block from code in the editors (PRD 105, part C2): its Style panel,
 * made from its props' schema, with a section's layout below it; and how
 * Layers names it, marking one that's no longer in code. Editor-only, so
 * the public site never downloads it.
 */
import { useNode } from "@craftjs/core";
import { appBlockOf } from "@repo/contracts";
import { PanelSection } from "@repo/ui";
import { Blocks, X } from "lucide-react";
import { AppBlock, missingAppBlock } from "../app-blocks/block";
import { blockPanelFields } from "../app-blocks/fields";
import { SchemaSettings } from "../site/kit/fields";
import { givenName, type LayerBadge, type LayerNamer } from "./icons";
import { SectionLayoutPanel } from "./layout-panel";

export function AppBlockPanel() {
  // Craft spreads what the collector returns into useNode's result.
  const { block } = useNode((node) => ({
    block: node.data.props.block as unknown,
  }));
  const definition = appBlockOf(block);
  return (
    <>
      {definition ? (
        <SchemaSettings
          title={definition.title}
          fields={blockPanelFields(definition)}
        />
      ) : (
        <PanelSection title="Block">
          <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
            {missingAppBlock(block)}, so there's nothing to set. Put it back in
            code, or delete this layer.
          </p>
        </PanelSection>
      )}
      <SectionLayoutPanel />
    </>
  );
}

Object.assign(AppBlock, {
  layer: (data) => {
    const name = appBlockOf(data.props.block)?.title ?? "Missing block";
    const own = givenName({ custom: data.custom, displayName: name });
    return { name: own, hint: own === name ? undefined : name, icon: Blocks };
  },
  badges: (props): LayerBadge[] =>
    appBlockOf(props.block)
      ? []
      : [
          {
            icon: X,
            label: missingAppBlock(props.block),
            tone: "warning",
          },
        ],
} satisfies LayerNamer);
