import assert from "node:assert/strict";
import test from "node:test";
import {
  isSafeUrl,
  pageContentSchema,
  pageSlugSchema,
  starterPageContent,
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

test("addresses are lowercase words joined by single hyphens", () => {
  assert.equal(pageSlugSchema.parse(" Launch-Day "), "launch-day");
  for (const slug of ["", "a--b", "-a", "a b", "a/b", "ünïcode"])
    assert.ok(!pageSlugSchema.safeParse(slug).success, slug);
});
