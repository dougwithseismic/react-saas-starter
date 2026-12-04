/*
 * A block from code's Style panel fields (PRD 105, part C2): the fields
 * contracts made from its props' schema, as the site editor's panel takes
 * them (kit/fields.tsx), keyed under the layer's `props`.
 */
import {
  type AppBlockDefinition,
  type AppBlockField,
  appBlockFields,
  appBlocks,
} from "@repo/contracts";
import type { Field } from "../site/kit/fields";

export function panelFields(fields: AppBlockField[], prefix: string): Field[] {
  return fields.map((field): Field => {
    const key = `${prefix}${field.key}`;
    const { label } = field;
    switch (field.kind) {
      case "text":
        return { type: "text", key, label };
      case "multiline":
        return { type: "text", key, label, multiline: true };
      case "markdown":
        return { type: "markdown", key, label };
      case "href":
        return { type: "href", key, label };
      case "image":
        return {
          type: "image",
          key,
          label,
          srcOnly: true,
          ...(field.optional ? { optional: true } : {}),
        };
      case "icon":
        return { type: "icon", key, label };
      case "number":
        // Unbounded unless the schema bounds it (the panel's own default
        // is 0 to 100).
        return {
          type: "number",
          key,
          label,
          min: field.min ?? Number.MIN_SAFE_INTEGER,
          max: field.max ?? Number.MAX_SAFE_INTEGER,
          ...(field.integer ? { integer: true } : {}),
        };
      case "toggle":
        return { type: "toggle", key, label, fallback: field.fallback };
      case "choice":
        return { type: "choice", key, label, options: field.options };
      default: {
        // A list: its items' fields, one level down.
        const make = field.make;
        return {
          type: "list",
          key,
          label,
          fields: panelFields(field.fields, ""),
          title: field.fields.find((each) => each.kind === "text")?.key,
          make: () => structuredClone(make),
          ...(field.max === undefined ? {} : { max: field.max }),
        };
      }
    }
  });
}

const made = new Map<string, Field[]>(
  appBlocks.map((block) => [
    block.name,
    panelFields(appBlockFields(block), "props."),
  ]),
);

/** A block's fields, made once as the editor loads. */
export const blockPanelFields = (block: AppBlockDefinition): Field[] =>
  made.get(block.name) ?? [];
