// @vitest-environment node
import {
  docVideoLimits,
  docVideoTitle,
  inlineMarkdownPlain,
  markdownOutlines,
  plainTextMarkdown,
  sameMarkdown,
  shortMarkdownText,
} from "@repo/contracts";
import { getSchema } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { writingReport } from "../src/components/rich-text/checks";
import { dialectFor, openMarkdown } from "../src/components/rich-text/dialect";
import {
  inlineDoc,
  inlineValue,
} from "../src/components/rich-text/inline-convert";

/*
 * PRD 97 part B in the editor: a Text block's inline formatting kept as
 * inline Markdown, short fields in the compact editor, library videos in
 * answers and articles, and the writing checks in the footer.
 */

const id = "0123456789abcdef0123456789abcdef";

describe("Text blocks keep their formatting as inline Markdown", () => {
  const multiline = { multiline: true };

  it.each([
    "**Bold** and *italic*",
    "`code` with [a link](/pricing)",
    "[**bold link**](https://example.com)",
    "*Italic with **bold** inside*",
    "**a** *b* `c`",
  ])("reads back as written: %s", (text) => {
    const value = inlineValue(inlineDoc(text, true), multiline);
    expect(value.markdown).toBe(true);
    expect(inlineMarkdownPlain(value.text)).toBe(inlineMarkdownPlain(text));
    // The second pass changes nothing: saving untouched saves the same.
    expect(inlineValue(inlineDoc(value.text, true), multiline)).toEqual(value);
  });

  it("keeps plain text plain, asterisks and brackets as typed", () => {
    for (const text of [
      "2 * 3 = 6",
      "[not] a link",
      "_snake_case_",
      "a\\b",
      "Two\nlines",
    ]) {
      const value = inlineValue(inlineDoc(text, false), multiline);
      expect(value).toEqual({ text, markdown: false });
    }
  });

  it("escapes what would read as a mark once a word is formatted", () => {
    const doc = {
      type: "paragraph",
      content: [
        { type: "text", text: "2 * 3 [x] ", marks: [] },
        { type: "text", text: "bold", marks: [{ type: "bold" }] },
      ],
    };
    const value = inlineValue(doc, multiline);
    expect(value.markdown).toBe(true);
    expect(inlineMarkdownPlain(value.text)).toBe("2 * 3 [x] bold");
  });

  it("reads touching emphasis the way it was meant", () => {
    const doc = {
      type: "paragraph",
      content: [
        { type: "text", text: "a", marks: [{ type: "bold" }] },
        { type: "text", text: "b", marks: [{ type: "italic" }] },
      ],
    };
    const value = inlineValue(doc, multiline);
    const again = inlineDoc(value.text, true).content ?? [];
    expect(again.map((node) => node.marks?.map((mark) => mark.type))).toEqual([
      ["bold"],
      ["italic"],
    ]);
  });

  it("a one-line text keeps no breaks: each is a space", () => {
    const oneLine = { multiline: false };
    expect(inlineValue(inlineDoc("One\nTwo", false), oneLine)).toEqual({
      text: "One Two",
      markdown: false,
    });
    expect(inlineValue(inlineDoc("**One**\nTwo", true), oneLine)).toEqual({
      text: "**One** Two",
      markdown: true,
    });
  });
});

describe("short fields in the compact editor", () => {
  const compact = dialectFor([], { compact: true });

  it.each([
    "Plain words.",
    "2 * 3 = 6, _not_ emphasis, `not code`, [not] a link",
    "# not a heading\n- not a list\n> not a quote\n1. not ordered",
    "Line one\nLine two\n\nA new paragraph",
  ])("opens plain text as the same words: %s", (text) => {
    const markdown = plainTextMarkdown(text);
    const opening = openMarkdown(markdown, compact);
    expect(opening.mode).toBe("visual");
    const saved = compact.serialize(compact.parse(markdown));
    expect(sameMarkdown(saved, markdown)).toBe(true);
    expect(shortMarkdownText(saved)).toBe(text);
  });

  it("takes marks, links and lists", () => {
    const markdown =
      "Writes about **pricing** at [Acme](https://acme.test).\n\n- One\n- Two\n\n1. First";
    expect(openMarkdown(markdown, compact).mode).toBe("visual");
    expect(
      sameMarkdown(compact.serialize(compact.parse(markdown)), markdown),
    ).toBe(true);
  });

  it.each([
    ["## A heading", "a heading"],
    ["> A quote", "a quote"],
    ["![x](/media/a.png)", "an image"],
    ["```\ncode\n```", "a code block"],
    ["- [ ] task", "a task list"],
    ["---", "a divider"],
    ["Run `pnpm dev`", "code"],
    ["~~Was~~ is", "a strikethrough"],
  ])("opens what it doesn't have as Markdown: %s", (markdown, what) => {
    const opening = openMarkdown(markdown, compact);
    expect(opening.mode).toBe("markdown");
    expect(opening.mode === "markdown" && opening.reason).toContain(what);
  });
});

describe("library videos in answers and articles", () => {
  const withVideo = dialectFor(markdownOutlines.article, { video: true });
  const without = dialectFor(markdownOutlines.article);

  it("reads and writes the docs' directive", () => {
    const markdown = `Intro\n\n::video{src="media:${id}" title="A tour" clip}\n\nAfter`;
    expect(openMarkdown(markdown, withVideo).mode).toBe("visual");
    const doc = withVideo.parse(markdown);
    const video = doc.content?.find((node) => node.type === "video");
    expect(video?.attrs).toMatchObject({ id, title: "A tour", clip: true });
    expect(withVideo.serialize(doc)).toBe(markdown);
  });

  it("a field without videos opens one as Markdown", () => {
    const markdown = `::video{src="media:${id}"}`;
    expect(openMarkdown(markdown, without).mode).toBe("markdown");
  });

  it.each([
    `- One\n- ::video{src="media:${id}"}`,
    `> ::video{src="media:${id}"}`,
  ])(
    "a video in a list or a quote opens as Markdown, saying why: %s",
    (markdown) => {
      const opening = openMarkdown(markdown, withVideo);
      expect(opening.mode).toBe("markdown");
      expect(opening.mode === "markdown" && opening.reason).toContain(
        "inside a list or a quote",
      );
    },
  );

  it("a picked video's title is the description on one line, cut to the limit", () => {
    expect(docVideoTitle("  A tour\nof  the editor ")).toBe(
      "A tour of the editor",
    );
    const long = docVideoTitle("word ".repeat(100));
    expect(long.length).toBeLessThanOrEqual(docVideoLimits.title);
    expect(long).not.toMatch(/\s$/);
  });
});

describe("writing checks", () => {
  const dialect = dialectFor(markdownOutlines.article);
  const schema = getSchema(dialect.extensions);
  const report = (markdown: string) =>
    writingReport(
      schema.nodeFromJSON(dialect.parse(markdown)),
      markdownOutlines.article,
    );

  it("finds a skipped level, a missing alt, a long paragraph and site links", () => {
    const long = Array.from({ length: 160 }, (_, at) => `word${at}`).join(" ");
    const result = report(
      `## Start\n\n#### Too deep\n\n![](/media/a.png)\n\n${long}\n\nSee [pricing](/pricing), [again](/pricing) and [docs](https://docs.test).`,
    );
    expect(result.checks.map((check) => check.kind).sort()).toEqual([
      "alt",
      "heading",
      "paragraph",
    ]);
    expect(
      result.checks.find((check) => check.kind === "heading")?.message,
    ).toContain("skips a level");
    expect(result.siteLinks.map((link) => link.href)).toEqual(["/pricing"]);
    // Each points at its place: the heading at #### and the image after it.
    const doc = schema.nodeFromJSON(
      dialect.parse(
        `## Start\n\n#### Too deep\n\n![](/media/a.png)\n\n${long}\n\nSee [pricing](/pricing).`,
      ),
    );
    const at = (kind: string) =>
      result.checks.find((check) => check.kind === kind)?.pos ?? -1;
    expect(doc.nodeAt(at("heading"))?.type.name).toBe("heading");
    expect(doc.nodeAt(at("paragraph"))?.type.name).toBe("paragraph");
    expect(doc.nodeAt(at("alt"))?.type.name).toBe("image");
  });

  it("is quiet for tidy writing, and counts the reading time", () => {
    const words = Array.from({ length: 100 }, () => "word").join(" ");
    const markdown = `## One\n\n${words}\n\n### Two\n\n${words}\n\n${words}\n\n![A chart](/media/a.png)`;
    const result = report(markdown);
    expect(result.checks).toEqual([]);
    expect(result.words).toBe(302);
    expect(result.minutes).toBe(1);
    expect(report(Array(10).fill(words).join("\n\n")).minutes).toBe(4);
  });
});
