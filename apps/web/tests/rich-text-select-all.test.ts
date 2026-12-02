import { Editor, type Extensions } from "@tiptap/core";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { SelectAllKey } from "../src/components/rich-text/select-all";

/*
 * A phone emulated off a Mac, as the mobile e2e tests run on Linux: the
 * platform isn't a Mac, so ProseMirror's ⌘ is Ctrl, while the user agent
 * names an iPhone and the page takes touches, so TipTap picks its Mac keys
 * (Ctrl+A to the line's start).
 */
const iPhone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1";

let editor: Editor | undefined;
const userAgent = navigator.userAgent;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  Object.defineProperty(navigator, "userAgent", {
    value: userAgent,
    configurable: true,
  });
  Reflect.deleteProperty(document, "ontouchend");
});

function pressCtrlA(extensions: Extensions) {
  Object.defineProperty(navigator, "userAgent", {
    value: iPhone,
    configurable: true,
  });
  Object.defineProperty(document, "ontouchend", {
    value: null,
    configurable: true,
  });
  const current = new Editor({
    extensions,
    content: "<p>Pricing</p>",
  });
  editor = current;
  // The cursor at the end of the words.
  current.commands.setTextSelection(current.state.doc.content.size - 1);
  const event = new KeyboardEvent("keydown", { key: "a", ctrlKey: true });
  current.view.someProp("handleKeyDown", (handle) =>
    handle(current.view, event),
  );
  return current.state.selection;
}

describe("Ctrl+A on a phone emulated off a Mac", () => {
  it("goes to the line's start with TipTap's keys alone", () => {
    expect(navigator.platform).not.toMatch(/Mac|iP(hone|[oa]d)/);
    const selection = pressCtrlA([StarterKit]);
    expect(selection).toBeInstanceOf(TextSelection);
    expect(selection.from).toBe(1);
  });

  it("selects the whole text with SelectAllKey, so typing replaces it", () => {
    const selection = pressCtrlA([StarterKit, SelectAllKey]);
    expect(selection).toBeInstanceOf(AllSelection);
    editor?.commands.insertContent("Simple pricing");
    expect(editor?.getText()).toBe("Simple pricing");
  });
});
