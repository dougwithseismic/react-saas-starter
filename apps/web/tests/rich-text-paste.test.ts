import { readFileSync } from "node:fs";
import { join } from "node:path";
import { markdownOutlines } from "@repo/contracts";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { dialectFor } from "../src/components/rich-text/dialect";
import {
  cleanPastedHtml,
  isStyledPlainText,
  looksLikeMarkdown,
  pastedSlice,
} from "../src/components/rich-text/paste";

/*
 * Pasting into the rich text editor (PRD 97): what Google Docs, Notion, Word
 * and web pages put on the clipboard is kept as the field's Markdown, with
 * the structure and none of the styling.
 */

// The fixtures sit beside the tests; vitest runs in apps/web.
const fixture = (name: string) =>
  readFileSync(join(process.cwd(), "tests/fixtures/paste", name), "utf8");

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

/** Pastes HTML into an empty field, as the editor does, and returns its Markdown. */
function paste(
  html: string,
  outline: keyof typeof markdownOutlines = "article",
) {
  const dialect = dialectFor(markdownOutlines[outline]);
  editor = new Editor({
    extensions: dialect.extensions,
    editorProps: {
      transformPastedHTML: (pasted) => cleanPastedHtml(pasted, dialect.levels),
    },
  });
  editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
  return dialect.serialize(editor.getJSON());
}

/** No HTML, styles or spans got through. */
const expectPlain = (markdown: string) => {
  expect(markdown).not.toMatch(/<\/?[a-z][^>]*>/i);
  expect(markdown).not.toMatch(/style=|font-|span|class=|&nbsp;| /);
};

describe("pasting into the rich text editor", () => {
  it("keeps a Google Docs heading, bold, nested list, link and table", () => {
    const markdown = paste(fixture("google-docs.html"));
    expectPlain(markdown);
    expect(markdown).toBe(
      [
        "## Pricing that grows with you",
        "",
        "**Every plan** includes the editor, and *no card* is needed to start.",
        "",
        "- Starter",
        "  - One seat",
        "- Team",
        "",
        "Read [the comparison](https://example.com/compare) first.",
        "",
        "| Plan | Seats | Price |",
        "| --- | --- | --- |",
        "| Starter | 1 | Free |",
        "| Team | 5 | £20 a month |",
      ].join("\n"),
    );
  });

  it("keeps Notion's to-dos, numbered list, quote and code", () => {
    const markdown = paste(fixture("notion.html"));
    expectPlain(markdown);
    expect(markdown).toContain("## Before you launch");
    expect(markdown).toContain("Check these **three** things, then *publish*.");
    expect(markdown).toMatch(
      /- \[x\] Pricing page reviewed\n- \[ \] Answers linked/,
    );
    expect(markdown).toContain("1. Open [Pricing](/pricing)\n2. Press `⌘S`");
    expect(markdown).toContain("> Ship small, ship often.");
    expect(markdown).toContain('```\nconst plan = "team";\n```');
    expect(markdown).toContain("### Coloured heading");
  });

  it("turns Word's list paragraphs into a nested list and drops its markup", () => {
    const markdown = paste(fixture("word.html"));
    expectPlain(markdown);
    expect(markdown).not.toMatch(/mso|o:p|StartFragment|·/);
    expect(markdown).toContain("## Quarterly update");
    expect(markdown).toContain("**Revenue** grew, and *churn* fell.");
    expect(markdown).toContain("- New plans\n  - Team\n- Faster checkout");
    // http links are upgraded rather than refused.
    expect(markdown).toContain("[the report](https://example.com/report)");
  });

  it("keeps a web page's text, safe links and images, and nothing else", () => {
    const markdown = paste(fixture("web-page.html"));
    expectPlain(markdown);
    expect(markdown).toContain("## Choosing a plan");
    expect(markdown).toContain("[Team](https://example.com/pricing)");
    expect(markdown).toContain(
      "![Plans compared](https://cdn.example.com/chart.png)",
    );
    expect(markdown).not.toContain("javascript:");
    expect(markdown).not.toContain("data:image");
    expect(markdown).not.toContain("alert");
    expect(markdown).not.toContain("Buy now");
    expect(markdown).toContain("| Merged header | |\n| --- | --- |\n| A | B |");
  });

  it("puts headings at the field's levels", () => {
    const html = "<h1>One</h1><h4>Four</h4><h6>Six</h6>";
    expect(paste(html, "standard")).toBe("## One\n\n### Four\n\n### Six");
    expect(paste(html, "article")).toBe("## One\n\n#### Four\n\n#### Six");
  });
});

describe("reading the clipboard", () => {
  it.each([
    ["## A heading", true],
    ["- a\n- list", true],
    ["Some **bold** text", true],
    ["See [pricing](/pricing)", true],
    ["| a | b |\n| --- | --- |", true],
    ["Just a sentence.", false],
    ["2 * 3 = 6, and a * b", false],
  ])("treats %j as Markdown: %s", (text, markdown) => {
    expect(looksLikeMarkdown(text)).toBe(markdown);
  });

  it("tells a code editor's coloured text from a document", () => {
    expect(
      isStyledPlainText(
        '<meta charset="utf-8"><div style="color:#d4d4d4"><span style="color:#569cd6">## Title</span></div>',
      ),
    ).toBe(true);
    expect(isStyledPlainText("<h2>Title</h2><p>Text</p>")).toBe(false);
  });
});

describe("pasting Markdown", () => {
  /** Pastes `markdown` at the end of `text` (or at `at` in it), as the editor does. */
  function pasteMarkdown(text: string, markdown: string, at?: number) {
    const dialect = dialectFor(markdownOutlines.article);
    editor = new Editor({
      extensions: dialect.extensions,
      content: dialect.parse(text),
    });
    const { state } = editor;
    let end = 0;
    state.doc.descendants((node, pos) => {
      if (node.isTextblock) end = pos + 1 + node.content.size;
    });
    const tr = state.tr.setSelection(
      TextSelection.create(state.doc, at === undefined ? end : 1 + at),
    );
    const doc = editor.schema.nodeFromJSON(dialect.parse(markdown));
    editor.view.dispatch(
      tr.replaceSelection(pastedSlice(doc, tr.selection.$from)),
    );
    return dialect.serialize(editor.getJSON());
  }

  it("keeps a divider, heading or quote at either end whole", () => {
    expect(pasteMarkdown("Hello", "---\n\n## Heading\n\ntext")).toBe(
      "Hello\n\n---\n\n## Heading\n\ntext",
    );
    expect(pasteMarkdown("Hello", "## Intro\n\n---")).toBe(
      "Hello\n\n## Intro\n\n---",
    );
    expect(pasteMarkdown("Hello", "> quote\n\nafter")).toBe(
      "Hello\n\n> quote\n\nafter",
    );
  });

  it("joins text at either end to the paragraph it lands in", () => {
    expect(pasteMarkdown("Hello ", "plain **bold** words")).toBe(
      "Hello plain **bold** words",
    );
    expect(pasteMarkdown("Hello world", "*nice* and\n\nmore ", 6)).toBe(
      "Hello *nice* and\n\nmore world",
    );
  });

  it("starts a list after a paragraph, and joins the list the cursor is in", () => {
    expect(pasteMarkdown("Hello", "- a\n- b")).toBe("Hello\n\n- a\n- b");
    expect(pasteMarkdown("- first\n- ", "- a\n- b")).toBe("- first\n- a\n- b");
  });
});
