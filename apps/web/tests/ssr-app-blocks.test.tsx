// @vitest-environment node
/*
 * Page-editor blocks registered in code (PRD 105, part C2), drawn by the
 * real server bundle: a page holding the example quote renders it with its
 * props (defaults filled in), and a block taken out of code or holding
 * props its schema refuses renders nothing for visitors, leaving the rest
 * of the page, as does a view that throws. The Style panel's fields come
 * from the block's schema.
 */
import {
  appBlockFields,
  appBlockInitial,
  appBlockName,
  appBlocks,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it, vi } from "vitest";
import { render } from "../src/entry-server";
import { panelFields } from "../src/features/app-blocks/fields";

// The example's view, made to throw for one name, as a bug in a buyer's
// view would.
vi.mock("../src/app/blocks", async (importOriginal) => {
  const { appBlockViews } =
    await importOriginal<typeof import("../src/app/blocks")>();
  const Quote = appBlockViews.app_quote;
  return {
    appBlockViews: {
      app_quote: (props: Parameters<typeof Quote>[0]) => {
        if (props.name === "Throws") throw new Error("A bug in the view");
        return <Quote {...props} />;
      },
    },
  };
});

const quote = appBlocks.find((block) => block.name === "app_quote");
if (!quote) throw new Error("The example block isn't registered");

function stored(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: "2026-12-04T10:00:00.000Z",
  };
}

/** A published page with an AppBlock layer for each of these props. */
function pageHolding(...layers: Record<string, unknown>[]) {
  const content = starterPageContent("Customers");
  layers.forEach((props, index) => {
    content[`block${index}`] = {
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
    content.ROOT?.nodes.push(`block${index}`);
  });
  return {
    slug: "customers",
    title: "Customers",
    description: "What customers say.",
    content,
    publishedAt: "2026-12-04T10:00:00.000Z",
  };
}

async function renderPage(page: ReturnType<typeof pageHolding>) {
  const result = await render({
    url: "/customers",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (
        parsed.pathname === "/api/pages" &&
        parsed.searchParams.get("path") === "/customers"
      )
        return Response.json({
          page,
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
          personalised: false,
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  expect(result.status).toBe(200);
  return result.html;
}

describe("blocks from code on the server", () => {
  it("draws the buyer's view with the block's props", async () => {
    const html = await renderPage(
      pageHolding({
        block: "app_quote",
        props: {
          quote: "It just works.\nEvery time.",
          name: "Sam Okafor",
          tone: "dark",
          rating: 3,
        },
      }),
    );
    expect(html).toContain("It just works.\nEvery time.");
    expect(html).toContain("Sam Okafor");
    expect(html).toContain('aria-label="3 out of 5 stars"');
    // In a section, as the built-in blocks are (inside the Suspense
    // boundary a throwing view leaves empty).
    expect(html).toMatch(/<section[^>]*>(\s|<!--\$-->)*<figure/);
    // An empty role and photo, the defaults, draw nothing.
    expect(html).not.toContain('class="size-12');
  });

  it("draws what Insert adds", async () => {
    const html = await renderPage(
      pageHolding({ block: "app_quote", props: appBlockInitial(quote) }),
    );
    expect(html).toContain("Priya Shah");
    expect(html).toContain("Head of growth, Northwind");
    expect(html).toContain('aria-label="5 out of 5 stars"');
  });

  it("draws nothing for a block gone from code or props that don't fit", async () => {
    const html = await renderPage(
      pageHolding(
        { block: "app_gone", props: { quote: "Gone words" } },
        {
          block: "app_quote",
          props: { quote: "Too many stars", name: "Sam", rating: 9 },
        },
        { block: "app_quote", props: { quote: "Still here", name: "Ana" } },
      ),
    );
    expect(html).not.toContain("Gone words");
    expect(html).not.toContain("Too many stars");
    expect(html).not.toContain('role="note"');
    expect(html).not.toContain("isn't in your code");
    // The rest of the page still renders.
    expect(html).toContain("Still here");
  });

  it("draws nothing for a view that throws, and the rest of the page", async () => {
    const html = await renderPage(
      pageHolding(
        {
          block: "app_quote",
          props: { quote: "Broken words", name: "Throws" },
        },
        { block: "app_quote", props: { quote: "Still here", name: "Ana" } },
      ),
    );
    expect(html).not.toContain("Broken words");
    expect(html).toContain("Still here");
  });
});

describe("a block's Style panel", () => {
  it("is made from its schema, keyed under the layer's props", () => {
    expect(panelFields(appBlockFields(quote), "props.")).toEqual([
      { type: "text", key: "props.quote", label: "Quote", multiline: true },
      { type: "text", key: "props.name", label: "Name" },
      { type: "text", key: "props.role", label: "Role" },
      {
        type: "image",
        key: "props.photo",
        label: "Photo",
        srcOnly: true,
        optional: true,
      },
      {
        type: "choice",
        key: "props.tone",
        label: "Tone",
        options: [
          ["light", "Light"],
          ["dark", "Dark"],
        ],
      },
      {
        type: "number",
        key: "props.rating",
        label: "Stars",
        min: 0,
        max: 5,
        integer: true,
      },
    ]);
  });

  it("gives a list its items' fields and a fresh item each time", () => {
    const [list] = panelFields(
      [
        {
          key: "cards",
          label: "Cards",
          kind: "list",
          fields: [
            { key: "count", label: "Count", kind: "number" },
            { key: "title", label: "Title", kind: "text" },
          ],
          make: { count: 0, title: "" },
          max: 4,
        },
      ],
      "props.",
    );
    if (list?.type !== "list") throw new Error("Not a list");
    expect(list.title).toBe("title");
    expect(list.max).toBe(4);
    expect(list.fields).toEqual([
      {
        type: "number",
        key: "count",
        label: "Count",
        min: Number.MIN_SAFE_INTEGER,
        max: Number.MAX_SAFE_INTEGER,
      },
      { type: "text", key: "title", label: "Title" },
    ]);
    const first = list.make();
    expect(first).toEqual({ count: 0, title: "" });
    expect(list.make()).not.toBe(first);
  });
});

describe("in the page editor", () => {
  it("treats a block's layer as a section, as its Insert name is, so paste, group and components put it on the page", async () => {
    const { pageLevel } = await import("../src/features/editor/insert");
    expect(pageLevel.has(appBlockName)).toBe(true);
    for (const block of appBlocks) expect(pageLevel.has(block.name)).toBe(true);
  });
});
