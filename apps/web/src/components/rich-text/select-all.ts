import { Extension } from "@tiptap/core";

/**
 * ⌘A (Ctrl+A off a Mac) selects the whole text. TipTap takes its Mac keys,
 * where Ctrl+A goes to the line's start, from an iPhone's user agent, while
 * ProseMirror reads ⌘ or Ctrl from the platform: where the two disagree (a
 * phone emulated on Linux or Windows) Ctrl+A went to the line's start, and
 * typing went in before the words instead of over them. On a Mac or an
 * iPhone ⌘A still selects and Ctrl+A still goes to the line's start.
 */
export const SelectAllKey = Extension.create({
  name: "selectAllKey",
  // Before TipTap's own keys.
  priority: 1000,
  addKeyboardShortcuts() {
    return { "Mod-a": () => this.editor.commands.selectAll() };
  },
});
