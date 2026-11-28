import assert from "node:assert/strict";
import test from "node:test";
import {
  isSafeUrl,
  pageContentSchema,
  pagePath,
  pageSlugSchema,
  siteBlockNames,
  siteTemplate,
  slugFromPath,
  starterPageContent,
  templateContent,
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
      heading: { ...content.heading, props: { text: "Hi", level: "1 x" } },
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

test("every page of the site template is valid and uses site blocks", () => {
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
    for (const [id, node] of Object.entries(content))
      if (id !== "ROOT")
        assert.ok(
          (siteBlockNames as readonly string[]).includes(
            node.type.resolvedName,
          ),
          `${page.slug}: ${node.type.resolvedName}`,
        );
  }
  for (const slug of ["home", "site-header", "site-footer"])
    assert.ok(slugs.has(slug), slug);
});
