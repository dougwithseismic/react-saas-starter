/*
 * Importing an existing site (PRD 66): the block catalogue's examples fit
 * their own schemas and build a valid page, a section that doesn't fit is
 * refused with the field to fix, image paths become the old site's full
 * addresses, and the editor's flag finds every image on another site.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  appBlocks,
  backendPath,
  blockListLimits,
  buildContent,
  decodedPath,
  importBlockNames,
  importBlocks,
  importNav,
  importOldPath,
  importPageInputSchema,
  isSafeUrl,
  oldSiteImages,
  pageComponentNames,
  pageContentSchema,
} from "@repo/contracts";
import { createRegistry } from "../../src/modules/agent-tools/registry.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";

const base = {
  sourceUrl: "https://old-site.example/about-us/",
  title: "About us",
  slug: "about",
};

test("every importable block is a site block whose example fits and renders", () => {
  for (const name of importBlockNames) {
    assert.ok((pageComponentNames as readonly string[]).includes(name), name);
    const block = importBlocks[name];
    assert.ok(block.props.safeParse(block.example).success, name);
  }
  const input = importPageInputSchema.parse({
    ...base,
    sections: importBlockNames.map((block) => ({
      block,
      props: importBlocks[block].example,
    })),
  });
  const content = pageContentSchema.safeParse(
    buildContent(input.sections, { nav: importNav(input) }),
  );
  assert.ok(content.success, JSON.stringify(content.error?.issues[0]));
});

test("a section that doesn't fit its block is refused with the field path", () => {
  const issue = (sections: unknown[]) => {
    const parsed = importPageInputSchema.safeParse({ ...base, sections });
    assert.equal(parsed.success, false);
    const first = parsed.error?.issues[0];
    return `${first?.path.join(".")}: ${first?.message}`;
  };
  assert.match(
    issue([
      { block: "PageHero", props: { variant: "plain", title: "Hi" } },
      {
        block: "FeatureGrid",
        props: { items: [{ title: "Fast" }, { title: 42 }] },
      },
    ]),
    /^sections\.1\.props\.items\.1\.title: FeatureGrid: /,
  );
  assert.match(
    issue([{ block: "PageHero", props: { variant: "plain", subtitle: "x" } }]),
    /^sections\.0\.props: PageHero: .*subtitle/,
  );
  assert.match(
    issue([{ block: "PageHero", props: { variant: "wide", title: "Hi" } }]),
    /^sections\.0\.props\.variant: PageHero: /,
  );
  assert.match(
    issue([
      {
        block: "LetsTalk",
        props: { cta: { label: "Go", href: "javascript:alert(1)" } },
      },
    ]),
    /^sections\.0\.props\.cta\.href: LetsTalk: Links start with/,
  );
  assert.match(
    issue([{ block: "PageHero", props: { title: "Hi", note: "Gone" } }]),
    /^sections\.0\.props: PageHero: .*note/,
  );
  // Images are https only.
  assert.match(
    issue([
      {
        block: "ImageCallout",
        props: { image: { src: "http://old-site.example/a.jpg" } },
      },
    ]),
    /^sections\.0\.props\.image\.src: ImageCallout: Images are an https:/,
  );
  // As many items as the editor holds, and no more.
  assert.match(
    issue([
      {
        block: "FaqList",
        props: {
          items: Array.from(
            { length: blockListLimits.FaqList.items + 1 },
            () => ({ question: "Q?", answer: "A." }),
          ),
        },
      },
    ]),
    /^sections\.0\.props\.items: FaqList: /,
  );
  assert.match(issue([{ block: "SiteNav", props: {} }]), /^sections\.0\.block/);
  assert.match(issue([]), /^sections: /);
});

test("image paths on the old site become its full https addresses", () => {
  const input = importPageInputSchema.parse({
    ...base,
    sections: [
      {
        block: "ImageCallout",
        props: { image: { src: "/wp-content/uploads/team.jpg", alt: "" } },
      },
      {
        block: "Article",
        props: {
          markdown:
            "![a](/img/a.png) ![b](https://cdn.example/b.png) [link](/contact)",
        },
      },
    ],
  });
  const [callout, article] = input.sections;
  assert.deepEqual(callout?.props.image, {
    src: "https://old-site.example/wp-content/uploads/team.jpg",
    alt: "",
  });
  // Links stay as given; only images move.
  assert.equal(
    article?.props.markdown,
    "![a](https://old-site.example/img/a.png) ![b](https://cdn.example/b.png) [link](/contact)",
  );
  const refused = (sourceUrl: string, props: object, block = "ImageCallout") =>
    importPageInputSchema.safeParse({
      ...base,
      sourceUrl,
      sections: [{ block, props }],
    }).error?.issues[0];
  // An http:// old site's images can't load on an https page.
  const http = refused("http://old-site.example/", {
    image: { src: "/a.jpg" },
  });
  assert.equal(http?.path.join("."), "sections.0.props.image.src");
  assert.match(http?.message ?? "", /^ImageCallout: \/a\.jpg is on an http:/);
  const data = refused(
    base.sourceUrl,
    { markdown: "![x](data:image/png;base64,AAAA)" },
    "Article",
  );
  assert.equal(data?.path.join("."), "sections.0.props.markdown");
});

test("links with whitespace or control characters are refused", () => {
  assert.equal(isSafeUrl("/\t/evil.com"), false);
  assert.equal(isSafeUrl("/\n/evil.com"), false);
  assert.equal(isSafeUrl("/\u0000x"), false);
  assert.equal(isSafeUrl("https://ok.example/a b"), false);
  assert.equal(isSafeUrl("/pricing"), true);
  assert.equal(isSafeUrl("https://ok.example/a%20b"), true);
});

test("old addresses, the API's paths and images on other sites", () => {
  assert.equal(importOldPath("https://old.example/about-us/"), "/about-us");
  assert.equal(importOldPath("https://old.example"), "/");
  assert.equal(importOldPath("not a url"), null);
  // Stored as the server's router reads the address, so the lookup matches.
  assert.equal(
    importOldPath("https://old.example/%C3%BCber-uns/"),
    "/über-uns",
  );
  assert.equal(importOldPath("https://old.example/über-uns"), "/über-uns");
  assert.equal(decodedPath("/%C3%BCber-uns"), "/über-uns");
  assert.equal(decodedPath("/100%25"), "/100%25");
  assert.equal(decodedPath("/bad%E0%A4%A"), "/bad%E0%A4%A");
  for (const path of [
    "/r/abc",
    "/health",
    "/health/ready",
    "/openapi.json",
    "/docs/api",
    "/api/x",
    "/answers/rss.xml",
    "/changelog/rss.xml",
  ])
    assert.ok(backendPath.test(path), path);
  for (const path of ["/docs/start", "/rates", "/healthy", "/about"])
    assert.ok(!backendPath.test(path), path);

  const content = buildContent([
    {
      block: "ImageCallout",
      props: {
        image: { src: "https://OLD-site.example/a.jpg", alt: "" },
        title: "Hi",
      },
    },
    {
      block: "LetsTalk",
      props: { image: { src: "https://app.example/own.jpg", alt: "" } },
    },
    {
      block: "Article",
      props: {
        markdown:
          "![one](https://old-site.example/b.png) ![two](https://cdn.prod.website-files.com/c.png) ![three](/site/d.png)",
      },
    },
  ]);
  // Every image on another site (the old host, its CDN, in any case), never
  // one on the site's own origin or a path on it.
  const found = oldSiteImages(content, ["https://app.example"]);
  assert.deepEqual(found.map((image) => `${image.host} ${image.src}`).sort(), [
    "cdn.prod.website-files.com https://cdn.prod.website-files.com/c.png",
    "old-site.example https://OLD-site.example/a.jpg",
    "old-site.example https://old-site.example/b.png",
  ]);
  assert.equal(oldSiteImages(content, []).length, 4);
});

test("list_blocks hands the agent each block's schema and example", async () => {
  const registry = createRegistry(startingTools({} as AgentToolServices));
  const tool = registry.get("list_blocks");
  assert.ok(tool);
  assert.equal(tool.audience, "admin");
  assert.equal(tool.annotations.readOnlyHint, true);
  const result = (await tool.handler({}, {} as never)) as {
    blocks: { name: string; props: { properties: object }; example: object }[];
    instructions: string;
  };
  // And the site's own components, placed as instances (PRD 78).
  assert.deepEqual(
    result.blocks.map((block) => block.name),
    [
      ...importBlockNames,
      "ComponentInstance",
      ...appBlocks.map((block) => block.name),
    ],
  );
  assert.ok("variant" in (result.blocks[0]?.props.properties ?? {}));
  assert.match(result.instructions, /import_page/);
  assert.doesNotMatch(result.instructions, /publish_|set_experiment_status/);
  assert.equal(registry.get("import_page")?.annotations.readOnlyHint, false);
});

test("an imported page gets the header over its dark first band", () => {
  const nav = (block: string, props: Record<string, unknown> = {}) =>
    importNav({ sections: [{ block, props }] } as never);
  assert.equal(nav("PageHero"), "transparent");
  assert.equal(nav("PageHero", { variant: "plain" }), "transparent");
  assert.equal(nav("LegalText"), "transparent");
  assert.equal(nav("FaqList"), "light");
  assert.equal(importNav({ sections: [], nav: "light" } as never), "light");
});

test("each built page owns its props: editing one never changes the spec or another page", () => {
  const links = [{ label: "Pricing", href: "/pricing" }];
  const spec: Parameters<typeof buildContent>[0] = [
    { block: "Heading", props: { text: "Hello", links } },
  ];
  const first = buildContent(spec);
  const second = buildContent(spec);
  const props = first["heading-1"]?.props as { links: unknown[]; text: string };
  props.text = "Changed";
  props.links.push({ label: "Changelog", href: "/changelog" });
  assert.deepEqual(spec[0]?.props, {
    text: "Hello",
    links: [{ label: "Pricing", href: "/pricing" }],
  });
  assert.deepEqual(second["heading-1"]?.props, spec[0]?.props);
});
