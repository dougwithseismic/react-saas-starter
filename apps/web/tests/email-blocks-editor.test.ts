// @vitest-environment node
import {
  emailMarkdownDifference,
  emailStarters,
  markdownOutlines,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { dialectFor, openMarkdown } from "../src/components/rich-text/dialect";

/*
 * PRD 145 part B in the editor: a newsletter post's or an automation
 * email's buttons, cards and two columns open visually and are written
 * back as they were.
 */

const email = dialectFor(markdownOutlines.article, { emailBlocks: true });
const plain = dialectFor(markdownOutlines.article);

const roundTrip = (markdown: string) => email.serialize(email.parse(markdown));

describe("email blocks in the editor", () => {
  it.each([
    "::button[Read the notes](https://example.com/notes)",
    "::button[See pricing](/pricing)",
    '::card[Spring pricing notes]{post="spring-pricing"}',
    '::card[Field notebook]{product="field-notebook"}',
    [
      "Before.",
      "::button[Go](/go)",
      ":::columns",
      "![The editor](/media/editor.png)",
      "+++",
      "Words *beside* it.",
      ":::",
      "After.",
    ].join("\n\n"),
  ])("opens visually and writes back as written: %s", (markdown) => {
    const opening = openMarkdown(markdown, email);
    expect(opening.mode).toBe("visual");
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("opens every starting template visually", () => {
    const starters = emailStarters({
      siteName: "Acme",
      posts: [
        { slug: "one", title: "One" },
        { slug: "two", title: "Two" },
      ],
      products: [{ slug: "notebook", title: "Notebook" }],
    });
    for (const starter of starters) {
      const opening = openMarkdown(starter.body, email);
      expect(opening, starter.key).toMatchObject({ mode: "visual" });
      expect(
        emailMarkdownDifference(starter.body, roundTrip(starter.body)),
        starter.key,
      ).toBeNull();
    }
  });

  it("reads columns with nothing on the right, and blocks inside a column", () => {
    const markdown = [":::columns", "::button[Left](/left)", ":::"].join("\n");
    const doc = email.parse(markdown);
    expect(doc.content?.[0]?.type).toBe("emailColumns");
    expect(doc.content?.[0]?.content?.[0]?.content?.[0]?.type).toBe(
      "emailButton",
    );
    expect(roundTrip(markdown)).toBe(
      [":::columns", "::button[Left](/left)", "+++", ":::"].join("\n\n"),
    );
  });

  it("opens a block that isn't written right as Markdown, saying why", () => {
    const opening = openMarkdown("::button[Go](javascript:alert(1))", email);
    expect(opening.mode).toBe("markdown");
    if (opening.mode === "markdown")
      expect(opening.reason).toMatch(/isn't written right/);
  });

  it("escapes text that would read as a block", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: ":::columns" }],
        },
        { type: "paragraph", content: [{ type: "text", text: "+++" }] },
      ],
    };
    const written = email.serialize(doc);
    expect(written).toBe("\\:::columns\n\n\\+++");
    expect(email.parse(written).content?.[0]?.type).toBe("paragraph");
  });

  it("leaves a field without email blocks as it was", () => {
    expect(openMarkdown("::button[Go](/go)", plain).mode).toBe("markdown");
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "+++" }] },
      ],
    };
    expect(plain.serialize(doc)).toBe("+++");
  });

  it("leaves a block's line alone in code", () => {
    const markdown = "```\n::button[Go](/go)\n:::columns\n```";
    expect(openMarkdown(markdown, email).mode).toBe("visual");
    expect(roundTrip(markdown)).toBe(markdown);
  });
});
