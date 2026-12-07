/*
 * A content editor's autosave (PRD 83, part B): their words and pictures go
 * on the stored draft, and a change that isn't theirs is left out with the
 * reason while the rest are saved. On the canvas they type only in a
 * layer's words.
 */
import {
  type ContentTree,
  contentEditorMessage,
  starterPageContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  contentSave,
  leftOutNote,
  refusedWith,
  undoNote,
} from "../src/features/editor/content-save";
import { contentText } from "../src/features/site/kit/content-only";

const page = () => starterPageContent("About us") as unknown as ContentTree;

/** The tree with one layer's props changed. */
function edit(
  tree: ContentTree,
  id: string,
  props: Record<string, unknown>,
): ContentTree {
  const next = structuredClone(tree);
  const node = next[id];
  if (!node) throw new Error(`No layer ${id}`);
  node.props = { ...node.props, ...props };
  return next;
}

describe("a content editor's save", () => {
  it("sends their words on the stored draft, and moves the baseline on", () => {
    const stored = page();
    const canvas = edit(stored, "heading", { text: "About the team" });
    const save = contentSave(stored, canvas, stored);
    expect(save.refused).toBeNull();
    expect(save.content?.heading?.props.text).toBe("About the team");
    expect(save.baseline).toEqual(canvas);
  });

  it("leaves out a change that isn't theirs and saves the rest", () => {
    const stored = page();
    // A new address for the button, and new words in the heading.
    const canvas = edit(
      edit(stored, "cta", { href: "https://elsewhere.test" }),
      "heading",
      { text: "About the team" },
    );
    const save = contentSave(stored, canvas, stored);
    expect(save.content?.heading?.props.text).toBe("About the team");
    expect(save.content?.cta?.props.href).toBe("/sign-up");
    expect(save.refused).toMatch(/you can't change where a link goes/);
    expect(save.refused).toMatch(new RegExp(`${leftOutNote}$`));
    // The next save finds the change left out again, and nothing else.
    expect(save.baseline.heading?.props.text).toBe("About the team");
    expect(save.baseline.cta?.props.href).toBe("/sign-up");
    const again = contentSave(save.baseline, canvas, save.content ?? stored);
    expect(again.content).toBeNull();
    expect(again.refused).toBe(save.refused);
  });

  it("leaves out an address typed into their words", () => {
    const stored = page();
    const canvas = edit(stored, "intro", {
      text: "Read more at https://elsewhere.test",
    });
    const save = contentSave(stored, canvas, stored);
    expect(save.content).toBeNull();
    expect(save.refused).toMatch(/where a link goes/);
    expect(save.baseline).toEqual(stored);
  });

  it("leaves out a format, a style or a new layer", () => {
    const stored = page();
    for (const canvas of [
      edit(stored, "intro", { format: "markdown" }),
      edit(stored, "intro", { preset: "h2" }),
      {
        ...stored,
        extra: { ...structuredClone(stored.intro), parent: "hero" },
      },
    ] as ContentTree[]) {
      const save = contentSave(stored, canvas, stored);
      expect(save.content).toBeNull();
      expect(save.refused).toMatch(/^Content editors can change words/);
    }
  });

  it("leaves out words the stored draft doesn't have", () => {
    const stored = page();
    delete stored.cta?.props.label;
    // The canvas filled in a label the draft as saved leaves out.
    const loaded = edit(stored, "cta", { label: "" });
    const canvas = edit(loaded, "cta", { label: "Start" });
    const save = contentSave(loaded, canvas, stored);
    expect(save.content).toBeNull();
    expect(save.refused).toBe(refusedWith(contentEditorMessage, leftOutNote));
  });

  it("says the reason, then what to do", () => {
    expect(refusedWith("Not this", undoNote)).toBe(
      "Not this. Undo your last change to keep saving.",
    );
    expect(refusedWith("Not this.", undoNote)).toBe(
      "Not this. Undo your last change to keep saving.",
    );
  });
});

describe("text a content editor types in on the canvas", () => {
  it("is a layer's words, not its command or address", () => {
    expect(contentText("AgentSession", {}, "title")).toBe(true);
    expect(contentText("AgentSession", {}, "steps.2.text")).toBe(true);
    expect(contentText("AgentSession", {}, "command")).toBe(false);
    expect(contentText("Text", {}, "text")).toBe(true);
    expect(contentText("Text", {}, "format")).toBe(false);
    expect(contentText("Button", {}, "label")).toBe(true);
    expect(contentText("Button", {}, "href")).toBe(false);
  });
});
