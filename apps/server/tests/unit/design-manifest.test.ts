import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  componentInstanceBlock,
  type DesignManifest,
  designManifestSchema,
  designRecordSchema,
  pageComponentNames,
} from "@repo/contracts";
import {
  buildDesignManifest,
  repoRoot,
  unlistedBlocks,
} from "../../scripts/design-manifest.js";
import { pageLinks, pageNodes } from "../../src/modules/design/service.js";

// Built once from the real code: a block, UI kit component or route the
// generator stops finding fails here.
let built: DesignManifest | undefined;
function manifest() {
  built ??= buildDesignManifest();
  return built;
}
const byId = (id: string) => manifest().records.find((r) => r.id === id);

test("the manifest lists every block a page can hold, with its file and line", () => {
  const parsed = designManifestSchema.parse(manifest());
  for (const name of pageComponentNames) {
    if (unlistedBlocks.has(name)) continue;
    const record = byId(`block:${name}`);
    assert.ok(record, `block ${name} is in the manifest`);
    assert.equal(record.kind, "block");
    assert.match(record.file, /^apps\/web\/src\/.+\.tsx?$/);
    assert.ok(record.line > 0);
    assert.ok(existsSync(join(repoRoot, record.file)), record.file);
  }
  // Labels come from the block's own definition.
  assert.equal(byId("block:SiteNav")?.name, "Navigation");
  assert.equal(byId("block:PricingPlans")?.name, "Pricing plans");
  assert.equal(byId("block:SplitTest")?.group, "Experiments");
  // Props come from the component's own props type.
  assert.ok(
    byId("block:PricingPlans")?.props.some((prop) => prop.name === "plans"),
  );
  // The catalogue's description and example, where it has one.
  assert.ok(byId("block:PageHero")?.about);
  assert.equal(byId("block:PageHero")?.example, true);
  assert.ok(parsed.records.length > 300);
});

test("a component instance isn't a site block: drawn alone, it's an empty frame", () => {
  assert.ok(unlistedBlocks.has(componentInstanceBlock));
  assert.equal(byId(`block:${componentInstanceBlock}`), undefined);
  assert.equal(
    manifest().records.some((record) => record.code === componentInstanceBlock),
    false,
  );
});

test("the manifest lists every component the UI kit exports", () => {
  const components = join(repoRoot, "packages/ui/src/components");
  const exported = new Set<string>();
  for (const file of readdirSync(components)) {
    const text = readFileSync(join(components, file), "utf8");
    for (const match of text.matchAll(/export (?:function|const) ([A-Z]\w*)/g))
      exported.add(match[1] as string);
    for (const match of text.matchAll(/export \{([^}]+)\}/g))
      for (const name of (match[1] as string).split(","))
        if (/^\s*[A-Z]/.test(name) && !/^\s*type\s/.test(name))
          exported.add(
            name
              .trim()
              .split(/\s+as\s+/)
              .pop() as string,
          );
  }
  for (const name of ["Panel", "Feedback", "ConfirmAction"]) exported.add(name);
  for (const name of exported) {
    const record = byId(`ui:${name}`);
    assert.ok(record, `ui ${name} is in the manifest`);
    assert.match(record.file, /^packages\/ui\/src\//);
  }
  // Helpers that aren't components stay out.
  assert.equal(byId("ui:cn"), undefined);
  assert.equal(byId("ui:buttonVariants"), undefined);
  // Uses count the app's files that import it.
  assert.ok((byId("ui:Button")?.uses ?? 0) > 20);
  assert.ok(byId("ui:Button")?.props.some((prop) => prop.name === "variant"));
  // A union of literals is listed whole for the props panel (PRD 108,
  // part B), even where its type string is cut short.
  const prop = (id: string, name: string) =>
    byId(id)?.props.find((each) => each.name === name);
  assert.ok(prop("ui:Button", "variant")?.values?.includes("primary"));
  assert.ok(prop("ui:Button", "size")?.values?.includes("icon"));
  assert.match(prop("ui:Badge", "variant")?.type ?? "", /…$/);
  assert.ok(prop("ui:Badge", "variant")?.values?.includes("warning"));
  // Through an alias too; a boolean or a node is no list.
  assert.deepEqual(prop("ui:Input", "inputSize")?.values, ["default", "lg"]);
  assert.equal(prop("ui:Button", "block")?.values, undefined);
  assert.equal(prop("ui:Alert", "title")?.values, undefined);
});

test("the manifest lists the app's routes with their addresses and parents", () => {
  const routes = manifest().records.filter((r) => r.kind === "route");
  const paths = new Set(routes.map((route) => route.path));
  for (const path of [
    "/",
    "/$",
    "/sign-in",
    "/sign-up",
    "/forgot-password",
    "/dashboard",
    "/organisation/members",
    "/admin",
    "/admin/pages",
    "/admin/pages/$pageId/edit",
    "/tools/{tool.slug}",
  ])
    assert.ok(paths.has(path), `route ${path}`);
  assert.equal(new Set(routes.map((r) => r.id)).size, routes.length);
  const users = byId("route:/admin/users");
  assert.equal(users?.parent, "route:/admin");
  assert.equal(users?.module, "apps/web/src/features/admin/users.tsx");
  assert.ok(users?.renders.includes("ui:Button"));
  assert.equal(byId("route:/admin/pages/$pageId/edit")?.code, "PageEditor");
  assert.deepEqual(
    byId("route:/admin/pages/$pageId/edit")?.props.map((prop) => prop.name),
    ["pageId"],
  );
  // Every rendered id is a record.
  const ids = new Set(manifest().records.map((r) => r.id));
  for (const route of routes)
    for (const id of route.renders) assert.ok(ids.has(id), id);
});

test("a route lists the routes its page links to by a literal address (PRD 107, part C)", () => {
  const routes = manifest().records.filter((r) => r.kind === "route");
  const ids = new Set(routes.map((route) => route.id));
  // Sign-in links to sign-up and back; Admin → Pages opens the editor.
  assert.ok(byId("route:/sign-in")?.links?.includes("route:/sign-up"));
  assert.ok(byId("route:/sign-up")?.links?.includes("route:/sign-in"));
  assert.ok(
    byId("route:/admin/pages")?.links?.includes(
      "route:/admin/pages/$pageId/edit",
    ),
  );
  let total = 0;
  for (const route of routes)
    for (const id of route.links ?? []) {
      total += 1;
      // Only routes, never itself, and never the root (a layout).
      assert.ok(ids.has(id), `${route.id} links to ${id}`);
      assert.notEqual(id, route.id);
      assert.notEqual(id, "route:__root__");
    }
  assert.ok(total > 50, `${total} links`);
});

test("the manifest lists feature components that have a workshop (PRD 108, part C1)", () => {
  const features = manifest().records.filter((r) => r.kind === "feature");
  assert.ok(features.length >= 20, `${features.length} feature components`);
  assert.equal(new Set(features.map((r) => r.id)).size, features.length);
  const toolbar = byId("feature:ListToolbar");
  assert.equal(toolbar?.file, "apps/web/src/features/admin/list.tsx");
  assert.equal(toolbar?.group, "Admin");
  assert.ok((toolbar?.uses ?? 0) >= 20, "uses count the app's files");
  assert.ok(toolbar?.props.some((prop) => prop.name === "title"));
  // A name more than one file exports gets the folders that tell it apart.
  assert.equal(byId("feature:Tile"), undefined);
  assert.equal(byId("feature:admin.Tile")?.code, "Tile");
  for (const record of features) {
    assert.match(record.id, /^feature:([a-z0-9-]+\.)*[A-Z]\w*$/);
    assert.match(record.file, /^apps\/web\/src\/features\/.+\.tsx$/);
    // Each has a workshop file beside it, and none is the workspace's own.
    assert.ok(
      existsSync(
        join(repoRoot, record.file.replace(/\.tsx$/, ".workshop.tsx")),
      ),
      record.id,
    );
    assert.doesNotMatch(record.file, /\/features\/design\//);
    assert.deepEqual(record.renders, []);
  }
  // A component with no workshop isn't listed, nor is a block or a route's page.
  assert.equal(byId("feature:GlossaryTerms"), undefined);
  const blockFiles = new Set(
    manifest()
      .records.filter((r) => r.kind !== "feature")
      .map((r) => `${r.file}:${r.line}`),
  );
  for (const record of features)
    assert.ok(!blockFiles.has(`${record.file}:${record.line}`), record.id);
  // A route renders the feature components its page imports.
  const users = byId("route:/admin/users");
  for (const id of [
    "feature:ListToolbar",
    "feature:Pager",
    "feature:Inspector",
  ])
    assert.ok(users?.renders.includes(id), id);
});

test("the manifest holds paths and lines, never source code", () => {
  const allowed = new Set(Object.keys(designRecordSchema.shape));
  for (const record of manifest().records) {
    for (const key of Object.keys(record))
      assert.ok(allowed.has(key), `${record.id} has no field ${key}`);
    assert.ok(!record.file.startsWith("/"), "paths are repo-relative");
    // An import statement, not a route's address (/admin/courses/import).
    for (const value of [record.name, record.code, record.group, record.file])
      assert.doesNotMatch(value, /\n|=>|\bimport[\s{(]|\breturn\b/);
    for (const prop of record.props) assert.ok(prop.type.length <= 100);
  }
  const text = JSON.stringify(manifest());
  assert.ok(!text.includes(repoRoot), "no absolute paths");
  // Lines from the files it reads don't appear in it.
  for (const line of [
    "export const resolver = {",
    "const routeTree = root.addChildren([",
    "export const siteResolver: Record<string, UserComponent<never>> = {",
  ])
    assert.ok(!text.includes(line), line);
});

test("a component instance on a page says which component and variant it shows", () => {
  const nodes = pageNodes({
    ROOT: { type: { resolvedName: "Page" }, nodes: ["a", "b", "c"] },
    a: {
      type: { resolvedName: componentInstanceBlock },
      props: { component: "component_stat", variant: "v1" },
      nodes: [],
    },
    b: {
      type: { resolvedName: componentInstanceBlock },
      props: { component: "component_stat", variant: null },
      nodes: [],
    },
    // Stored without its component: the view says it's gone.
    c: { type: { resolvedName: componentInstanceBlock }, props: {}, nodes: [] },
  });
  assert.deepEqual(
    nodes.slice(1).map((node) => [node.block, node.component]),
    [
      [componentInstanceBlock, { id: "component_stat", variant: "v1" }],
      [componentInstanceBlock, { id: "component_stat", variant: null }],
      [componentInstanceBlock, undefined],
    ],
  );
});

test("a page's blocks are listed depth-first, a block used twice twice", () => {
  const nodes = pageNodes({
    ROOT: { type: { resolvedName: "Page" }, nodes: ["a", "b", "c"] },
    a: { type: { resolvedName: "PageHero" }, nodes: [] },
    b: {
      type: { resolvedName: "PricingPlans" },
      nodes: [],
      custom: { displayName: "Plans" },
    },
    c: {
      type: { resolvedName: "Tabs" },
      nodes: [],
      linkedNodes: { one: "d" },
    },
    d: { type: { resolvedName: "PricingPlans" }, nodes: ["a"] },
  });
  assert.deepEqual(
    nodes.map((node) => [node.id, node.block, node.depth, node.parent]),
    [
      ["ROOT", "Page", 0, null],
      ["a", "PageHero", 1, "ROOT"],
      ["b", "PricingPlans", 1, "ROOT"],
      ["c", "Tabs", 1, "ROOT"],
      ["d", "PricingPlans", 2, "c"],
    ],
  );
  assert.equal(nodes[2]?.label, "Plans");
  assert.equal(nodes[2]?.component, undefined);
  assert.deepEqual(pageNodes(null), []);
  assert.deepEqual(pageNodes({ ROOT: { nodes: [] } }), []);
});

test("a page's links: the site addresses its shown blocks link to, each once (PRD 107, part C)", () => {
  const links = pageLinks({
    ROOT: {
      type: { resolvedName: "Page" },
      nodes: ["nav", "cta", "text", "hidden"],
    },
    nav: {
      type: { resolvedName: "SiteNav" },
      props: {
        items: [
          { label: "Pricing", href: "/Pricing/?ref=nav#plans" },
          { label: "Docs", href: "https://docs.example.com" },
          { label: "Blog", children: [{ label: "All", href: "/blog" }] },
          { label: "Mail", href: "mailto:hi@example.com" },
        ],
      },
    },
    cta: {
      type: { resolvedName: "Button" },
      props: { href: "/pricing", label: "See plans" },
    },
    // Formatted text's links, as the site audit reads them.
    text: {
      type: { resolvedName: "Text" },
      props: {
        text: "Read [the guide](/guides/%C3%BCber) or [this](//evil.example)",
        format: "markdown",
      },
    },
    // A hidden block isn't on the page, nor is one no block holds.
    hidden: {
      type: { resolvedName: "Button" },
      hidden: true,
      props: { href: "/hidden" },
    },
    orphan: { type: { resolvedName: "Button" }, props: { href: "/secret" } },
  });
  assert.deepEqual(links, ["/pricing", "/blog", "/guides/über"]);
  assert.deepEqual(pageLinks({ ROOT: { nodes: [] } }), []);
  assert.deepEqual(pageLinks(null), []);
});
