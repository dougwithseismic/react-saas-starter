/*
 * Your page-editor blocks (PRD 105, part C2). This file is yours: the
 * quote is the starter's example, to change or delete with its view. A
 * block is a name, a title, a zod schema of its props and an example; its
 * look is a React component of the same name in apps/web/src/app/blocks.tsx.
 * Each appears in the page editor's Insert tab under "Your blocks", with
 * a Style panel made from its props, and renders on the server like the
 * built-in blocks. Agents get it from list_blocks and can import pages with
 * it; Admin → Developers lists it with the pages using it.
 *
 * Props can be text (z.string(), with `.meta({ field })` for "multiline",
 * "markdown", "href", "image" or "icon"), numbers, true or false, one of a
 * list (z.enum) and lists of items (z.array(z.object({ ... }))). Name a
 * prop's field with `.meta({ title: "Photo" })`; otherwise it's the key in
 * sentence case. The server checks every save against the schema, so give
 * a prop you add later a default, or the pages already using the block
 * won't save until someone fills it in. Removing a block leaves its layers
 * on the pages that use it: the editor says it's gone, visitors see nothing
 * there, and it's back when the block is.
 *
 * Docs: /docs/hooks, and docs/handbook/42-hooks.md.
 */
import { z } from "zod";
import { defineAppBlock } from "../app-block-define.js";

/** A customer's words, with their name, role, photo and a star rating. */
export const quote = defineAppBlock({
  name: "app_quote",
  title: "Quote",
  description:
    "A customer's words in large type, with their name, their role, an optional photo and a rating out of five, on a light or dark band.",
  props: z.object({
    quote: z.string().max(400).meta({ field: "multiline" }),
    name: z.string().max(80),
    role: z.string().max(80).default(""),
    photo: z.string().max(2000).default("").meta({ field: "image" }),
    tone: z.enum(["light", "dark"]).default("light"),
    rating: z.number().int().min(0).max(5).default(5).meta({ title: "Stars" }),
  }),
  example: {
    quote:
      "We moved our marketing site over in an afternoon, and the team has shipped a page a week since.",
    name: "Priya Shah",
    role: "Head of growth, Northwind",
    tone: "light",
    rating: 5,
  },
});

export const appBlocks = [quote] as const;
