import assert from "node:assert/strict";
import test from "node:test";
import {
  type AppBlockDefinition,
  appBlockFields,
  appBlockInitial,
  appBlockName,
  appBlocks,
  buildContent,
  defineAppBlock,
  describeAppBlocks,
  importBlockNames,
  importPageInputSchema,
  importSectionSchema,
  oldSiteImages,
  type PageContent,
  pageComponentNames,
  pageContentInputSchema,
  pageContentSchema,
  siteBlockNames,
  starterPageContent,
  unsafeAppBlockText,
  unsafeContentLink,
} from "@repo/contracts";
import { z } from "zod";

// PRD 105, part C2: page-editor blocks registered in code. The example is
// packages/contracts/src/app/blocks.ts; saving one through the API, the
// agents' tools and Admin → Developers are tested against a database in
// tests/integration/app-blocks.test.ts, and drawing one in the web app's
// tests (ssr-app-blocks.test.tsx, e2e app-blocks.spec.ts).

const quote = appBlocks.find((block) => block.name === "app_quote");
assert.ok(quote, "the example block is registered");

/** A page holding one AppBlock layer with these props. */
function pageWith(props: Record<string, unknown>): PageContent {
  const page = starterPageContent("Blocks");
  page.block = {
    type: { resolvedName: appBlockName },
    isCanvas: false,
    props,
    displayName: appBlockName,
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "ROOT",
  };
  page.ROOT?.nodes.push("block");
  return page;
}

/** What a save of `content` is refused for. */
const issues = (content: unknown) => {
  const checked = pageContentInputSchema.safeParse(content);
  return checked.success
    ? []
    : checked.error.issues.map((each) => each.message);
};

test("the example block describes its Style panel from its props", () => {
  assert.deepEqual(
    appBlockFields(quote).map(({ key, label, kind }) => [key, label, kind]),
    [
      ["quote", "Quote", "multiline"],
      ["name", "Name", "text"],
      ["role", "Role", "text"],
      ["photo", "Photo", "image"],
      ["tone", "Tone", "choice"],
      ["rating", "Stars", "number"],
    ],
  );
  const rating = appBlockFields(quote).find((field) => field.key === "rating");
  assert.deepEqual(rating, {
    key: "rating",
    label: "Stars",
    optional: true,
    kind: "number",
    min: 0,
    max: 5,
    integer: true,
  });
  const tone = appBlockFields(quote).find((field) => field.key === "tone");
  assert.deepEqual(tone && "options" in tone && tone.options, [
    ["light", "Light"],
    ["dark", "Dark"],
  ]);
  // What Insert adds: the example with the defaults it left out.
  assert.equal(appBlockInitial(quote).photo, "");
  assert.equal(appBlockInitial(quote).rating, 5);
  // Each call is a copy, so one insert never changes the next.
  (appBlockInitial(quote) as { name: string }).name = "Changed";
  assert.notEqual(appBlockInitial(quote).name, "Changed");
});

test("blocks are a section layer the server checks, beside the starter's names", () => {
  assert.ok((pageComponentNames as readonly string[]).includes(appBlockName));
  // No starter block takes the prefix, so a buyer's never clashes.
  for (const name of [...siteBlockNames, ...importBlockNames])
    assert.ok(!name.startsWith("app_"), name);
  // Insert's props save as they are.
  assert.deepEqual(
    issues(pageWith({ block: "app_quote", props: appBlockInitial(quote) })),
    [],
  );
});

test("a save is refused when a block's props don't fit its schema", () => {
  const props = appBlockInitial(quote);
  assert.deepEqual(
    issues(pageWith({ block: "app_quote", props: { ...props, rating: 9 } })),
    ["The Quote block's rating: Too big: expected number to be <=5"],
  );
  assert.match(
    issues(pageWith({ block: "app_quote", props: { role: "CEO" } }))[0] ?? "",
    /^The Quote block's quote: /,
  );
  assert.match(
    issues(
      pageWith({ block: "app_quote", props: { ...props, tone: "red" } }),
    )[0] ?? "",
    /^The Quote block's tone: /,
  );
  // An image prop's address is checked like every block's, whatever its key.
  assert.deepEqual(
    issues(
      pageWith({
        block: "app_quote",
        props: { ...props, photo: "javascript:alert(1)" },
      }),
    ),
    ["Links must start with https://, /, mailto: or #"],
  );
  // The layer needs a block's name.
  assert.deepEqual(issues(pageWith({ props })), [
    "A block from code is named app_ and then snake_case",
  ]);
  assert.deepEqual(issues(pageWith({ block: "Quote", props })), [
    "A block from code is named app_ and then snake_case",
  ]);
  // Every write of a tree runs the same check: a component's, a
  // translation's, an experiment's.
  assert.equal(
    unsafeContentLink(
      pageWith({ block: "app_quote", props: { ...props, rating: 9 } }),
    ),
    "The Quote block's rating: Too big: expected number to be <=5",
  );
});

test("reading a page doesn't check its blocks' props, which code can change", () => {
  // Saved before the schema tightened: it still renders (the block draws
  // nothing) and opens in the editor, which says what to fix.
  const stale = pageWith({
    block: "app_quote",
    props: { quote: "Hi", name: "Sam", rating: 9 },
  });
  assert.equal(pageContentSchema.safeParse(stale).success, true);
  assert.equal(pageContentInputSchema.safeParse(stale).success, false);
});

test("a block removed from code keeps saving, with every block's own checks", () => {
  assert.deepEqual(
    issues(pageWith({ block: "app_gone", props: { anything: "kept" } })),
    [],
  );
  // Its props still get the checks every layer's do.
  assert.deepEqual(
    issues(
      pageWith({ block: "app_gone", props: { href: "javascript:alert(1)" } }),
    ),
    ["Links must start with https://, /, mailto: or #"],
  );
});

test("a block's layout is a section's: spacing and visibility only", () => {
  const props = appBlockInitial(quote);
  assert.deepEqual(
    issues(
      pageWith({
        block: "app_quote",
        props,
        style: { desktop: { paddingTop: 48 }, phone: { display: "none" } },
      }),
    ),
    [],
  );
  assert.deepEqual(
    issues(
      pageWith({
        block: "app_quote",
        props,
        style: { desktop: { color: "red" } },
      }),
    ),
    ["Element block has an unsupported style"],
  );
});

test("agents import a page with a block from code, checked against its schema", () => {
  const section = importSectionSchema.parse({
    block: "app_quote",
    props: { quote: "It just works.", name: "Sam" },
  });
  assert.deepEqual(section, {
    block: appBlockName,
    props: {
      block: "app_quote",
      props: {
        quote: "It just works.",
        name: "Sam",
        role: "",
        photo: "",
        tone: "light",
        rating: 5,
      },
    },
  });
  const content = pageContentInputSchema.safeParse(buildContent([section]));
  assert.equal(content.success, true);
  const refused = importSectionSchema.safeParse({
    block: "app_quote",
    props: { quote: "Hi", name: "Sam", rating: -1 },
  });
  assert.equal(refused.success, false);
  assert.deepEqual(
    refused.error?.issues.map((issue) => [issue.path.join("."), issue.message]),
    [["props.rating", "app_quote: Too small: expected number to be >=0"]],
  );
  // Only blocks in code: a name that isn't one is refused as any other.
  assert.equal(
    importSectionSchema.safeParse({ block: "app_gone", props: {} }).success,
    false,
  );
});

const block = (
  definition: Partial<AppBlockDefinition> & { props?: z.ZodObject },
): AppBlockDefinition => ({
  name: "app_test",
  title: "Test",
  description: "",
  props: z.object({ text: z.string().default("") }),
  ...definition,
});

const refusal = (definitions: AppBlockDefinition[]) => {
  try {
    describeAppBlocks(definitions);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
};

test("each block is checked once, naming it, before any page is", () => {
  assert.equal(refusal([block({})]), null);
  assert.equal(
    refusal([block({ name: "Quote" })]),
    "The block Quote needs a name of app_ and then snake_case, like app_quote",
  );
  assert.equal(
    refusal([block({}), block({})]),
    "Two blocks are named app_test",
  );
  assert.equal(
    refusal([block({ title: " " })]),
    "The block app_test needs a title of 1 to 60 characters",
  );
  assert.equal(
    refusal([block({ props: z.object({ when: z.date() }) })]),
    `The block app_test's prop "when" is a date: a block's props are text (z.string), a number, true or false (z.boolean), one of a list (z.enum) or a list of items (z.array of z.object)`,
  );
  assert.equal(
    refusal([
      block({
        props: z.object({
          rows: z.array(z.object({ cells: z.array(z.object({})) })),
        }),
      }),
    ]),
    `The block app_test's "rows" items's prop "cells" is a list inside a list: a block's props are text (z.string), a number, true or false (z.boolean), one of a list (z.enum) or a list of items (z.array of z.object)`,
  );
  assert.equal(
    refusal([block({ props: z.object({ tags: z.array(z.string()) }) })]),
    `The block app_test's prop "tags" is a list of something other than items: use z.array(z.object({ ... }))`,
  );
  assert.equal(
    refusal([
      block({ props: z.object({ size: z.number().meta({ field: "image" }) }) }),
    ]),
    `The block app_test's prop "size" has field "image", which is for text props`,
  );
  assert.match(
    refusal([block({ props: z.object({ text: z.string() }) })]) ?? "",
    /^The block app_test needs an example, or a default for every prop that isn't optional \(text\)$/,
  );
  assert.match(
    refusal([
      block({
        props: z.object({ text: z.string().max(3) }),
        example: { text: "Too long" },
      }),
    ]) ?? "",
    /^The block app_test's example doesn't fit its props: text: /,
  );
  assert.equal(
    refusal([
      block({
        props: z.object(
          Object.fromEntries(
            Array.from({ length: 31 }, (_, index) => [
              `p${index}`,
              z.string().default(""),
            ]),
          ),
        ),
      }),
    ]),
    "The block app_test has 31 props: a block takes up to 30",
  );
});

/** A block with a list of items, and Markdown and link props in them. */
const cards = defineAppBlock({
  name: "app_cards",
  title: "Cards",
  description: "Cards in a row.",
  props: z.object({
    heading: z.string().default(""),
    wide: z.boolean().default(true),
    cards: z
      .array(
        z.object({
          title: z.string(),
          body: z.string().meta({ field: "markdown" }),
          href: z.string().meta({ field: "href" }),
          size: z.enum(["s", "l"]),
          count: z.number().min(1),
          featured: z.boolean().default(false),
        }),
      )
      .max(6)
      .default([]),
  }),
});
test("lists of items get their own fields, a blank item and their limit", () => {
  const described = describeAppBlocks([cards]).get("app_cards");
  assert.ok(described);
  const [heading, wide, list] = described.fields;
  assert.deepEqual(heading, {
    key: "heading",
    label: "Heading",
    optional: true,
    kind: "text",
  });
  assert.deepEqual(wide, {
    key: "wide",
    label: "Wide",
    optional: true,
    kind: "toggle",
    fallback: true,
  });
  assert.ok(list?.kind === "list");
  assert.equal(list.max, 6);
  assert.deepEqual(
    list.fields.map((field) => field.kind),
    ["text", "markdown", "href", "choice", "number", "toggle"],
  );
  assert.deepEqual(list.make, {
    title: "",
    body: "",
    href: "",
    size: "s",
    count: 1,
    featured: false,
  });
  assert.deepEqual(described.initial, { heading: "", wide: true, cards: [] });
});

test("a block's links, images and Markdown are checked by field, in its lists too", () => {
  const fields = describeAppBlocks([cards]).get("app_cards")?.fields ?? [];
  const card = {
    title: "One",
    body: "Read [more](/more)",
    href: "/one",
    size: "s",
    count: 1,
  };
  assert.equal(
    unsafeAppBlockText(fields, { heading: "", cards: [card] }),
    null,
  );
  assert.equal(
    unsafeAppBlockText(fields, {
      cards: [card, { ...card, body: "[Click](javascript:alert(1))" }],
    }),
    "A link can't go to a javascript: address. Use a page on this site, an https:// address, mailto: or tel:.",
  );
  assert.equal(
    unsafeAppBlockText(fields, {
      cards: [{ ...card, href: "javascript:alert(1)" }],
    }),
    "Links must start with https://, /, mailto: or #",
  );
});

test("an imported block's image paths are the old site's, and flagged until replaced", () => {
  const page = {
    sourceUrl: "https://old.example/customers",
    title: "Customers",
    slug: "customers",
    sections: [
      {
        block: "app_quote",
        props: { quote: "Hi", name: "Sam", photo: "/wp-content/sam.jpg" },
      },
    ],
  };
  const [section] = importPageInputSchema.parse(page).sections;
  assert.deepEqual(section?.props, {
    block: "app_quote",
    props: {
      quote: "Hi",
      name: "Sam",
      role: "",
      photo: "https://old.example/wp-content/sam.jpg",
      tone: "light",
      rating: 5,
    },
  });
  // An http:// site's images can't load here.
  const refused = importPageInputSchema.safeParse({
    ...page,
    sourceUrl: "http://old.example/customers",
  });
  assert.deepEqual(
    refused.error?.issues.map((issue) => [issue.path.join("."), issue.message]),
    [
      [
        "sections.0.props.photo",
        "app_quote: /wp-content/sam.jpg is on an http:// site, so it can't load here. Use the image's https:// address.",
      ],
    ],
  );
  // The editor lists it with the page's other images on another site.
  assert.deepEqual(
    oldSiteImages(
      pageWith({
        block: "app_quote",
        props: {
          ...appBlockInitial(quote),
          photo: "https://cdn.old.example/sam.jpg",
        },
      }),
      ["https://example.com"],
    ),
    [
      {
        nodeId: "block",
        src: "https://cdn.old.example/sam.jpg",
        host: "cdn.old.example",
        block: appBlockName,
      },
    ],
  );
});
