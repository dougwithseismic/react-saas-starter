/*
 * The words of an account email in React Email's editor (PRD 116, part B):
 * its own nodes (headings, buttons, lists, columns), a slash menu and
 * bubble menus, with each `{{variable}}` shown as a chip, struck through
 * when the email isn't given it. Content is read once, when it mounts:
 * the page remounts it (a new key) to load a version or the default.
 */
import "@react-email/editor/themes/default.css";
import { EmailEditor, type EmailEditorRef } from "@react-email/editor";
import { StarterKit } from "@react-email/editor/extensions";
import { EmailTheming } from "@react-email/editor/plugins";
import { type EmailTemplateDoc, emailVariablePattern } from "@repo/contracts";
import { type Content, Extension } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { type Ref, useMemo } from "react";

const known =
  "rounded-sm bg-tint-dimmed px-0.5 font-mono text-[0.92em] text-tint";
const unknown = `${known} line-through decoration-destructive`;

function variableChips(allowed: readonly string[]) {
  return Extension.create({
    name: "emailVariables",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey("emailVariables"),
          props: {
            decorations(state) {
              const chips: Decoration[] = [];
              state.doc.descendants((node, pos) => {
                if (!node.isText || !node.text) return;
                for (const match of node.text.matchAll(emailVariablePattern)) {
                  const from = pos + (match.index ?? 0);
                  chips.push(
                    Decoration.inline(from, from + match[0].length, {
                      class: allowed.includes(match[1] ?? "") ? known : unknown,
                    }),
                  );
                }
              });
              return DecorationSet.create(state.doc, chips);
            },
          },
        }),
      ];
    },
  });
}

export default function BodyEditor({
  content,
  allowed,
  editable,
  editorRef,
  onReady,
  onChange,
}: {
  /** Editor HTML (the template in code) or a saved edit's JSON. */
  content: string | EmailTemplateDoc;
  allowed: readonly string[];
  editable: boolean;
  editorRef: Ref<EmailEditorRef>;
  onReady: (ref: EmailEditorRef) => void;
  onChange: (ref: EmailEditorRef) => void;
}) {
  const extensions = useMemo(
    () => [
      StarterKit.configure(),
      Placeholder.configure({
        placeholder: ({ node }) =>
          node.type.name === "heading"
            ? "Heading"
            : "Write, or press '/' for blocks",
        includeChildren: true,
      }),
      EmailTheming.configure({ theme: "basic" }),
      variableChips(allowed),
    ],
    [allowed],
  );
  // The bubble menus show only while someone is editing: a button's menu
  // otherwise opens on load wherever the selection starts.
  return (
    <EmailEditor
      ref={editorRef}
      content={content as Content}
      editable={editable}
      extensions={extensions}
      onReady={onReady}
      onUpdate={onChange}
      className="min-h-90 rounded-md border border-(--fr-card-border) bg-white px-6 py-5 text-[#1c1c1c] focus-within:border-tint [&_.ProseMirror]:min-h-80 [&_.ProseMirror]:outline-none [&:not(:focus-within)_[data-re-bubble-menu]]:invisible"
    />
  );
}
