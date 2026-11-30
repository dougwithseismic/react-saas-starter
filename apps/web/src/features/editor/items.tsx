/*
 * The tabs, questions and slides of a Tabs, Accordion or Slideshow layer
 * (PRD 79), in its Style panel: pick one to edit it on the canvas, reorder,
 * remove, or add one with something in it. Each is an Item layer holding
 * blocks, so it's also in Layers.
 */
import { useEditor, useNode } from "@craftjs/core";
import {
  type BlockSpec,
  type ItemContainerName,
  itemNames,
} from "@repo/contracts";
import { PanelSection } from "@repo/ui";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { IconButton } from "../site/kit/fields";
import { primitives } from "../site/primitives";
import { specElement } from "./spec-element";

const slideImages = [
  "/site/desk.webp",
  "/site/lounge.webp",
  "/site/facade.webp",
];
const answers = [
  "Say what someone asking this needs to know, in a sentence or two.",
  "Keep each answer short; link to a page for the details.",
  "Answers can hold any blocks: text, images, buttons.",
];

/** A new Item for a container, with something in it to edit. */
export function itemSpec(
  container: ItemContainerName,
  index: number,
  label?: string,
): BlockSpec {
  const name = itemNames[container];
  if (container === "Slideshow")
    return {
      block: "Item",
      name,
      props: { label: "" },
      children: [
        {
          block: "Image",
          props: {
            src: slideImages[index % slideImages.length],
            alt: "",
            style: { desktop: { aspectRatio: "16 / 9", borderRadius: 8 } },
          },
        },
      ],
    };
  return {
    block: "Item",
    name,
    props: { label: label ?? `${name} ${index + 1}` },
    children: [
      {
        block: "Text",
        props: {
          text:
            container === "Accordion"
              ? (answers[index % answers.length] ?? "")
              : "What this tab shows. Add text, images or a button here.",
          preset: "body",
          tag: "p",
        },
      },
    ],
  };
}

export function ItemsSection({ container }: { container: ItemContainerName }) {
  const { id, ids } = useNode((node) => ({ ids: node.data.nodes }));
  const { actions, query, rows, selected } = useEditor((state) => {
    const children = state.nodes[id]?.data.nodes ?? [];
    return {
      rows: children.map((child) => {
        const data = state.nodes[child]?.data;
        const label = data?.props?.label;
        return {
          id: child,
          label: typeof label === "string" ? label : "",
        };
      }),
      selected: [...state.events.selected][0] ?? null,
    };
  });
  const noun = itemNames[container];
  const plural = `${noun}s`;
  function add() {
    const tree = query
      .parseReactElement(
        specElement(itemSpec(container, ids.length), primitives),
      )
      .toNodeTree();
    actions.addNodeTree(tree, id);
    actions.selectNode(tree.rootNodeId);
  }
  function move(from: number, to: number) {
    const child = ids[from];
    if (!child || to < 0 || to >= ids.length) return;
    // Craft's index counts the item itself while it's still in place.
    actions.move(child, id, to > from ? to + 1 : to);
  }
  return (
    <PanelSection
      title={plural}
      actionLabel={`Add a ${noun.toLowerCase()}`}
      onAction={add}
    >
      {rows.map((row, index) => {
        const name = row.label || `${noun} ${index + 1}`;
        const remove = `Remove ${name}`;
        return (
          <div
            key={row.id}
            className="flex h-8 items-center gap-1 border-border border-b pr-1 last:border-b-0"
          >
            <button
              type="button"
              aria-pressed={row.id === selected}
              onClick={() => actions.selectNode(row.id)}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2.5 text-left aria-pressed:font-[550]"
            >
              <span className="truncate">{name}</span>
            </button>
            <IconButton
              label="Move up"
              title="Move up"
              onClick={() => move(index, index - 1)}
            >
              <ArrowUp className="size-3" />
            </IconButton>
            <IconButton
              label="Move down"
              title="Move down"
              onClick={() => move(index, index + 1)}
            >
              <ArrowDown className="size-3" />
            </IconButton>
            <IconButton
              label={remove}
              title={remove}
              onClick={() => actions.delete(row.id)}
            >
              <Trash2 className="size-3" />
            </IconButton>
          </div>
        );
      })}
      {rows.length === 0 && (
        <p className="px-2.5 text-(--fr-text-muted)">
          No {plural.toLowerCase()} yet.
        </p>
      )}
    </PanelSection>
  );
}
