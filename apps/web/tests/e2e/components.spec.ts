import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type ComponentData,
  type ComponentVariantPatch,
  componentIdsIn,
  componentInstanceBlock,
  expandInstances,
  instancesIn,
  type PageComponentName,
  type PageContent,
  patchVariants,
  type SiteComponent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Reusable components (PRD 78). The API is stubbed by a small in-memory
// server: these runs prove the editor's side (make a component from a
// selection, its variants and props, an instance's values, the publish
// prompt) and that the live page shows only what was published. The stub
// expands instances with the contracts' own `expandInstances`, as the
// server does; storage, publishing and the audit are tested against a
// database in apps/server.
const now = "2026-12-02T10:00:00.000Z";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.route("**/api/admin/page-rules?*", (route) =>
    route.fulfill({ json: { rules: [] } }),
  );
  await page.route("**/api/admin/page-templates", (route) =>
    route.fulfill({ json: { templates: [] } }),
  );
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
});

type Node = PageContent[string];
const node = (
  resolvedName: PageComponentName,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  name?: string,
): Node => ({
  type: { resolvedName },
  isCanvas: nodes.length > 0 || resolvedName === "Stack",
  props,
  displayName: resolvedName,
  custom: name ? { displayName: name } : {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

/** A page with a stat card to make a component of. */
function pricing(extra: Record<string, Node> = {}): PageContent {
  const cards = Object.keys(extra).filter((id) => extra[id]?.parent === "hero");
  return {
    ROOT: node("Page", {}, null, ["hero"]),
    hero: node(
      "Section",
      { style: { desktop: { paddingTop: 96, paddingBottom: 96, gap: 24 } } },
      "ROOT",
      ["heading", "card", ...cards],
    ),
    heading: node(
      "Text",
      { text: "Plans for every team", tag: "h1", preset: "h1" },
      "hero",
    ),
    card: node(
      "Stack",
      {
        style: {
          desktop: { padding: 24, gap: 8, background: "var(--card)" },
        },
      },
      "hero",
      ["value", "label"],
      "Stat",
    ),
    value: node(
      "Text",
      { text: "20%", tag: "p", preset: "h2" },
      "card",
      [],
      "Value",
    ),
    label: node(
      "Text",
      { text: "Commission on every paid invoice.", tag: "p" },
      "card",
      [],
      "Label",
    ),
    ...extra,
  } as PageContent;
}

type Stored = SiteComponent & { published: ComponentData | null };

/**
 * The pages and components API, held in memory: a draft and a published
 * copy of each, and the live page drawn from the published ones.
 */
async function stubSite(page: BrowserPage, start: PageContent, live = start) {
  let saves = 0;
  const stamp = () => new Date(Date.parse(now) + ++saves * 1000).toISOString();
  let draft = {
    id: "page_pricing",
    slug: "pricing",
    title: "Pricing",
    description: "",
    status: "published",
    hasUnpublishedChanges: start !== live,
    publishedAt: now,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: start,
  };
  let published = live;
  const components = new Map<string, Stored>();
  const sent: { path: string; body: unknown }[] = [];

  const usage = (id: string) => {
    const instances = Object.values(draft.content).filter(
      (each) =>
        each.type.resolvedName === componentInstanceBlock &&
        (each.props as { component?: string }).component === id,
    ).length;
    const instancesAt = instancesIn(draft.content, id);
    const variants: Record<string, number> = {};
    for (const { variant } of instancesAt)
      if (variant) variants[variant] = (variants[variant] ?? 0) + 1;
    return instances === 0
      ? []
      : [
          {
            id: draft.id,
            title: draft.title,
            path: "/pricing",
            instances,
            variants,
            instancesAt,
            live: componentIdsIn(published).has(id),
          },
        ];
  };
  const shown = ({ published: _, ...component }: Stored) => component;
  // The components whose drafts or published copies hold one (part B2).
  const inside = (id: string) =>
    [...components.values()].flatMap((each) => {
      const instances = instancesIn(each.tree, id).length;
      const live =
        !!each.published && componentIdsIn(each.published.tree).has(id);
      return instances > 0 || live
        ? [{ id: each.id, name: each.name, instances, live }]
        : [];
    });
  const listed = (component: Stored) => ({
    ...shown(component),
    usage: usage(component.id),
    elsewhere: { liveTests: 0, draftTests: 0, audiences: 0, templates: 0 },
    inside: inside(component.id),
  });
  const keep = (component: Stored) => {
    components.set(component.id, component);
    return shown(component);
  };
  const publish = (id: string) => {
    const component = components.get(id);
    if (!component) return;
    const { tree, props, variants } = component;
    components.set(id, {
      ...component,
      published: { tree, props, variants },
      publishedAt: stamp(),
      hasUnpublishedChanges: false,
    });
  };

  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/pages/page_pricing", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: draft });
    const { baseUpdatedAt: _, ...change } = route
      .request()
      .postDataJSON() as Partial<typeof draft> & { baseUpdatedAt?: string };
    sent.push({ path: "page", body: change });
    draft = {
      ...draft,
      ...change,
      hasUnpublishedChanges: true,
      updatedAt: stamp(),
    };
    return route.fulfill({ json: draft });
  });
  await page.route("**/api/admin/pages/page_pricing/publish", (route) => {
    const body = route.request().postDataJSON() as { components?: string[] };
    sent.push({ path: "publish", body });
    for (const id of body.components ?? []) publish(id);
    published = draft.content;
    draft = { ...draft, hasUnpublishedChanges: false, publishedAt: stamp() };
    return route.fulfill({ json: draft });
  });
  await page.route(/\/api\/admin\/pages\/page_pricing\/presence/, (route) =>
    route.fulfill({ json: { people: [], updatedAt: draft.updatedAt } }),
  );

  await page.route("**/api/admin/components", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: { components: [...components.values()].map(listed) },
      });
    const body = route.request().postDataJSON() as Pick<
      SiteComponent,
      "name" | "tree" | "props" | "variants"
    >;
    sent.push({ path: "create", body });
    const at = stamp();
    return route.fulfill({
      json: keep({
        id: `component_${components.size + 1}`,
        name: body.name,
        tree: body.tree,
        props: body.props ?? [],
        variants: body.variants ?? [],
        updatedAt: at,
        updatedBy: "user_e2e",
        publishedAt: null,
        hasUnpublishedChanges: true,
        published: null,
      }),
    });
  });
  await page.route(/\/api\/admin\/components\/[^/]+$/, (route) => {
    const id = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").at(-1) ?? "",
    );
    const component = components.get(id);
    if (!component)
      return route.fulfill({
        status: 404,
        json: { error: { code: "NOT_FOUND", message: "Not found" } },
      });
    if (route.request().method() === "GET")
      return route.fulfill({ json: shown(component) });
    if (route.request().method() === "DELETE") {
      // Detach all and delete: its instances on the page become its
      // published layers (its draft's, never published), as the server's.
      const instances = usage(id)[0]?.instances ?? 0;
      const { tree, props, variants } = component.published ?? component;
      draft = {
        ...draft,
        content: expandInstances(
          draft.content,
          new Map([[id, { tree, props, variants }]]),
          { drafts: false, only: new Set([id]) },
        ),
        updatedAt: stamp(),
      };
      components.delete(id);
      sent.push({ path: "delete", body: id });
      return route.fulfill({
        json: {
          pages: instances ? [{ id: draft.id, title: draft.title }] : [],
          instances,
          elsewhere: {
            liveTests: 0,
            draftTests: 0,
            audiences: 0,
            templates: 0,
          },
        },
      });
    }
    const {
      baseUpdatedAt: _,
      variant,
      ...change
    } = route.request().postDataJSON() as Partial<SiteComponent> & {
      baseUpdatedAt?: string;
      variant?: ComponentVariantPatch;
    };
    sent.push({ path: "update", body: { ...change, variant } });
    // One variant's change, applied as the server applies it.
    const variants = variant
      ? patchVariants(component.variants, variant)
      : undefined;
    if (variants === null)
      return route.fulfill({
        status: 409,
        json: { error: { code: "CONFLICT", message: "Deleted elsewhere" } },
      });
    return route.fulfill({
      json: keep({
        ...component,
        ...change,
        ...(variants ? { variants } : {}),
        updatedAt: stamp(),
        hasUnpublishedChanges: true,
      }),
    });
  });
  await page.route(/\/api\/admin\/components\/[^/]+\/presence/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    return route.fulfill({
      json: {
        people: [],
        updatedAt: components.get(id ?? "")?.updatedAt ?? now,
      },
    });
  });
  await page.route(/\/api\/admin\/components\/[^/]+\/versions$/, (route) =>
    route.fulfill({ json: { versions: [] } }),
  );

  // What visitors get: the published page, its instances drawn from the
  // published components, as the server does.
  await page.context().route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const live = new Map<string, ComponentData>();
      for (const [id, component] of components)
        if (component.published) live.set(id, component.published);
      return route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "",
            content: expandInstances(published, live, { drafts: false }),
            publishedAt: draft.publishedAt,
          },
          header: null,
          footer: null,
        },
      });
    },
  );
  await page.context().route("**/api/site/consent", (route) =>
    route.fulfill({
      json: { mode: "off", regional: false, required: false },
    }),
  );

  return {
    sent,
    draft: () => draft,
    components: () => [...components.values()],
    seed(component: Stored) {
      components.set(component.id, component);
    },
  };
}

const panel = (page: BrowserPage) =>
  page.getByRole("complementary", { name: "Style" });

test("a selection becomes a component with a variant and a prop, and the live page changes only once it's published", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "Drives the editor's side panels, which a phone folds away",
  );
  // The whole flow, two canvases and the live page, in one test: under a
  // full parallel run it takes longer than the default 30 seconds.
  test.setTimeout(60_000);
  const site = await stubSite(page, pricing());
  await page.goto("/admin/pages/page_pricing/edit");
  const canvas = page.locator(".page-editor-frame");
  await expect(
    canvas.getByText("Commission on every paid invoice."),
  ).toBeVisible();

  // Select the card (the label, then its parent) and make it a component.
  await canvas.getByText("Commission on every paid invoice.").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+Alt+KeyK");
  const create = page.getByRole("dialog", { name: "Create component" });
  const name = create.getByRole("textbox", { name: "Component name" });
  await expect(name).toHaveValue("Stat");
  await name.fill("Stat card");
  await create.getByRole("button", { name: "Create component" }).click();
  await expect(create).toBeHidden();

  // The card is now an instance: the page saves it by reference.
  const instancePanel = panel(page);
  await expect(instancePanel.getByText("Stat card")).toBeVisible();
  await expect.poll(() => componentIdsIn(site.draft().content).size).toBe(1);
  const made = site.components()[0];
  expect(made?.name).toBe("Stat card");
  expect(Object.keys(site.draft().content)).not.toContain("value");
  // Nothing on the live page changes before a publish.
  const live = await page.context().newPage();
  await live.goto("/pricing");
  await expect(live.getByText("20%")).toBeVisible();

  // Its own canvas: add a variant, and expose the value as a prop.
  await instancePanel.getByRole("button", { name: "Edit component" }).click();
  const variants = page.getByRole("toolbar", { name: "Variants" });
  await expect(variants).toBeVisible();
  await variants.getByRole("button", { name: "Add variant" }).click();
  const rename = variants.getByRole("textbox", { name: "Variant name" });
  await expect(rename).toBeFocused();
  await rename.fill("Highlighted");
  await rename.press("Enter");
  await expect(variants.getByText("Highlighted")).toBeVisible();
  await expect
    .poll(() => site.components()[0]?.variants.map((each) => each.name))
    .toEqual(["Highlighted"]);
  await variants.getByRole("button", { name: "Default" }).click();
  await canvas.getByText("20%").click();
  await page.getByRole("button", { name: "Expose Text as a prop" }).click();
  await expect
    .poll(() => site.components()[0]?.props.map((each) => each.label))
    .toEqual(["Value"]);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(variants).toBeHidden();

  // Back on the page: the instance takes a value and shows the variant.
  await canvas.getByText("Commission on every paid invoice.").click();
  await expect(instancePanel.getByText("Stat card")).toBeVisible();
  const value = instancePanel.getByRole("textbox", { name: "Value" });
  await value.fill("35%");
  await value.press("Enter");
  await expect(canvas.getByText("35%")).toBeVisible();
  await instancePanel.getByRole("combobox", { name: "Variant" }).click();
  await page.getByRole("option", { name: "Highlighted" }).click();
  await expect
    .poll(() => {
      const instance = Object.values(site.draft().content).find(
        (each) => each.type.resolvedName === componentInstanceBlock,
      );
      return instance?.props;
    })
    .toMatchObject({
      values: { value: "35%" },
      variant: site.components()[0]?.variants[0]?.id,
    });
  await live.reload();
  await expect(live.getByText("20%")).toBeVisible();
  await expect(live.getByText("35%")).toHaveCount(0);

  // Publishing the page asks whether the component goes live with it.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Publish Stat card too?" });
  await expect(ask).toContainText("has never been published");
  await ask.getByRole("button", { name: "Publish page and Stat card" }).click();
  await expect(ask).toBeHidden();
  await expect
    .poll(() => site.sent.find((each) => each.path === "publish")?.body)
    .toEqual({ components: [made?.id] });
  await live.reload();
  await expect(live.getByText("35%")).toBeVisible();
  await expect(
    live.getByText("Commission on every paid invoice."),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("components-published.png"),
  });
});

test("an instance saved without a variant shows Default, in the editor and on the live page", async ({
  page,
}) => {
  const tree: PageContent = {
    ROOT: node("Page", {}, null, ["main"]),
    main: node(
      "Stack",
      { style: { desktop: { padding: 24, background: "var(--card)" } } },
      "ROOT",
      ["figure"],
      "Stat",
    ),
    figure: node("Text", { text: "12", tag: "p" }, "main", [], "Value"),
  } as PageContent;
  const component = {
    id: "component_stat",
    name: "Stat card",
    tree,
    props: [
      {
        key: "value",
        label: "Value",
        kind: "text" as const,
        layer: "figure",
        prop: "text",
      },
    ],
    variants: [],
  };
  // Craft.js drops null props as it saves, so Default has no `variant`.
  const saved = {
    stat: node(
      componentInstanceBlock,
      { component: component.id, values: { value: "48" }, overrides: [] },
      "hero",
    ),
  };
  const content = pricing(saved);
  const site = await stubSite(page, content);
  site.seed({
    ...component,
    updatedAt: now,
    updatedBy: "user_e2e",
    publishedAt: now,
    hasUnpublishedChanges: false,
    published: {
      tree: component.tree,
      props: component.props,
      variants: [],
    },
  });

  await page.goto("/pricing");
  await expect(page.getByText("48", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Commission on every paid invoice."),
  ).toBeVisible();
  // Leaving while the live page still loads its lazy parts makes WebKit
  // fail those imports, which reads as a runtime error.
  await page.waitForLoadState("networkidle");

  await page.goto("/admin/pages/page_pricing/edit");
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.getByText("48", { exact: true })).toBeVisible();
  // The page saves as it was: an edit elsewhere keeps the instance valid.
  await expect(page.getByText("isn't valid")).toHaveCount(0);
});

test("Detach all and delete opens the page at its zoom, never drawing it at 100% first", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "Drives the component's side panel, which a phone folds away",
  );
  const tree: PageContent = {
    ROOT: node("Page", {}, null, ["main"]),
    main: node(
      "Stack",
      { style: { desktop: { padding: 24, background: "var(--card)" } } },
      "ROOT",
      ["figure"],
      "Stat",
    ),
    figure: node("Text", { text: "12", tag: "p" }, "main", [], "Value"),
  } as PageContent;
  const site = await stubSite(
    page,
    pricing({
      stat: node(
        componentInstanceBlock,
        { component: "component_stat", values: {}, overrides: [] },
        "hero",
      ),
    }),
  );
  site.seed({
    id: "component_stat",
    name: "Stat card",
    tree,
    props: [],
    variants: [],
    updatedAt: now,
    updatedBy: "user_e2e",
    publishedAt: now,
    hasUnpublishedChanges: false,
    published: { tree, props: [], variants: [] },
  });
  // The canvas's zoom on every frame the browser draws.
  await page.addInitScript(() => {
    const drawn: string[] = [];
    Object.assign(window, { drawn });
    const sample = () => {
      const frame = document.querySelector<HTMLElement>(".page-editor-frame");
      if (frame) drawn.push(frame.style.zoom);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  const drawn = () =>
    page.evaluate(() => (window as unknown as { drawn: string[] }).drawn);

  await page.goto("/admin/pages/page_pricing/edit?component=component_stat");
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.getByText("12", { exact: true })).toBeVisible();
  // The window is narrower than the desktop frame, so it fits below 100%.
  const fitted = await canvas.evaluate((frame) => frame.style.zoom);
  expect(Number(fitted)).toBeLessThan(1);
  expect(await drawn()).not.toContain("1");

  await page.getByRole("button", { name: "Detach all and delete" }).click();
  const confirm = page.getByRole("alertdialog", {
    name: "Detach all and delete Stat card?",
  });
  await confirm.getByRole("button", { name: "Detach all and delete" }).click();
  await expect(page.getByText("Deleted Stat card")).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Variants" })).toBeHidden();
  await expect(canvas.getByText("12", { exact: true })).toBeVisible();
  expect(site.sent.map((each) => each.path)).toContain("delete");
  // A few more frames, then: the page's canvas opened at the fit, as the
  // component's was, and no frame was drawn at 100% on the way.
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  expect(await canvas.evaluate((frame) => frame.style.zoom)).toBe(fitted);
  expect(await drawn()).not.toContain("1");
});

test("publishing a page says what its component's publish drops", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "One run of the publish prompt is enough",
  );
  const tree: PageContent = {
    ROOT: node("Page", {}, null, ["main"]),
    main: node("Stack", {}, "ROOT", ["figure"], "Stat"),
    figure: node("Text", { text: "12", tag: "p" }, "main", [], "Value"),
  } as PageContent;
  const value = {
    key: "value",
    label: "Value",
    kind: "text" as const,
    layer: "figure",
    prop: "text",
  };
  // The page has an instance its live copy hasn't, and the component a
  // prop for a layer since removed from its main.
  const site = await stubSite(
    page,
    pricing({
      stat: node(
        componentInstanceBlock,
        { component: "component_stat", values: {}, overrides: [] },
        "hero",
      ),
    }),
    pricing(),
  );
  site.seed({
    id: "component_stat",
    name: "Stat card",
    tree,
    props: [
      value,
      { ...value, key: "caption", label: "Caption", layer: "caption" },
    ],
    variants: [],
    updatedAt: now,
    updatedBy: "user_e2e",
    publishedAt: now,
    hasUnpublishedChanges: true,
    published: { tree, props: [value], variants: [] },
  });

  await page.goto("/admin/pages/page_pricing/edit");
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.getByText("12", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Publish Stat card too?" });
  await expect(ask).toContainText(
    "1 prop or variant setting is for a layer that was removed, and goes if it's published with it.",
  );
  await ask.getByRole("button", { name: "Page only" }).click();
  await expect(ask).toBeHidden();
  await expect
    .poll(() => site.sent.find((each) => each.path === "publish")?.body)
    .toEqual({});
});

test("an instance swaps for another component, keeping what fits, and the usage view finds each instance", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "Drives the editor's side panels, which a phone folds away",
  );
  test.setTimeout(60_000);
  const seeded = (
    id: string,
    name: string,
    tree: PageContent,
    variants: ComponentData["variants"],
  ): Stored => {
    const props: ComponentData["props"] = [
      {
        key: "value",
        label: "Value",
        kind: "text",
        layer: "figure",
        prop: "text",
      },
    ];
    return {
      id,
      name,
      tree,
      props,
      variants,
      updatedAt: now,
      updatedBy: "user_e2e",
      publishedAt: now,
      hasUnpublishedChanges: false,
      published: { tree, props, variants },
    };
  };
  const stat = seeded(
    "component_stat",
    "Stat card",
    {
      ROOT: node("Page", {}, null, ["main"]),
      main: node(
        "Stack",
        { style: { desktop: { padding: 24, background: "var(--card)" } } },
        "ROOT",
        ["figure"],
        "Stat",
      ),
      figure: node("Text", { text: "12", tag: "p" }, "main", [], "Value"),
    } as PageContent,
    [
      {
        id: "variant_highlight",
        name: "Highlight",
        draft: false,
        overrides: [],
      },
    ],
  );
  // Its Hover plays on every layer while any part of it is under the mouse.
  const quote = seeded(
    "component_quote",
    "Quote card",
    {
      ROOT: { ...node("Page", {}, null, ["box"]), custom: { states: "whole" } },
      box: node(
        "Stack",
        { style: { desktop: { padding: 32 }, hover: { opacity: 0.9 } } },
        "ROOT",
        ["figure"],
        "Quote",
      ),
      figure: node(
        "Text",
        {
          text: "Said it",
          tag: "p",
          style: {
            desktop: { color: "rgb(0, 0, 0)" },
            hover: { color: "rgb(255, 0, 0)" },
          },
        },
        "box",
        [],
        "Words",
      ),
    } as PageContent,
    [
      {
        id: "variant_quote_highlight",
        name: "highlight",
        draft: false,
        overrides: [],
      },
    ],
  );
  const instance = (
    component: string,
    variant: string | null,
    value: string,
  ): Node =>
    node(
      componentInstanceBlock,
      { component, variant, values: { value }, overrides: [] },
      "hero",
    );
  const site = await stubSite(
    page,
    pricing({
      first: instance(stat.id, "variant_highlight", "48"),
      second: instance(stat.id, null, "7"),
    }),
    pricing({ said: instance(quote.id, null, "Plays as one") }),
  );
  site.seed(stat);
  site.seed(quote);

  // On the live page, hovering the quote's padding plays its words' Hover.
  await page.goto("/pricing");
  const words = page.getByText("Plays as one");
  await expect(words).toHaveCSS("color", "rgb(0, 0, 0)");
  const box = words.locator("xpath=..");
  await box.hover({ position: { x: 4, y: 4 } });
  await expect(words).toHaveCSS("color", "rgb(255, 0, 0)");
  await page.mouse.move(0, 0);
  await page.waitForLoadState("networkidle");

  // Where Stat card is used: each instance, its variant, and Show.
  await page.goto("/admin/pages/page_pricing/edit");
  const canvas = page.locator(".page-editor-frame");
  await canvas.getByText("7", { exact: true }).click();
  const instancePanel = panel(page);
  await expect(instancePanel.getByText("Stat card")).toBeVisible();
  await instancePanel
    .getByRole("button", { name: "2 instances on 1 page" })
    .click();
  const usage = page.getByRole("dialog", { name: "Where Stat card is used" });
  await expect(usage).toContainText("Pricing (this page)");
  const rows = usage
    .getByRole("list", { name: "Instances on Pricing" })
    .getByRole("listitem");
  await page.screenshot({
    path: test.info().outputPath("components-usage.png"),
  });
  await expect(rows).toHaveText([
    /Instance 1\s*Highlight/,
    /Instance 2\s*Default/,
  ]);
  await usage.getByRole("radio", { name: /Highlight/ }).click();
  await expect(usage.getByText("Instance 2")).toHaveCount(0);
  await usage.getByRole("button", { name: "Show" }).click();
  await expect(usage).toBeHidden();
  await expect(
    instancePanel.getByRole("combobox", { name: "Variant" }),
  ).toHaveText("Highlight");

  // Swap it for Quote card: its value and variant (by name) carry over.
  await instancePanel
    .getByRole("button", { name: "Swap Stat card for another component" })
    .click();
  await page.screenshot({
    path: test.info().outputPath("components-swap.png"),
  });
  await page.getByRole("menuitem", { name: "Quote card" }).click();
  await expect(page.getByText("Swapped for Quote card.")).toBeVisible();
  await expect(instancePanel.getByText("Quote card")).toBeVisible();
  await expect(canvas.getByText("48", { exact: true })).toBeVisible();
  await expect
    .poll(() => site.draft().content.first?.props)
    .toMatchObject({
      component: quote.id,
      variant: "variant_quote_highlight",
      values: { value: "48" },
    });
  // One undo step brings Stat card back.
  await page
    .locator("[data-sonner-toast]")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(instancePanel.getByText("Stat card")).toBeVisible();
  await expect
    .poll(() => site.draft().content.first?.props.component)
    .toBe(stat.id);

  // Quote card's own canvas previews Hover on every layer at once.
  await page.goto("/admin/pages/page_pricing/edit?component=component_quote");
  const states = page.getByRole("radiogroup", { name: "Component state" });
  await expect(canvas.getByText("Said it")).toHaveCSS("color", "rgb(0, 0, 0)");
  await states.getByRole("radio", { name: "Hover" }).click();
  await expect(canvas.getByText("Said it")).toHaveCSS(
    "color",
    "rgb(255, 0, 0)",
  );
  await page.screenshot({
    path: test.info().outputPath("components-states.png"),
  });
  await states.getByRole("radio", { name: "Rest" }).click();
  await expect(canvas.getByText("Said it")).toHaveCSS("color", "rgb(0, 0, 0)");
});

test("a component goes inside another on its canvas, never one that holds it, and draws nested on the page and live", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "Drives the editor's side panels, which a phone folds away",
  );
  test.setTimeout(60_000);
  const seeded = (id: string, name: string, tree: PageContent): Stored => ({
    id,
    name,
    tree,
    props: [],
    variants: [],
    updatedAt: now,
    updatedBy: "user_e2e",
    publishedAt: now,
    hasUnpublishedChanges: false,
    published: { tree, props: [], variants: [] },
  });
  const badge = seeded("component_badge", "Badge", {
    ROOT: node("Page", {}, null, ["pill"]),
    pill: node("Stack", {}, "ROOT", ["word"], "Pill"),
    word: node("Text", { text: "New", tag: "p" }, "pill", [], "Word"),
  } as PageContent);
  const card = seeded("component_card", "Card", {
    ROOT: node("Page", {}, null, ["box"]),
    box: node("Stack", {}, "ROOT", ["title"], "Box"),
    title: node("Text", { text: "Card title", tag: "p" }, "box", [], "Title"),
  } as PageContent);
  // The panel holds the card: so the card can't hold the panel.
  const holder = seeded("component_panel", "Panel", {
    ROOT: node("Page", {}, null, ["frame"]),
    frame: node("Stack", {}, "ROOT", ["held"], "Frame"),
    held: node(
      componentInstanceBlock,
      { component: card.id, variant: null, values: {}, overrides: [] },
      "frame",
    ),
  } as PageContent);
  const placed = pricing({
    shown: node(
      componentInstanceBlock,
      { component: holder.id, variant: null, values: {}, overrides: [] },
      "hero",
    ),
  });
  const site = await stubSite(page, placed);
  for (const each of [badge, card, holder]) site.seed(each);

  // Visitors get the panel with the card inside it, all plain layers.
  await page.goto("/pricing");
  await expect(page.getByText("Card title")).toBeVisible();
  await page.waitForLoadState("networkidle");

  // The page's canvas draws the card inside the panel's instance, and the
  // card's usage says it's inside the panel.
  await page.goto("/admin/pages/page_pricing/edit");
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.getByText("Card title")).toBeVisible();

  // On the card's own canvas, Insert lists the badge, not the panel that
  // holds it (nor itself), and says why.
  await page.goto("/admin/pages/page_pricing/edit?component=component_card");
  await expect(canvas.getByText("Card title")).toBeVisible();
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(page.getByRole("button", { name: "Add Badge" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Panel" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Card" })).toHaveCount(0);
  await expect(
    page.getByText(
      "1 component isn't listed: it holds this one, or would nest too deep.",
    ),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("components-nesting-insert.png"),
  });

  // The badge goes inside the card, drawn on its canvas and saved as an
  // instance in its main.
  await canvas.getByText("Card title").click();
  await page.getByRole("button", { name: "Add Badge" }).click();
  await expect(canvas.getByText("New", { exact: true })).toBeVisible();
  await expect
    .poll(() => {
      const tree = site.components().find((each) => each.id === card.id)?.tree;
      return tree ? [...componentIdsIn(tree)] : [];
    })
    .toEqual([badge.id]);
  await page.screenshot({
    path: test.info().outputPath("components-nesting-canvas.png"),
  });
});
