import assert from "node:assert/strict";
import test from "node:test";
import {
  compileStyles,
  isSafeUrl,
  layoutLimits,
  type PageContent,
  pageContentSchema,
  pageLimits,
  pagePath,
  pageSlugSchema,
  primitiveNames,
  siteBlockNames,
  siteTemplate,
  slugFromPath,
  starterPageContent,
  templateContent,
  withoutSitePartBlocks,
} from "@repo/contracts";

test("the starter page is valid content", () => {
  assert.ok(pageContentSchema.safeParse(starterPageContent("Hello")).success);
});

test("links accept the web, this site, email and anchors only", () => {
  for (const url of [
    "",
    "https://example.com",
    "/pricing",
    "#faq",
    "mailto:a@b.co",
  ])
    assert.ok(isSafeUrl(url), url);
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,x",
    "//evil.com",
    "/\\evil.com",
    " javascript:x",
  ])
    assert.ok(!isSafeUrl(url), url);
});

test("content without a root, with missing children or unknown parts is refused", () => {
  const content = starterPageContent("Hello");
  const { ROOT: _root, ...withoutRoot } = content;
  assert.ok(!pageContentSchema.safeParse(withoutRoot).success);
  assert.ok(
    !pageContentSchema.safeParse({
      ...content,
      ROOT: { ...content.ROOT, nodes: ["hero", "ghost"] },
    }).success,
  );
  assert.ok(
    !pageContentSchema.safeParse({
      ...content,
      x: { type: { resolvedName: "iframe" }, props: {}, nodes: [] },
    }).success,
  );
  assert.ok(
    !pageContentSchema.safeParse({
      ...content,
      cta: { ...content.cta, props: { href: 42 } },
    }).success,
  );
  assert.ok(
    !pageContentSchema.safeParse({
      ...content,
      heading: {
        ...content.heading,
        type: { resolvedName: "Heading" },
        props: { text: "Hi", level: "1 x" },
      },
    }).success,
  );
});

test("addresses are lowercase words joined by single hyphens, in up to four parts", () => {
  assert.equal(pageSlugSchema.parse(" Launch-Day "), "launch-day");
  assert.equal(pageSlugSchema.parse("/Guides/Deploy/"), "guides/deploy");
  assert.equal(pageSlugSchema.parse("a/b/c/d"), "a/b/c/d");
  for (const slug of ["", "a--b", "-a", "a b", "a//b", "a/b/c/d/e", "ünïcode"])
    assert.ok(!pageSlugSchema.safeParse(slug).success, slug);
});

test("addresses the app routes itself can't be taken", () => {
  for (const slug of ["admin", "admin/pages", "api", "sign-in", "p/old"])
    assert.ok(!pageSlugSchema.safeParse(slug).success, slug);
  assert.ok(pageSlugSchema.safeParse("administrators").success);
});

test("a public address maps to a slug and back", () => {
  assert.equal(slugFromPath("/"), "home");
  assert.equal(slugFromPath(""), "home");
  assert.equal(slugFromPath("/Features/Billing/"), "features/billing");
  assert.equal(pagePath("home"), "/");
  assert.equal(pagePath("features/billing"), "/features/billing");
});

test("links and long text are checked at any depth of a section's props", () => {
  const content = starterPageContent("Hello");
  const withCards = (cards: unknown) => ({
    ...content,
    hero: {
      ...content.hero,
      type: { resolvedName: "ServicesGrid" },
      props: { cards },
    },
  });
  assert.ok(
    pageContentSchema.safeParse(
      withCards([{ title: "A", link: { label: "Go", href: "/pricing" } }]),
    ).success,
  );
  assert.ok(
    !pageContentSchema.safeParse(
      withCards([{ link: { label: "Go", href: "javascript:alert(1)" } }]),
    ).success,
  );
  assert.ok(
    !pageContentSchema.safeParse(
      withCards([{ image: { src: "data:image/png;base64,x" } }]),
    ).success,
  );
  assert.ok(
    !pageContentSchema.safeParse(withCards([{ body: "x".repeat(10_001) }]))
      .success,
  );
});

test("every page of the site template is valid and uses site blocks and primitives", () => {
  const known = new Set<string>([...siteBlockNames, ...primitiveNames]);
  let primitives = 0;
  const slugs = new Set<string>();
  for (const page of siteTemplate) {
    assert.ok(!slugs.has(page.slug), `${page.slug} is listed twice`);
    slugs.add(page.slug);
    const content = templateContent(page);
    const result = pageContentSchema.safeParse(content);
    assert.ok(
      result.success,
      `${page.slug}: ${result.error?.issues.map((issue) => issue.message).join("; ")}`,
    );
    for (const [id, node] of Object.entries(content)) {
      if (id === "ROOT") continue;
      assert.ok(
        known.has(node.type.resolvedName),
        `${page.slug}: ${node.type.resolvedName}`,
      );
      if (
        (primitiveNames as readonly string[]).includes(node.type.resolvedName)
      )
        primitives++;
    }
  }
  for (const slug of ["home", "site-header", "site-footer"])
    assert.ok(slugs.has(slug), slug);
  // The static sections arrive as primitive trees (PRD 23).
  assert.ok(primitives > 100, `only ${primitives} primitive layers`);
});

/* Layout primitives (PRD 23) ------------------------------------------- */

type Content = ReturnType<typeof starterPageContent>;
const withNode = (
  props: Record<string, unknown>,
  resolvedName = "Stack",
  isCanvas = true,
): Content => {
  const content = starterPageContent("Hello");
  const hero = content.hero as NonNullable<Content["hero"]>;
  return {
    ...content,
    hero: { ...hero, nodes: [...hero.nodes, "box"] },
    box: {
      ...content.cta,
      type: { resolvedName },
      displayName: resolvedName,
      isCanvas,
      props,
      nodes: [],
    },
  } as Content;
};
const valid = (content: unknown) =>
  pageContentSchema.safeParse(content).success;

test("primitives accept their tags, type presets, motion and per-breakpoint styles", () => {
  assert.ok(
    valid(
      withNode({
        tag: "ul",
        style: {
          desktop: { flexDirection: "row", gap: 24, paddingInline: "wrap" },
          tablet: { gap: "calc(var(--gutter) / 2)" },
          phone: { flexDirection: "column", display: "none" },
          hover: { background: "var(--lime)" },
        },
        motion: { type: "reveal", delay: 0.2, y: 20 },
      }),
    ),
  );
  assert.ok(
    valid(
      withNode(
        { text: "Hi", tag: "h2", preset: "h2", effect: "fill" },
        "Text",
        false,
      ),
    ),
  );
  assert.ok(
    valid(
      withNode(
        { label: "Go", href: "/pricing", variant: "outline-dark" },
        "Button",
        false,
      ),
    ),
  );
});

test("primitives refuse unknown tags, presets, variants, motion and effects", () => {
  assert.ok(!valid(withNode({ tag: "script" })));
  assert.ok(!valid(withNode({ tag: "iframe" }, "Text", false)));
  assert.ok(!valid(withNode({ preset: "giant" }, "Text", false)));
  assert.ok(!valid(withNode({ variant: "glow" }, "Button", false)));
  assert.ok(!valid(withNode({ motion: { type: "spin" } })));
  assert.ok(!valid(withNode({ motion: { type: "reveal", delay: "soon" } })));
  assert.ok(!valid(withNode({ effect: "blink" }, "Text", false)));
});

test("styles take whitelisted properties and plain values only", () => {
  for (const style of [
    { desktop: { behavior: "url(x.htc)" } },
    { desktop: { background: "url(https://evil.example/x.png)" } },
    { desktop: { background: "image-set(x 1x)" } },
    { desktop: { color: "red; position: fixed" } },
    { desktop: { color: "red} body{display:none" } },
    { desktop: { content: '"x"' } },
    { desktop: { color: "/* x */ red" } },
    { desktop: { width: "x".repeat(301) } },
    { print: { color: "red" } },
    { desktop: "color: red" },
  ])
    assert.ok(!valid(withNode({ style })), JSON.stringify(style).slice(0, 80));
});

test("an Article's Markdown may run to a whole post, and no further", () => {
  const content = starterPageContent("Hello");
  const article = (props: Record<string, unknown>) => ({
    ...content,
    hero: { ...content.hero, type: { resolvedName: "Article" }, props },
  });
  const long = "x".repeat(pageLimits.string + 1);
  assert.ok(pageContentSchema.safeParse(article({ markdown: long })).success);
  assert.ok(!pageContentSchema.safeParse(article({ lead: long })).success);
  assert.ok(
    !pageContentSchema.safeParse(
      article({ markdown: "x".repeat(pageLimits.markdown + 1) }),
    ).success,
  );
});

test("links and long text are checked inside primitives at any depth", () => {
  assert.ok(!valid(withNode({ href: "javascript:alert(1)" })));
  assert.ok(!valid(withNode({ image: { src: "data:image/png;base64,x" } })));
  assert.ok(
    !valid(withNode({ label: "Go", href: "javascript:x" }, "Button", false)),
  );
  assert.ok(
    !valid(
      withNode({ text: "x".repeat(pageLimits.string + 1) }, "Text", false),
    ),
  );
});

test("pages are limited in layers and nesting depth", () => {
  const content = starterPageContent("Hello") as Record<string, unknown>;
  const deep = (levels: number) => {
    const out: Record<string, unknown> = { ...content };
    let parent = "hero";
    const hero = { ...(content.hero as object), nodes: [] as string[] } as {
      nodes: string[];
    };
    out.hero = hero;
    let holder = hero;
    for (let i = 0; i < levels; i++) {
      const id = `n${i}`;
      holder.nodes.push(id);
      const node = {
        type: { resolvedName: "Stack" },
        isCanvas: true,
        props: {},
        displayName: "Stack",
        custom: {},
        hidden: false,
        nodes: [] as string[],
        linkedNodes: {},
        parent,
      };
      out[id] = node;
      holder = node;
      parent = id;
    }
    return out;
  };
  // ROOT and hero are two levels already.
  assert.ok(valid(deep(layoutLimits.depth - 2)));
  assert.ok(!valid(deep(layoutLimits.depth + 1)));

  const many: Record<string, unknown> = { ...content };
  const ids = Array.from({ length: pageLimits.nodes }, (_, i) => `t${i}`);
  many.hero = { ...(content.hero as object), nodes: ids };
  for (const id of ids)
    many[id] = { ...(content.intro as object), parent: "hero" };
  assert.ok(!valid(many));
});

test("styles compile to one rule per breakpoint inside the page's container queries", () => {
  const css = compileStyles(
    {
      desktop: { paddingInline: "wrap", gap: 24, overlay: "#0003" },
      tablet: { gap: 16 },
      phone: { display: "none" },
      hover: { opacity: 0.8 },
    },
    ".x",
  );
  assert.match(
    css,
    /\.x\{[^}]*padding-inline:calc\(max\(0px, \(100% - var\(--container\)\) \/ 2\) \+ var\(--gutter\)\)/,
  );
  assert.match(css, /gap:24px/);
  assert.match(css, /@container page \(max-width: 1279\.98px\)\{\.x\{gap:16px/);
  assert.match(
    css,
    /@container page \(max-width: 809\.98px\)\{\.x\{display:none/,
  );
  assert.match(css, /\.x:hover\{opacity:0\.8/);
  assert.match(css, /\.x::after\{background:#0003/);
  assert.equal(compileStyles({ desktop: { color: "url(x)" } }, ".x"), "");
});

test("props nested deeper than blocks use are refused, and so are shared layers", () => {
  const content = starterPageContent("Hello");
  let nested: unknown = { href: "javascript:alert(1)" };
  for (let i = 0; i < 10; i++) nested = { inner: nested };
  const hero = content.hero as NonNullable<typeof content.hero>;
  assert.ok(
    !pageContentSchema.safeParse({
      ...content,
      hero: { ...hero, props: { ...hero.props, nested } },
    }).success,
  );
  const shared = pageContentSchema.safeParse({
    ...content,
    hero: { ...hero, nodes: [...hero.nodes, "cta"] },
  });
  assert.ok(!shared.success);
  assert.match(shared.error.message, /more than one parent/);
});

test("a page body drops header and footer blocks saved into it", () => {
  const node = (
    name: PageContent[string]["type"]["resolvedName"],
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName: name },
    isCanvas: name === "Page",
    props: {},
    displayName: name,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  const content: PageContent = {
    ROOT: node("Page", null, ["nav", "hero", "foot"]),
    nav: node("SiteNav", "ROOT"),
    hero: node("HomeHero", "ROOT"),
    foot: node("SiteFooter", "ROOT"),
  };
  const body = withoutSitePartBlocks(content);
  assert.deepEqual(Object.keys(body), ["ROOT", "hero"]);
  assert.deepEqual(body.ROOT?.nodes, ["hero"]);
  const clean: PageContent = {
    ROOT: node("Page", null, ["hero"]),
    hero: node("HomeHero", "ROOT"),
  };
  assert.equal(withoutSitePartBlocks(clean), clean);
});
