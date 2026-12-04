/*
 * Page-editor blocks registered in code (PRD 105, part C2): how one is
 * defined and what its props panel is made of. The buyer's blocks are in
 * app/blocks.ts, drawn by apps/web/src/app/blocks.tsx; app-blocks.ts holds
 * the checked list. Kept apart from both so the buyer's file can import
 * `defineAppBlock` without a cycle.
 */
import { z } from "zod";

/**
 * The layer a page keeps a block from code in, `{ block, props }`: one name
 * in the editors' resolver whatever the block, so a block removed from code
 * leaves its layer in place (the editor names it, visitors see nothing)
 * instead of breaking the page, and comes back if the block does.
 */
export const appBlockName = "AppBlock";
export const appBlockNames = [appBlockName] as const;

const appBlockLimits = {
  blocks: 100,
  title: 60,
  description: 500,
  /** Props a block, or an item of one of its lists, can have. */
  props: 30,
} as const;

/** app_ then snake_case, as the buyer's agent tools are named. */
export const appBlockKeyPattern = /^app_[a-z0-9_]{1,60}$/;

/**
 * How a text prop is edited: one line (the default), a box with line
 * breaks, Markdown, a link address, an image address or one of the site's
 * icons. The server checks a link's and an image's address as it checks
 * every block's.
 */
export const appBlockTextFields = [
  "text",
  "multiline",
  "markdown",
  "href",
  "image",
  "icon",
] as const;
export type AppBlockTextField = (typeof appBlockTextFields)[number];

declare module "zod" {
  interface GlobalMeta {
    /** A block prop's field in the editor (PRD 105, part C2). */
    field?: AppBlockTextField;
  }
}

// biome-ignore lint/suspicious/noExplicitAny: any object schema, strict or not
type PropsSchema = z.ZodObject<any, any>;

export type AppBlockDefinition<
  Name extends string = string,
  Props extends PropsSchema = PropsSchema,
> = {
  /** app_ then snake_case: how pages, agents and Admin → Developers name it. */
  name: Name;
  /** Its name in Insert and Layers, like "Quote". */
  title: string;
  /** What it's for, for agents (list_blocks) and Admin → Developers. */
  description: string;
  /** Its props; the Style panel is made from them. */
  props: Props;
  /**
   * What Insert adds, and agents' example. Without one, the props' defaults,
   * so every prop then needs a default or to be optional.
   */
  example?: z.input<Props>;
};

/** A block for the page editor, drawn by the view of the same name. */
export function defineAppBlock<
  const Name extends `app_${string}`,
  Props extends PropsSchema,
>(block: AppBlockDefinition<Name, Props>) {
  return block;
}

/**
 * One field of a block's Style panel, from its props. `optional`: the prop
 * may be left out (it's optional or has a default), so an image can be
 * cleared.
 */
export type AppBlockField = {
  key: string;
  label: string;
  optional?: true;
} & (
  | { kind: AppBlockTextField }
  | { kind: "number"; min?: number; max?: number; integer?: true }
  | { kind: "toggle"; fallback: boolean }
  | { kind: "choice"; options: [value: string, label: string][] }
  | {
      kind: "list";
      fields: AppBlockField[];
      /** A new item. */
      make: Record<string, unknown>;
      max?: number;
    }
);

/** "rating" → "Rating", "photoUrl" → "Photo url", "dark_mode" → "Dark mode". */
function sentenceCase(key: string) {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type Wrapped = {
  schema: z.ZodType;
  label?: string;
  field?: AppBlockTextField;
  fallback?: unknown;
};

/** A prop's schema without optional, default and nullable around it. */
function unwrap(schema: z.ZodType): Wrapped {
  const out: Wrapped = { schema };
  let current: z.ZodType = schema;
  for (let depth = 0; depth < 10; depth++) {
    const meta = current.meta();
    out.label ??= meta?.title ?? meta?.description;
    out.field ??= meta?.field;
    const def = current.def as unknown as {
      type: string;
      innerType?: z.ZodType;
      defaultValue?: unknown;
    };
    if (def.type === "default" || def.type === "prefault")
      out.fallback ??= def.defaultValue;
    if (
      !["optional", "default", "prefault", "nullable", "readonly"].includes(
        def.type,
      ) ||
      !def.innerType
    )
      break;
    current = def.innerType;
  }
  out.schema = current;
  return out;
}

/** A list's most items (z.array(...).max), if it has one. */
const maxLength = (schema: z.ZodType) => {
  for (const each of schema.def.checks ?? []) {
    const def = each._zod.def as { check: string; maximum?: number };
    if (def.check === "max_length") return def.maximum;
  }
  return undefined;
};

const supported =
  "text (z.string), a number, true or false (z.boolean), one of a list (z.enum) or a list of items (z.array of z.object)";

function fieldsOf(
  shape: Record<string, z.ZodType>,
  where: string,
  nested: boolean,
): AppBlockField[] {
  const keys = Object.keys(shape);
  if (keys.length > appBlockLimits.props)
    throw new Error(
      `${where} has ${keys.length} props: a block takes up to ${appBlockLimits.props}`,
    );
  return keys.map((key): AppBlockField => {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key))
      throw new Error(
        `${where}'s prop "${key}" needs a plain name: letters, digits and _, up to 40`,
      );
    const prop = unwrap(shape[key] as z.ZodType);
    const base = {
      key,
      label: prop.label ?? sentenceCase(key),
      ...((shape[key] as z.ZodType).safeParse(undefined).success
        ? { optional: true as const }
        : {}),
    };
    const type = prop.schema.def.type;
    if (prop.field && type !== "string")
      throw new Error(
        `${where}'s prop "${key}" has field "${prop.field}", which is for text props`,
      );
    if (type === "string") return { ...base, kind: prop.field ?? "text" };
    if (type === "number") {
      const number = prop.schema as z.ZodNumber;
      return {
        ...base,
        kind: "number",
        ...(Number.isFinite(number.minValue)
          ? { min: number.minValue as number }
          : {}),
        ...(Number.isFinite(number.maxValue)
          ? { max: number.maxValue as number }
          : {}),
        ...(number.isInt ? { integer: true as const } : {}),
      };
    }
    if (type === "boolean")
      return { ...base, kind: "toggle", fallback: prop.fallback === true };
    if (type === "enum") {
      const values = (prop.schema as z.ZodEnum).options.map(String);
      return {
        ...base,
        kind: "choice",
        options: values.map((value) => [value, sentenceCase(value)]),
      };
    }
    if (type === "array" && !nested) {
      const item = unwrap((prop.schema as z.ZodArray<z.ZodType>).element);
      if (item.schema.def.type !== "object")
        throw new Error(
          `${where}'s prop "${key}" is a list of something other than items: use z.array(z.object({ ... }))`,
        );
      const itemShape = (item.schema as PropsSchema).shape as Record<
        string,
        z.ZodType
      >;
      const fields = fieldsOf(itemShape, `${where}'s "${key}" items`, true);
      const max = maxLength(prop.schema);
      return {
        ...base,
        kind: "list",
        fields,
        make: Object.fromEntries(
          Object.keys(itemShape).map((itemKey, index) => [
            itemKey,
            blank(unwrap(itemShape[itemKey] as z.ZodType), fields[index]),
          ]),
        ),
        ...(max === undefined ? {} : { max }),
      };
    }
    throw new Error(
      `${where}'s prop "${key}" is ${nested && type === "array" ? "a list inside a list" : `a ${type}`}: a block's props are ${supported}`,
    );
  });
}

/** What a new list item starts with for one of its props. */
function blank(prop: Wrapped, field: AppBlockField | undefined): unknown {
  if (prop.fallback !== undefined) return structuredClone(prop.fallback);
  switch (field?.kind) {
    case "number":
      return field.min ?? 0;
    case "toggle":
      return false;
    case "choice":
      return field.options[0]?.[0] ?? "";
    default:
      return "";
  }
}

/** A checked block: its Style panel's fields and what Insert adds. */
type DescribedAppBlock = {
  fields: AppBlockField[];
  initial: Record<string, unknown>;
};

/**
 * Checks each block (its name, title, props and example) and describes it,
 * throwing with the block's name at the first thing wrong, so a bad block
 * fails the build and every test rather than a page.
 */
export function describeAppBlocks(
  blocks: readonly AppBlockDefinition[],
): Map<string, DescribedAppBlock> {
  if (blocks.length > appBlockLimits.blocks)
    throw new Error(`Register up to ${appBlockLimits.blocks} blocks`);
  const out = new Map<string, DescribedAppBlock>();
  for (const block of blocks) {
    const where = `The block ${String(block.name)}`;
    if (!appBlockKeyPattern.test(block.name))
      throw new Error(
        `${where} needs a name of app_ and then snake_case, like app_quote`,
      );
    if (out.has(block.name))
      throw new Error(`Two blocks are named ${block.name}`);
    const title = block.title.trim();
    if (!title || title.length > appBlockLimits.title)
      throw new Error(
        `${where} needs a title of 1 to ${appBlockLimits.title} characters`,
      );
    if (block.description.length > appBlockLimits.description)
      throw new Error(
        `${where}'s description is longer than ${appBlockLimits.description} characters`,
      );
    if (!(block.props instanceof z.ZodObject))
      throw new Error(`${where}'s props must be a z.object({ ... })`);
    const fields = fieldsOf(
      block.props.shape as Record<string, z.ZodType>,
      where,
      false,
    );
    const initial = block.props.safeParse(block.example ?? {});
    if (!initial.success)
      throw new Error(
        block.example === undefined
          ? `${where} needs an example, or a default for every prop that isn't optional (${initial.error.issues[0]?.path.join(".")})`
          : `${where}'s example doesn't fit its props: ${initial.error.issues[0]?.path.join(".")}: ${initial.error.issues[0]?.message}`,
      );
    out.set(block.name, {
      fields,
      initial: initial.data as Record<string, unknown>,
    });
  }
  return out;
}
