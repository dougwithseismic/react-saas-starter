// @vitest-environment node
import { markdownOutlines } from "@repo/contracts";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { docPosition, markdownOffset } from "../src/components/rich-text/caret";
import { dialectFor } from "../src/components/rich-text/dialect";

/*
 * The cursor keeps its place across the Markdown switch (PRD 97): Markdown
 * to formatted and back, never to the start.
 */

const dialect = dialectFor(markdownOutlines.article);
const schema = getSchema(dialect.extensions);
const open = (markdown: string) => schema.nodeFromJSON(dialect.parse(markdown));

const markdown =
  "Intro line.\n\n## Pricing\n\nPlans start at **£20** a month.\n\n- One point\n- [Second](/pricing) point\n\n> Quoted text.";

/** The text of the cursor's block before it, in the formatted document. */
function textBefore(offset: number) {
  const doc = open(markdown);
  const $pos = doc.resolve(docPosition(dialect, markdown, offset, doc));
  return doc.textBetween($pos.start(), $pos.pos);
}

describe("Markdown to formatted", () => {
  it("lands at the same place in the same block", () => {
    expect(textBefore(markdown.indexOf(" at **"))).toBe("Plans start");
    expect(textBefore(markdown.indexOf("0** a"))).toBe("Plans start at £2");
    expect(textBefore(markdown.indexOf("ond]"))).toBe("Sec");
    expect(textBefore(markdown.indexOf("text."))).toBe("Quoted ");
    expect(textBefore(markdown.length)).toBe("Quoted text.");
  });

  it("goes to the start of the line's text from inside its marks", () => {
    // Between the two #, and between the two * of **.
    expect(textBefore(markdown.indexOf("# Pricing"))).toBe("");
    expect(
      open(markdown).resolve(
        docPosition(
          dialect,
          markdown,
          markdown.indexOf("# Pricing"),
          open(markdown),
        ),
      ).parent.textContent,
    ).toBe("Pricing");
    expect(textBefore(markdown.indexOf("*£20"))).toBe("Plans start at ");
  });

  it("never goes to the start for a place in a link's address", () => {
    const offset = markdown.indexOf("pricing)");
    const doc = open(markdown);
    const pos = docPosition(dialect, markdown, offset, doc);
    expect(doc.resolve(pos).parent.textContent).toBe("Second point");
  });
});

describe("formatted to Markdown", () => {
  const at = (find: string, from = 0) => {
    const doc = open(markdown);
    let pos = -1;
    doc.descendants((node, nodePos) => {
      if (pos < 0 && node.isText && (node.text ?? "").includes(find))
        pos = nodePos + (node.text ?? "").indexOf(find) + from;
    });
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, pos),
    });
    return markdownOffset(dialect, state, dialect.serialize(doc.toJSON()));
  };

  it("lands at the same place in the Markdown", () => {
    const written = dialect.serialize(open(markdown).toJSON());
    expect(written).toBe(markdown);
    expect(at("start at")).toBe(markdown.indexOf("start at"));
    expect(at("£20", 2)).toBe(markdown.indexOf("£20") + 2);
    expect(at("Second", 3)).toBe(markdown.indexOf("Second") + 3);
    expect(at("Quoted")).toBe(markdown.indexOf("Quoted"));
  });
});
