import assert from "node:assert/strict";
import test from "node:test";
import {
  compileStyles,
  componentInstanceBlock,
  folderPasswordsAfter,
  foldersOver,
  isSafeUrl,
  layoutLimits,
  type PageContent,
  pageContentSchema,
  pageLimits,
  pageOutline,
  pagePath,
  pageProtection,
  pageSlugSchema,
  pageTemplateCreateSchema,
  pageTemplateUpdateSchema,
  passwordFolderOf,
  primitiveNames,
  siteBlockNames,
  siteTemplate,
  slugFromPath,
  starterPageContent,
  templateComponents,
  templateContent,
  templateNameFor,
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
  // And instances of its own sample components (PRD 78, part A2), no others.
  const samples = new Set(templateComponents.map((component) => component.id));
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
      if (node.type.resolvedName === componentInstanceBlock) {
        assert.ok(
          samples.has(String(node.props.component)),
          `${page.slug}: an instance of ${String(node.props.component)}`,
        );
        continue;
      }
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

test("layers take hover and pressed states, a transition and a scroll effect", () => {
  assert.ok(
    valid(
      withNode({
        style: {
          desktop: { background: "var(--card)" },
          hover: {
            background: "var(--sky)",
            scale: 1.05,
            translate: "0px -4px",
          },
          pressed: { scale: 0.98, borderColor: "var(--neutral)", rotate: -2 },
          transition: { duration: 0.4, easing: "spring", delay: 0.1 },
          scroll: {
            type: "transform",
            from: { y: 80, opacity: 0 },
            to: { scale: 1.1 },
            range: "enter",
          },
        },
      }),
    ),
  );
  assert.ok(
    valid(withNode({ style: { scroll: { type: "parallax", speed: 0.6 } } })),
  );
  assert.ok(valid(withNode({ style: { transition: {} } })));
});

test("states, transitions and scroll effects stay within their limits", () => {
  const issue = (style: unknown) => {
    const result = pageContentSchema.safeParse(withNode({ style }));
    return result.success ? null : result.error.message;
  };
  for (const style of [
    { pressed: { color: "red; position: fixed" } },
    { focus: { color: "red" } },
    { hover: { behavior: "url(x)" } },
  ])
    assert.match(
      issue(style) ?? "",
      /unsupported style/,
      JSON.stringify(style),
    );
  for (const transition of [
    { duration: 6 },
    { duration: -1 },
    { delay: "soon" },
    { easing: "wobble" },
    { duration: 0.3, loop: true },
    "fast",
  ])
    assert.match(
      issue({ transition }) ?? "",
      /unsupported transition/,
      JSON.stringify(transition),
    );
  for (const scroll of [
    { type: "spin" },
    { type: "parallax", speed: 2 },
    { type: "parallax", speed: 0.4 },
    { type: "parallax", speed: 0.8, from: {} },
    { type: "transform", range: "forever" },
    { type: "transform", from: { y: 2001 } },
    { type: "transform", from: { scale: 6 } },
    { type: "transform", to: { opacity: 1.5 } },
    { type: "transform", to: { rotate: 721 } },
    { type: "transform", to: { skew: 4 } },
    { type: "transform", to: { x: "40px" } },
  ])
    assert.match(
      issue({ scroll }) ?? "",
      /unsupported scroll/,
      JSON.stringify(scroll),
    );
});

test("states compile for fine pointers, focus and press, and moves respect reduced motion", () => {
  const styles = {
    desktop: { background: "white" },
    hover: { background: "black", scale: 1.05, overlay: "#0002" },
    pressed: { rotate: 3 },
    transition: { duration: 0.5, easing: "spring" as const },
  };
  const css = compileStyles(styles, ".x");
  assert.match(
    css,
    /@media \(hover: hover\) and \(pointer: fine\)\{\.x:hover\{background:black;\}/,
  );
  assert.match(css, /\.x:focus-visible\{background:black;\}/);
  assert.match(css, /\.x:hover::after\{background:#0002;\}/);
  // The moves only where motion is allowed, hover's for fine pointers.
  assert.match(
    css,
    /@media \(prefers-reduced-motion: no-preference\)\{@media \(hover: hover\) and \(pointer: fine\)\{\.x:hover\{scale:1\.05;\}\}\.x:focus-visible\{scale:1\.05;\}\.x:active\{rotate:3deg;\}\}/,
  );
  // The spring is a linear() curve after a cubic-bezier for older browsers.
  assert.match(
    css,
    /\.x\{transition:color 0\.5s cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) 0s,[^}]*;transition:color 0\.5s linear\(/,
  );
  assert.match(css, /scale 0\.5s/);
  assert.match(css, /rotate 0\.5s/);
  assert.match(css, /\.x::after\{[^}]*transition:background 0\.5s/);
  // The editor draws the layer at rest (an edit there shows at once, with
  // no transition), at rest with its transition for a preview, or one state
  // outright, moves included: the editor asked to see it.
  const canvas = compileStyles(styles, ".x", "canvas");
  assert.doesNotMatch(canvas, /:hover|:active|:focus-visible|black|transition/);
  const rest = compileStyles(styles, ".x", "rest");
  assert.doesNotMatch(rest, /black/);
  assert.match(rest, /\.x\{transition:/);
  const hover = compileStyles(styles, ".x", "hover");
  assert.match(hover, /\.x\.x\{background:black;\}/);
  assert.match(hover, /\.x\.x\{scale:1\.05;\}/);
  assert.doesNotMatch(hover, /rotate:3deg|prefers-reduced-motion/);
  assert.match(
    compileStyles(styles, ".x", "pressed"),
    /\.x\.x\{rotate:3deg;\}/,
  );
  // No states, no transition.
  assert.doesNotMatch(
    compileStyles({ desktop: { color: "red" } }, ".x"),
    /transition/,
  );
});

test("scroll effects compile to scroll-driven animations visitors can opt out of", () => {
  const css = compileStyles(
    {
      scroll: {
        type: "transform",
        from: { y: 80, opacity: 0 },
        range: "enter",
      },
    },
    ".lp-a",
  );
  assert.match(
    css,
    /^@media \(prefers-reduced-motion: no-preference\)\{@supports \(animation-timeline: view\(\)\)\{\.lp-a\{animation:lp-a-scroll linear both;animation-composition:add;animation-duration:auto;animation-timeline:view\(\);animation-range:entry 0% entry 100%;\}/,
  );
  assert.match(
    css,
    /\.lp-a\[data-reveal\]:not\(\[data-shown\]\)\{opacity:1;transform:none;\}/,
  );
  assert.match(css, /\.site:has\(\.lp-a\)\{overflow-x:clip;\}/);
  // Added to the layer's own transform and opacity (the fade multiplies).
  assert.match(
    css,
    /@keyframes lp-a-scroll\{from\{transform:translate\(0px, 80px\) rotate\(0deg\) scale\(1\);filter:opacity\(0\);\}to\{transform:translate\(0px, 0px\) rotate\(0deg\) scale\(1\);filter:opacity\(1\);\}\}/,
  );
  // A fade alone doesn't move the layer.
  const fade = compileStyles(
    { scroll: { type: "transform", to: { opacity: 0 } } },
    ".f",
  );
  assert.match(
    fade,
    /@keyframes f-scroll\{from\{filter:opacity\(1\);\}to\{filter:opacity\(0\);\}\}/,
  );
  assert.doesNotMatch(fade, /transform:translate/);
  assert.match(fade, /animation-range:cover 0% cover 100%/);
  // Parallax drifts across the whole pass; at 1x there is nothing to do.
  const parallax = compileStyles(
    { scroll: { type: "parallax", speed: 0.6 } },
    ".p",
  );
  assert.match(
    parallax,
    /from\{transform:translateY\(calc\(-0\.4 \* \(50vh \+ 50%\)\)\);\}to\{transform:translateY\(calc\(0\.4 \* \(50vh \+ 50%\)\)\);\}/,
  );
  assert.equal(
    compileStyles({ scroll: { type: "parallax", speed: 1 } }, ".p"),
    "",
  );
  // The canvas stays still; a preview plays it on a timer.
  const effect = { scroll: { type: "parallax" as const } };
  assert.equal(compileStyles(effect, ".p", "canvas"), "");
  const preview = compileStyles(effect, ".p", "scroll");
  assert.match(preview, /\.p\.p\{animation:p-scroll 1\.\d+s/);
  assert.doesNotMatch(preview, /animation-timeline/);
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

test("a page is in every folder its address starts with, its own last (PRD 80, part H)", () => {
  assert.deepEqual(foldersOver("blog/2026/recap"), [
    "blog",
    "blog/2026",
    "blog/2026/recap",
  ]);
  assert.deepEqual(foldersOver("pricing"), ["pricing"]);
  // The home page lives at /, and the shared parts have no address.
  for (const slug of ["home", "site-header", "site-footer", "not-found"])
    assert.deepEqual(foldersOver(slug), [], slug);
});

test("a page asks for the deepest folder password over it (PRD 80, part H)", () => {
  const folders = new Set(["blog", "blog/2026"]);
  assert.equal(passwordFolderOf("blog/2026/recap", folders), "blog/2026");
  assert.equal(passwordFolderOf("blog/launch", folders), "blog");
  // The folder's own page is in it.
  assert.equal(passwordFolderOf("blog", folders), "blog");
  // A page that only starts with the same letters isn't.
  assert.equal(passwordFolderOf("blogroll/a", folders), null);
  assert.equal(passwordFolderOf("blog-news", folders), null);
  assert.equal(passwordFolderOf("pricing", folders), null);
  assert.equal(passwordFolderOf("home", new Set(["home"])), null);
  assert.equal(
    passwordFolderOf("site-header", new Map([["site-header", "hash"]])),
    null,
  );
  // Its own password first, then its folder's.
  assert.deepEqual(
    pageProtection({ passwordProtected: true, passwordFolder: "blog" }),
    { scope: "page" },
  );
  assert.deepEqual(
    pageProtection({ passwordProtected: false, passwordFolder: "blog" }),
    { scope: "folder", folder: "blog" },
  );
  assert.equal(
    pageProtection({ passwordProtected: false, passwordFolder: null }),
    null,
  );
});

test("folder passwords follow a rename and go with a folder's last page (PRD 80, part H)", () => {
  // A folder exists while a page is inside it: its own page isn't.
  assert.deepEqual(folderPasswordsAfter(["blog"], ["blog/a"]), ["blog"]);
  assert.deepEqual(
    folderPasswordsAfter(["blog"], ["blog", "blog-a", "blogroll/b"]),
    [],
  );
  // Renamed: the folder's and those inside it go with it.
  assert.deepEqual(
    folderPasswordsAfter(
      ["blog", "blog/2026", "docs"],
      ["news/a", "news/2026/b", "docs/c"],
      { from: "blog", to: "news" },
    ),
    ["news", "news/2026", "docs"],
  );
  // Emptied: its password goes.
  assert.deepEqual(folderPasswordsAfter(["blog", "docs"], ["blog", "docs/a"]), [
    "docs",
  ]);
});

test("a template shows its visible top-level sections and is named within limits (PRD 80, part H)", () => {
  const node = (name: string, extra: Record<string, unknown> = {}) => ({
    type: { resolvedName: name },
    isCanvas: false,
    props: {},
    nodes: [],
    parent: "ROOT",
    ...extra,
  });
  const content = {
    ROOT: { ...node("Page"), parent: null, nodes: ["a", "b", "c", "gone"] },
    a: node("HomeHero", { custom: { displayName: "Hero" } }),
    b: node("Section", { displayName: "Features" }),
    c: node("Faq", { hidden: true }),
  } as unknown as PageContent;
  assert.deepEqual(pageOutline(content), ["Hero", "Features"]);
  assert.deepEqual(pageOutline(content, 1), ["Hero"]);
  assert.deepEqual(pageOutline({} as PageContent), []);

  assert.equal(templateNameFor(` ${"x".repeat(79)} y`), "x".repeat(79));
  assert.ok(pageTemplateCreateSchema.safeParse({ pageId: "p" }).success);
  const blank = pageTemplateCreateSchema.safeParse({ pageId: "p", name: "  " });
  assert.equal(blank.error?.issues[0]?.message, "Name the template");
  assert.ok(
    !pageTemplateCreateSchema.safeParse({ pageId: "p", name: "x".repeat(81) })
      .success,
  );
  assert.ok(!pageTemplateUpdateSchema.safeParse({}).success);
  assert.equal(
    pageTemplateUpdateSchema.parse({ name: " Launch " }).name,
    "Launch",
  );
});
