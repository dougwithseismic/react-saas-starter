// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import {
  articleStarter,
  type HeadingLevel,
  markdownOutlines,
  sameMarkdown,
  siteTemplate,
  templateAnswers,
  templateContent,
  templateGlossary,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { dialectFor, openMarkdown } from "../src/components/rich-text/dialect";

/*
 * The rich text editor's Markdown (PRD 97): what it reads it writes back the
 * same, so opening a field and saving changes nothing, and what it can't show
 * exactly opens as Markdown with the reason.
 */

const article = dialectFor(markdownOutlines.article);
const standard = dialectFor(markdownOutlines.standard);

/** Parse, then write: what saving an untouched field would store. */
const resave = (markdown: string, levels: readonly HeadingLevel[]) => {
  const dialect = dialectFor(levels);
  return dialect.serialize(dialect.parse(markdown));
};

/** The docs' video lines, outside code: a docs-only directive no field has. */
const withoutDirectives = (markdown: string) => {
  let fence: string | null = null;
  return markdown
    .split("\n")
    .filter((line) => {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (open && !fence) fence = open[0] ?? null;
      else if (open && fence && open[0] === fence) fence = null;
      return fence !== null || !/^::[a-z]/i.test(line);
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
};

/** What a document says, without the attributes the parser fills in. */
const words = (node: unknown): unknown =>
  Array.isArray(node)
    ? node.map(words)
    : node && typeof node === "object"
      ? Object.fromEntries(
          Object.entries(node).map(([key, value]) => [
            key,
            key === "attrs"
              ? { alt: (value as { alt?: string }).alt }
              : words(value),
          ]),
        )
      : node;

type Item = { name: string; markdown: string; levels: readonly HeadingLevel[] };

function corpus(): Item[] {
  const items: Item[] = [];
  for (const page of siteTemplate)
    for (const node of Object.values(templateContent(page)))
      if (node.type.resolvedName === "Article")
        items.push({
          name: `article ${page.slug}`,
          markdown: String(node.props.markdown ?? ""),
          levels: markdownOutlines.article,
        });
  items.push({
    name: "article starter",
    markdown: articleStarter.markdown,
    levels: markdownOutlines.article,
  });
  for (const answer of templateAnswers.answers)
    items.push({
      name: `answer ${answer.slug}`,
      markdown: answer.body,
      levels: markdownOutlines.standard,
    });
  for (const term of templateGlossary.terms)
    items.push({
      name: `term ${term.slug}`,
      markdown: term.body,
      levels: markdownOutlines.standard,
    });
  const docs = new URL("../../../docs/public/", import.meta.url);
  for (const file of readdirSync(docs).filter((name) => name.endsWith(".md")))
    items.push({
      name: `doc ${file}`,
      markdown: withoutDirectives(
        readFileSync(new URL(file, docs), "utf8").replace(
          /^---\n[\s\S]*?\n---\n+/,
          "",
        ),
      ).trim(),
      levels: markdownOutlines.article,
    });
  return items;
}

/** Fields that open as Markdown, and why: anything new here is a regression. */
const opensAsMarkdown: Record<string, RegExp> = {
  // A badge image inside a link, which the visual editor has no way to show.
  "doc 03-deploy-to-railway.md": /^It has|^The visual editor would change/,
};

describe("rich text round trip", () => {
  const items = corpus();

  it("covers the template's articles, answers and glossary and the public docs", () => {
    expect(
      items.filter((item) => item.name.startsWith("article")).length,
    ).toBeGreaterThanOrEqual(3);
    expect(
      items.filter((item) => item.name.startsWith("answer")).length,
    ).toBeGreaterThanOrEqual(3);
    expect(
      items.filter((item) => item.name.startsWith("term")).length,
    ).toBeGreaterThanOrEqual(20);
    expect(
      items.filter((item) => item.name.startsWith("doc")).length,
    ).toBeGreaterThanOrEqual(30);
  });

  it.each(corpus().map((item) => [item.name, item] as const))(
    "%s opens visually and saves as it was, or opens as Markdown with a reason",
    (_name, item) => {
      const dialect = dialectFor(item.levels);
      const open = openMarkdown(item.markdown, dialect);
      const expected = opensAsMarkdown[item.name];
      if (expected) {
        expect(open.mode).toBe("markdown");
        if (open.mode === "markdown") expect(open.reason).toMatch(expected);
        return;
      }
      expect(open.mode === "markdown" ? open.reason : "visual").toBe("visual");
      const saved = resave(item.markdown, item.levels);
      expect(sameMarkdown(item.markdown, saved)).toBe(true);
      // Saving again writes the same bytes: the editor's own writing is stable.
      expect(resave(saved, item.levels)).toBe(saved);
    },
  );

  it("writes most of the corpus back byte for byte", () => {
    const visual = items.filter((item) => !opensAsMarkdown[item.name]);
    const same = visual.filter(
      (item) => resave(item.markdown, item.levels) === item.markdown,
    );
    expect(same.length / visual.length).toBeGreaterThan(0.9);
  });
});

describe("rich text dialect", () => {
  it.each([
    ["## Pricing", "## Pricing"],
    ["Text with **bold**, *italic*, ~~struck~~ and `code`.", null],
    ["- one\n- two\n  - nested", null],
    ["1. one\n2. two", null],
    ["3. starts at three\n4. four", null],
    ["- [ ] to do\n- [x] done", null],
    ["> A quote\n> over two lines", null],
    ["```ts\nconst a = 1;\n```", null],
    ["| Plan | Price |\n| --- | ---: |\n| Team | £20 |", null],
    ["[Pricing](/pricing) and [a heading](#faq)", null],
    ["![The dashboard](/media/abc/original.webp)", null],
    ["---", null],
    ["R&D, Tom & Jerry, a < b, snake_case and 2 * 3", null],
    ["{plan.team.price} a seat", null],
  ])("keeps %j as it is", (markdown, written) => {
    expect(resave(markdown, markdownOutlines.article)).toBe(
      written ?? markdown,
    );
  });

  it("escapes what would otherwise turn into formatting", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "# not a heading" }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "- not a list, [not] a *link*" }],
        },
      ],
    };
    const markdown = standard.serialize(doc as never);
    expect(markdown).toBe(
      "\\# not a heading\n\n\\- not a list, \\[not\\] a \\*link\\*",
    );
    expect(standard.serialize(standard.parse(markdown))).toBe(markdown);
  });

  it.each([
    [
      "a heading ending in #",
      [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Top 10 #" }],
        },
      ],
    ],
    [
      "a line break before a table's delimiter row",
      [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "a | b" },
            { type: "hardBreak" },
            { type: "text", text: "--- | ---" },
          ],
        },
      ],
    ],
    [
      "an image's alt with emphasis characters",
      [
        {
          type: "paragraph",
          content: [
            {
              type: "image",
              attrs: { src: "/media/a.webp", alt: "a *new* sofa_bed [2]" },
            },
          ],
        },
      ],
    ],
  ])("writes %s so it reads back the same", (_name, content) => {
    const doc = { type: "doc", content };
    const markdown = article.serialize(doc as never);
    expect(openMarkdown(markdown, article).mode).toBe("visual");
    expect(article.serialize(article.parse(markdown))).toBe(markdown);
    expect(words(article.parse(markdown))).toEqual(words(doc));
  });

  it("writes tables in the house style", () => {
    const markdown =
      "| Plan | Seats | Price |\n| :--- | :---: | ---: |\n| Team | 5 | |";
    expect(resave(markdown, markdownOutlines.standard)).toBe(markdown);
  });

  it.each([
    ["<div>Raw HTML</div>", /HTML/],
    ["Text with a note.[^1]\n\n[^1]: The note.", /footnote/],
    ["[text][1]\n\n[1]: /pricing", /reference-style link/],
    ["# A title", /# heading/],
    ['::video{demo="x"}', /directive/],
    ["[Click](javascript:alert(1))", /link to javascript:/],
    ["![x](data:image/png;base64,xx)", /image to data:/],
  ])("opens %j as Markdown, saying why", (markdown, reason) => {
    const open = openMarkdown(markdown, standard);
    expect(open.mode).toBe("markdown");
    if (open.mode === "markdown") expect(open.reason).toMatch(reason);
  });

  it("offers #### only in articles", () => {
    expect(openMarkdown("#### Minor", article).mode).toBe("visual");
    expect(openMarkdown("#### Minor", standard).mode).toBe("markdown");
  });

  it("opens an empty field visually", () => {
    expect(openMarkdown("", standard).mode).toBe("visual");
    expect(standard.serialize(standard.parse(""))).toBe("");
  });
});
