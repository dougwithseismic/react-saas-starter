/*
 * A page's Text block edited in place with formatting (PRD 97 part B). The
 * block's own element becomes the editor (ProseMirror mounts on it), so the
 * words stay exactly where they were, in the page's styles, while a menu
 * over the selection offers bold, italic, inline code and a link. Nothing
 * else: no blocks, no headings, no lists. A double-click opens it with the
 * word there chosen; Escape, Enter (in a heading or a label) or a click
 * elsewhere closes it, the text passed on.
 *
 * Keys: Enter adds a line break in body text, Shift+Enter in a heading;
 * ⌘Enter closes; Alt+F10 moves to the menu and Escape comes back from it;
 * ⌘B, ⌘I, ⌘E and ⌘K format.
 */
import { markdownLinkProblem } from "@repo/contracts";
import { TooltipProvider } from "@repo/ui";
import { Editor, Extension, Node } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { Link } from "@tiptap/extension-link";
import { Fragment, Slice } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import {
  type CSSProperties,
  type ElementType,
  type KeyboardEvent,
  type MouseEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { savesPage } from "./commands";
import type { RichTextProviders } from "./index";
import { type InlineValue, inlineDoc, inlineValue } from "./inline-convert";
import { LinkPopover, type LinkState, linkRangeAt } from "./link";
import { SelectAllKey } from "./select-all";
import { type SelectionMark, SelectionMenu } from "./toolbar";
import "./rich-text.css";

export type { InlineValue } from "./inline-convert";

export type InlineTextEditorProps = {
  /** The block's element: an h1–h6, p or span. */
  as: ElementType;
  value: string;
  /** Whether `value` is inline Markdown (the block's `format`). */
  markdown: boolean;
  /** Line breaks allowed (body text and headings). */
  multiline: boolean;
  /** Enter closes it and Shift+Enter breaks the line. */
  heading: boolean;
  className?: string;
  style?: CSSProperties;
  attributes?: Record<string, string | undefined>;
  /** The block's own ref (the page editor connects its layer here). */
  rootRef?: (element: HTMLElement | null) => void;
  /** Its name for screen readers ("Text"); a heading is "Heading 1". */
  label: string;
  /** Inside a link already: no links of its own. */
  insideLink?: boolean;
  /** Where the double-click was: the word there is chosen. */
  focusAt?: { x: number; y: number } | null;
  /** How long after a pause the text is passed on, in ms. */
  commitDelay?: number;
  /** The text after an edit: each pause, and on closing. */
  onChange: (next: InlineValue) => void;
  /** Closed: Escape, Enter where it closes, or focus moving away. */
  onDone: () => void;
  providers?: RichTextProviders;
};

/** The document is one run of words: text and line breaks. */
const InlineDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "inline*",
});

const withLink: readonly SelectionMark[] = ["bold", "italic", "code", "link"];
const withoutLink: readonly SelectionMark[] = ["bold", "italic", "code"];
const noMarkdown = () => "";

/** Block-level elements in pasted HTML, each followed by a line break. */
const pastedBlocks =
  "p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, dt, dd";
function breaksBetweenBlocks(html: string, multiline: boolean) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const block of doc.body.querySelectorAll(pastedBlocks))
    if (!block.querySelector(pastedBlocks))
      block.after(
        multiline ? doc.createElement("br") : doc.createTextNode(" "),
      );
  return doc.body.innerHTML;
}

/** The word around a place in the text, as positions. */
function wordAt(editor: Editor, pos: number) {
  const { doc } = editor.state;
  // A character per inline node, so offsets are positions.
  const text = doc.textBetween(0, doc.content.size, undefined, "￼");
  const at = Math.max(0, Math.min(pos, text.length));
  const start = text.slice(0, at).search(/[\p{L}\p{N}'’-]*$/u);
  const end =
    at + (text.slice(at).match(/^[\p{L}\p{N}'’-]*/u)?.[0].length ?? 0);
  return { from: start, to: end };
}

export function InlineTextEditor(props: InlineTextEditorProps) {
  const {
    as: Tag,
    className,
    style,
    attributes,
    rootRef,
    insideLink = false,
    providers,
  } = props;
  const live = useRef(props);
  live.current = props;
  const element = useRef<HTMLElement | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [link, setLink] = useState<LinkState>(null);
  const linkOpen = useRef(false);
  linkOpen.current = link !== null;
  const finishRef = useRef<() => void>(() => undefined);

  // Made once, on the element as it mounts, before the page paints.
  useLayoutEffect(() => {
    const dom = element.current;
    if (!dom) return;
    const { value, markdown, multiline, heading, focusAt } = live.current;
    const level =
      typeof live.current.as === "string"
        ? /^h([1-6])$/.exec(live.current.as)?.[1]
        : undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const openLink = (mode: "view" | "edit") => {
      if (!live.current.insideLink) setLink({ mode, key: Date.now() });
    };
    const keys = Extension.create({
      name: "inlineTextKeys",
      // Before the line break's own Shift+Enter and ⌘Enter.
      priority: 1000,
      addKeyboardShortcuts() {
        const lineBreak = () => this.editor.commands.setHardBreak();
        return {
          Enter: () => {
            if (heading || !multiline) finish();
            else lineBreak();
            return true;
          },
          "Shift-Enter": () => {
            if (multiline) lineBreak();
            else finish();
            return true;
          },
          "Mod-Enter": () => {
            finish();
            return true;
          },
          // A selection lets go first, then the text is done.
          Escape: () => {
            const { selection } = this.editor.state;
            if (!selection.empty)
              this.editor.commands.setTextSelection(selection.to);
            else finish();
            return true;
          },
          "Mod-k": () => {
            openLink("edit");
            return true;
          },
          // ⌘S passes the text on, then carries on to the page's save.
          "Mod-s": () => {
            flush();
            return false;
          },
        };
      },
    });
    const instance = new Editor({
      element: { mount: dom },
      extensions: [
        InlineDocument,
        StarterKit.configure({
          document: false,
          paragraph: false,
          heading: false,
          blockquote: false,
          bulletList: false,
          orderedList: false,
          listItem: false,
          listKeymap: false,
          codeBlock: false,
          horizontalRule: false,
          strike: false,
          underline: false,
          link: false,
          code: false,
          dropcursor: false,
          gapcursor: false,
          trailingNode: false,
          undoRedo: { depth: 200, newGroupDelay: 250 },
        }),
        // Code may be bold or a link's words, as Markdown allows.
        Code.extend({ excludes: "" }),
        Link.extend({ inclusive: false }).configure({
          openOnClick: false,
          enableClickSelection: false,
          autolink: false,
          linkOnPaste: !live.current.insideLink,
          defaultProtocol: "https",
          protocols: ["mailto", "tel"],
          HTMLAttributes: { rel: null, target: null, class: null },
          isAllowedUri: (url) => markdownLinkProblem(url) === null,
          shouldAutoLink: () => false,
        }),
        keys,
        SelectAllKey,
      ],
      content: inlineDoc(value, markdown),
      editorProps: {
        // Editable text to a screen reader (the editor's textbox), named by
        // what it is ("Heading 1"); Enter ends a heading, so it's one line.
        attributes: {
          role: "textbox",
          "aria-label": level ? `Heading ${level}` : live.current.label,
          "aria-multiline": String(multiline && !level),
          spellcheck: "true",
        },
        handleDOMEvents: {
          // On iOS ProseMirror lets Enter through and replays it without
          // Shift, which would close a heading rather than break its line.
          keydown: (_view, event) => {
            if (
              event.key !== "Enter" ||
              !event.shiftKey ||
              event.isComposing ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey
            )
              return false;
            event.preventDefault();
            if (multiline) instance.commands.setHardBreak();
            else finish();
            return true;
          },
        },
        // Pasted lines stay lines; in a label, spaces.
        clipboardTextParser: (text, $context) => {
          const { schema } = instance;
          const lineBreak = schema.nodes.hardBreak;
          const nodes = text
            .replace(/\r\n?/g, "\n")
            .split("\n")
            .flatMap((line, index) => [
              ...(index
                ? [
                    multiline && lineBreak
                      ? lineBreak.create()
                      : schema.text(" "),
                  ]
                : []),
              ...(line ? [schema.text(line, $context.marks())] : []),
            ]);
          return new Slice(Fragment.fromArray(nodes), 0, 0);
        },
        transformPastedHTML: (html) => breaksBetweenBlocks(html, multiline),
        handleClick: (_view, pos) => {
          if (!linkRangeAt(instance, pos)) return false;
          // After the click has put the cursor in the link.
          requestAnimationFrame(() => {
            if (!instance.isDestroyed && instance.isActive("link"))
              openLink("view");
          });
          return false;
        },
      },
      onUpdate: ({ transaction }) => {
        if (!transaction.docChanged) return;
        clearTimeout(timer);
        timer = setTimeout(flush, live.current.commitDelay ?? 250);
      },
      onBlur: () => {
        // Focus moving to the menu or the link box keeps it open.
        setTimeout(() => {
          if (done || instance.isDestroyed || linkOpen.current) return;
          // The window losing focus isn't the text losing it.
          if (!document.hasFocus()) return;
          const active = document.activeElement;
          if (
            active &&
            (dom.contains(active) ||
              active.closest(
                ".rich-text-bubble, [data-radix-popper-content-wrapper]",
              ))
          )
            return;
          finish();
        });
      },
    });
    let passed = instance.state.doc;
    function flush() {
      clearTimeout(timer);
      if (instance.isDestroyed || instance.state.doc.eq(passed)) return;
      passed = instance.state.doc;
      live.current.onChange(
        inlineValue(instance.getJSON(), { multiline: live.current.multiline }),
      );
    }
    function finish() {
      if (done) return;
      done = true;
      flush();
      live.current.onDone();
    }
    finishRef.current = finish;
    // The word that was double-clicked, chosen; else the cursor at the end.
    const hit =
      focusAt && instance.view.posAtCoords({ left: focusAt.x, top: focusAt.y });
    const end = instance.state.doc.content.size;
    instance.commands.setTextSelection(hit ? wordAt(instance, hit.pos) : end);
    instance.view.focus();
    setEditor(instance);
    return () => {
      flush();
      instance.destroy();
    };
  }, []);

  // The layer is draggable on the canvas; while typing, a drag would take
  // the selection. Its ref connects again as the block re-renders, so this
  // runs after each render.
  const handles = useRef(new Set<HTMLElement>());
  useLayoutEffect(() => {
    const handle = element.current?.closest<HTMLElement>('[draggable="true"]');
    if (!handle) return;
    handle.setAttribute("draggable", "false");
    handles.current.add(handle);
  });
  useLayoutEffect(
    () => () => {
      for (const handle of handles.current)
        handle.setAttribute("draggable", "true");
    },
    [],
  );

  return (
    <TooltipProvider delayDuration={400}>
      <Tag
        ref={(node: HTMLElement | null) => {
          element.current = node;
          rootRef?.(node);
        }}
        {...attributes}
        className={className ? `${className} site-md` : "site-md"}
        // ProseMirror keeps spaces as typed; the page shows them as typed.
        style={{ ...style, whiteSpace: "pre-wrap" }}
        data-editing=""
        data-inline-editor=""
        // The page editor's keys (Delete removes the layer) aren't for the
        // text; ⌘S still saves the page.
        onKeyDown={(event: KeyboardEvent) => {
          if (!savesPage(event)) event.stopPropagation();
        }}
        onDoubleClick={(event: MouseEvent) => event.stopPropagation()}
      />
      {editor && (
        <SelectionMenu
          editor={editor}
          onLink={() => {
            if (!insideLink) setLink({ mode: "edit", key: Date.now() });
          }}
          marks={insideLink ? withoutLink : withLink}
          onCanvas
        />
      )}
      {editor && !insideLink && (
        <LinkPopover
          editor={editor}
          state={link}
          providers={providers}
          markdown={noMarkdown}
          onCanvas
          onClose={(refocus) => {
            setLink(null);
            if (refocus) editor.commands.focus();
            // Closed by a click elsewhere: done, unless it was on the text.
            else
              setTimeout(() => {
                if (!editor.isDestroyed && !editor.isFocused)
                  finishRef.current();
              });
          }}
        />
      )}
    </TooltipProvider>
  );
}
