import assert from "node:assert/strict";
import test from "node:test";
import {
  dialectIssue,
  isMarkdownImageSrc,
  markdownDifference,
  markdownLinkCounts,
  markdownLinkProblem,
  markdownOutlines,
  sameMarkdown,
  tidyLinkInput,
} from "@repo/contracts";

// The Markdown the admin's visual editor writes (PRD 97): what's in its
// dialect, when two pieces render the same, and which links it saves.

test("the dialect takes what the site renders", () => {
  for (const markdown of [
    "## Section\n\n### Under it\n\nText with **bold**, *italic*, ~~struck~~ and `code`.",
    "- a\n  - b\n\n1. one\n2. two\n\n- [ ] to do\n- [x] done",
    "> Quote\n\n```ts\nconst a = 1;\n```\n\n---",
    "| a | b |\n| --- | ---: |\n| 1 | 2 |",
    "[Pricing](/pricing) ![Chart](/media/abc/original.webp)",
    "{plan.team.price} a seat",
  ])
    assert.equal(dialectIssue(markdown), null, markdown);
  assert.equal(dialectIssue("#### Minor", markdownOutlines.article), null);
});

test("the dialect says what it can't show, in words", () => {
  assert.match(dialectIssue("<div>x</div>") ?? "", /^HTML \(<div>x<\/div>\)/);
  assert.equal(dialectIssue("Note.[^1]\n\n[^1]: Text"), "a footnote");
  assert.equal(
    dialectIssue("[text][1]\n\n[1]: /pricing"),
    "a reference-style link ([text][1])",
  );
  assert.equal(
    dialectIssue("# Title"),
    "a # heading, and this field's headings are ## and ###",
  );
  assert.equal(
    dialectIssue("#### Minor"),
    "a #### heading, and this field's headings are ## and ###",
  );
  assert.equal(dialectIssue('::video{demo="x"}'), "a directive (::video)");
  assert.equal(
    dialectIssue("[x](javascript:alert(1))"),
    "a link to javascript:, which the site doesn't allow",
  );
  assert.equal(
    dialectIssue("[x](<java\tscript:alert(1)>)"),
    "a link to javascript:, which the site doesn't allow",
  );
  assert.equal(
    dialectIssue("![x](data:image/png;base64,xx)"),
    "an image to data:, which the site doesn't allow",
  );
  assert.equal(
    dialectIssue("[a](http://example.com) [b](mailto:a@example.com)"),
    null,
  );
  // Inside code it's just text.
  assert.equal(dialectIssue("```html\n<div>x</div>\n```"), null);
});

test("writing style doesn't count as a change", () => {
  const pairs: [string, string][] = [
    ["* one\n* two", "- one\n- two"],
    ["_a_ and __b__", "*a* and **b**"],
    ["~~~\ncode\n~~~", "```\ncode\n```"],
    ["## Heading ##", "## Heading"],
    ["- a\n\n- b", "- a\n- b"],
    ["|a|b|\n|-|-|\n|1|2|", "| a | b |\n| --- | --- |\n| 1 | 2 |"],
    ["2*3", "2\\*3"],
  ];
  for (const [a, b] of pairs) assert.ok(sameMarkdown(a, b), `${a} vs ${b}`);
});

test("a change that shows is found, with where", () => {
  assert.equal(sameMarkdown("## A", "### A"), false);
  assert.equal(sameMarkdown("**a**", "*a*"), false);
  assert.equal(sameMarkdown("[a](/x)", "[a](/y)"), false);
  assert.equal(sameMarkdown("| a |\n| :--- |", "| a |\n| ---: |"), false);
  assert.equal(
    markdownDifference(
      "Intro\n\n## Pricing\n\nText",
      "Intro\n\n## Prices\n\nText",
    ),
    "line 3, “## Pricing”",
  );
});

test("links and images are counted as the translation guard counts them", () => {
  assert.deepEqual(
    markdownLinkCounts(
      "[a](/x) [b](https://example.com) [top](#top) ![c](/media/c.webp) [d][1]\n\n[1]: /d",
    ),
    { links: 3, images: 1 },
  );
});

test("links go to the site, a heading, https, email or phone only", () => {
  for (const href of [
    "/pricing",
    "/answers/how-it-works#faq",
    "#faq",
    "https://example.com/a?b=1",
    "mailto:hello@example.com",
    "tel:+442071234567",
  ])
    assert.equal(markdownLinkProblem(href), null, href);
  assert.match(markdownLinkProblem("javascript:alert(1)") ?? "", /javascript:/);
  assert.match(markdownLinkProblem("data:text/html,x") ?? "", /data:/);
  assert.match(markdownLinkProblem("http://example.com") ?? "", /https:\/\//);
  assert.match(markdownLinkProblem("//evil.example") ?? "", /Start with \//);
  assert.match(markdownLinkProblem("/a b") ?? "", /spaces/);
  assert.match(markdownLinkProblem("") ?? "", /Type an address/);
});

test("what's typed in the link box becomes an address", () => {
  assert.equal(tidyLinkInput(" example.com "), "https://example.com");
  assert.equal(tidyLinkInput("www.example.com/a"), "https://www.example.com/a");
  assert.equal(tidyLinkInput("hello@example.com"), "mailto:hello@example.com");
  assert.equal(tidyLinkInput("+44 20 7123 4567"), "tel:+442071234567");
  assert.equal(tidyLinkInput("/pricing"), "/pricing");
  assert.equal(tidyLinkInput("javascript:alert(1)"), "javascript:alert(1)");
});

test("images come from the media library or https", () => {
  assert.ok(isMarkdownImageSrc("/media/abc/original.webp"));
  assert.ok(isMarkdownImageSrc("https://cdn.example.com/a.png"));
  assert.equal(isMarkdownImageSrc("data:image/png;base64,xx"), false);
  assert.equal(isMarkdownImageSrc("//cdn.example.com/a.png"), false);
  assert.equal(isMarkdownImageSrc("http://example.com/a.png"), false);
});
