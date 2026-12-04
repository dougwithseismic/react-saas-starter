/*
 * The buyer's page-editor blocks (PRD 105, part C2), checked once as this
 * module loads: a bad name, prop or example throws here, naming the block,
 * so it fails the build and every test rather than a page.
 */

import type { z } from "zod";
import { appBlocks as defined } from "./app/blocks.js";
import {
  type AppBlockDefinition,
  type AppBlockField,
  type AppBlockTextField,
  appBlockTextFields,
  describeAppBlocks,
} from "./app-block-define.js";

const described = describeAppBlocks(defined);

export const appBlocks = defined;
export type AppBlockKey = (typeof appBlocks)[number]["name"];

/** A block from code by its name, if it's still in code. */
export function appBlockOf(key: unknown): AppBlockDefinition | undefined {
  return typeof key === "string"
    ? appBlocks.find((block) => block.name === key)
    : undefined;
}

/** A block's Style panel fields, made from its props. */
export function appBlockFields(block: AppBlockDefinition): AppBlockField[] {
  return described.get(block.name)?.fields ?? [];
}

/** What Insert adds: the block's example, with its defaults filled in. */
export function appBlockInitial(
  block: AppBlockDefinition,
): Record<string, unknown> {
  return structuredClone(described.get(block.name)?.initial ?? {});
}

/** An AppBlock layer's props for a block: its example unless given props. */
export function appBlockLayer(
  block: AppBlockDefinition,
  props: Record<string, unknown> = appBlockInitial(block),
) {
  return { block: block.name, props };
}

/**
 * A layer's props as its block's schema reads them, defaults filled in, or
 * the first one that doesn't fit: what saving refuses and what the editor
 * shows in the block's place.
 */
export function checkAppBlockProps(
  block: AppBlockDefinition,
  props: unknown,
): { data: Record<string, unknown> } | { where: string; message: string } {
  const checked = block.props.safeParse(props ?? {});
  if (checked.success) return { data: checked.data as Record<string, unknown> };
  const issue = checked.error.issues[0];
  return {
    where: issue?.path.join(".") || "props",
    message: issue?.message ?? "doesn't fit",
  };
}

/**
 * A block's props with each of its text props, its lists' items' too,
 * passed through `each` with its field and path, so addresses and Markdown
 * are checked or rewritten by field whatever the prop is called. `fields`
 * are the block's, from `appBlockFields`.
 */
export function mapAppBlockText(
  fields: AppBlockField[],
  props: Record<string, unknown>,
  each: (
    value: string,
    field: AppBlockTextField,
    path: (string | number)[],
  ) => string,
): Record<string, unknown> {
  const map = (
    level: AppBlockField[],
    values: Record<string, unknown>,
    path: (string | number)[],
  ) => {
    const out = { ...values };
    for (const field of level) {
      const value = values[field.key];
      if (field.kind === "list") {
        if (Array.isArray(value))
          out[field.key] = value.map((item, index) =>
            item && typeof item === "object"
              ? map(field.fields, item as Record<string, unknown>, [
                  ...path,
                  field.key,
                  index,
                ])
              : item,
          );
      } else if (
        typeof value === "string" &&
        (appBlockTextFields as readonly string[]).includes(field.kind)
      )
        out[field.key] = each(value, field.kind as AppBlockTextField, [
          ...path,
          field.key,
        ]);
    }
    return out;
  };
  return map(fields, props, []);
}

/** A block's props once its schema has read them, defaults filled in. */
export type AppBlockPropsOf<Key extends AppBlockKey> = z.output<
  Extract<(typeof appBlocks)[number], { name: Key }>["props"]
>;
