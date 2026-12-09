/*
 * What the toolbar, the slash menu and the shortcuts can do to the text, in
 * one list, so each names and labels an action the same way.
 */
import type { HeadingLevel } from "@repo/contracts";
import type { Editor } from "@tiptap/core";
import {
  Clapperboard,
  Code2,
  Columns2,
  CreditCard,
  Heading2,
  Heading3,
  Heading4,
  ImageIcon,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
  Minus,
  MousePointerClick,
  Pilcrow,
  Quote,
  Table2,
} from "lucide-react";
import { type RefObject, useEffect } from "react";
import { isMac } from "../../lib/platform";
import { insertEmailButton, insertEmailColumns } from "./email-blocks";

/** A shortcut as it's written on this computer: ⌥⌘2 on a Mac, Ctrl+Alt+2 elsewhere. */
export function keyLabel(keys: readonly string[], mac = isMac()) {
  if (mac)
    return keys
      .map(
        (key) =>
          ({ mod: "⌘", shift: "⇧", alt: "⌥" })[key as "mod"] ??
          key.toUpperCase(),
      )
      .join("");
  return keys
    .map(
      (key) =>
        ({ mod: "Ctrl", shift: "Shift", alt: "Alt" })[key as "mod"] ??
        key.toUpperCase(),
    )
    .join("+");
}

/** Headings by level, named as a writer would. */
const headingNames: Record<HeadingLevel, string> = {
  2: "Heading",
  3: "Subheading",
  4: "Minor heading",
};
const headingIcons: Record<HeadingLevel, LucideIcon> = {
  2: Heading2,
  3: Heading3,
  4: Heading4,
};

/** What a block action can ask of the editor around it. */
export type ActionHost = {
  /** Open the media library to add an image. */
  pickImage: () => void;
  /** Open the media library to add a video (fields with `video`). */
  pickVideo?: () => void;
  /** Choose a post or product for a card (fields with `emailBlocks`). */
  pickCard?: () => void;
};

export type BlockAction = {
  id: string;
  label: string;
  /** Other words the slash menu matches. */
  keywords: string;
  icon: LucideIcon;
  /** The Markdown it writes, shown as a hint. */
  markdown: string;
  keys?: readonly string[];
  run: (editor: Editor, host: ActionHost) => void;
  isActive?: (editor: Editor) => boolean;
};

/** What a short field offers (RichTextVariant "compact"). */
const compactActions = new Set(["paragraph", "bullet-list", "ordered-list"]);

/**
 * Block actions in the order the menus show them, for a field's heading
 * levels; with `video` a library video too, with `emailBlocks` an email's
 * button, card and two columns, and `compact` keeps a short field's few
 * (with `code`, a comment's: code blocks too).
 */
export function blockActions(
  levels: readonly HeadingLevel[],
  { video = false, compact = false, code = false, emailBlocks = false } = {},
): BlockAction[] {
  const all = [
    ...blockActionList(levels, video),
    ...(emailBlocks ? emailActions : []),
  ];
  return compact
    ? all.filter(
        (action) =>
          compactActions.has(action.id) || (code && action.id === "code-block"),
      )
    : all;
}

function blockActionList(
  levels: readonly HeadingLevel[],
  video: boolean,
): BlockAction[] {
  return [
    {
      id: "paragraph",
      label: "Paragraph",
      keywords: "text body normal plain",
      icon: Pilcrow,
      markdown: "",
      keys: ["mod", "alt", "0"],
      run: (editor) => editor.chain().focus().setParagraph().run(),
      isActive: (editor) => editor.isActive("paragraph"),
    },
    ...levels.map(
      (level): BlockAction => ({
        id: `heading-${level}`,
        label: headingNames[level],
        keywords: `heading title section h${level} ${"#".repeat(level)}`,
        icon: headingIcons[level],
        markdown: "#".repeat(level),
        keys: ["mod", "alt", String(level)],
        run: (editor) => editor.chain().focus().setHeading({ level }).run(),
        isActive: (editor) => editor.isActive("heading", { level }),
      }),
    ),
    {
      id: "bullet-list",
      label: "Bulleted list",
      keywords: "bullets unordered ul points",
      icon: List,
      markdown: "-",
      keys: ["mod", "shift", "8"],
      run: (editor) => editor.chain().focus().toggleBulletList().run(),
      isActive: (editor) => editor.isActive("bulletList"),
    },
    {
      id: "ordered-list",
      label: "Numbered list",
      keywords: "numbers ordered ol steps",
      icon: ListOrdered,
      markdown: "1.",
      keys: ["mod", "shift", "7"],
      run: (editor) => editor.chain().focus().toggleOrderedList().run(),
      isActive: (editor) => editor.isActive("orderedList"),
    },
    {
      id: "task-list",
      label: "Task list",
      keywords: "todo checklist checkbox tasks",
      icon: ListChecks,
      markdown: "[ ]",
      keys: ["mod", "shift", "9"],
      run: (editor) => editor.chain().focus().toggleTaskList().run(),
      isActive: (editor) => editor.isActive("taskList"),
    },
    {
      id: "quote",
      label: "Quote",
      keywords: "blockquote citation pull",
      icon: Quote,
      markdown: ">",
      keys: ["mod", "shift", "b"],
      run: (editor) => editor.chain().focus().toggleBlockquote().run(),
      isActive: (editor) => editor.isActive("blockquote"),
    },
    {
      id: "code-block",
      label: "Code block",
      keywords: "code snippet pre fence",
      icon: Code2,
      markdown: "```",
      keys: ["mod", "alt", "c"],
      run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
      isActive: (editor) => editor.isActive("codeBlock"),
    },
    {
      id: "table",
      label: "Table",
      keywords: "grid rows columns",
      icon: Table2,
      markdown: "|",
      run: (editor) =>
        editor
          .chain()
          .focus()
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
      isActive: (editor) => editor.isActive("table"),
    },
    {
      id: "image",
      label: "Image",
      keywords: "picture photo media library",
      icon: ImageIcon,
      markdown: "![]",
      run: (_editor, host) => host.pickImage(),
    },
    ...(video
      ? [
          {
            id: "video",
            label: "Video",
            keywords: "film clip movie media library player",
            icon: Clapperboard,
            markdown: "::video",
            run: (_editor: Editor, host: ActionHost) => host.pickVideo?.(),
          } satisfies BlockAction,
        ]
      : []),
    {
      id: "divider",
      label: "Divider",
      keywords: "rule line separator hr",
      icon: Minus,
      markdown: "---",
      run: (editor) => editor.chain().focus().setHorizontalRule().run(),
    },
  ];
}

/** An email's blocks (PRD 145 part B), after the Markdown ones. */
const emailActions: BlockAction[] = [
  {
    id: "email-button",
    label: "Button",
    keywords: "button call to action cta link email",
    icon: MousePointerClick,
    markdown: "::button",
    run: (editor) => insertEmailButton(editor),
  },
  {
    id: "email-card",
    label: "Post or product card",
    keywords: "card post product store shop newsletter email",
    icon: CreditCard,
    markdown: "::card",
    run: (_editor, host) => host.pickCard?.(),
  },
  {
    id: "email-columns",
    label: "Two columns",
    keywords: "columns side by side split layout email",
    icon: Columns2,
    markdown: ":::columns",
    run: (editor) => insertEmailColumns(editor),
  },
];

/**
 * The text style a selection is in: code, a heading level, a quote or a
 * paragraph, as the toolbar's style menu names it.
 */
export function textStyle(editor: Editor, levels: readonly HeadingLevel[]) {
  if (editor.isActive("codeBlock")) return "code-block";
  for (const level of levels)
    if (editor.isActive("heading", { level })) return `heading-${level}`;
  if (editor.isActive("blockquote")) return "quote";
  return "paragraph";
}

/**
 * Where menus over the text go: the field's frame, outside the writing area,
 * whose site styles would otherwise restyle the admin's buttons. A text on
 * the page editor's canvas has no frame: its menus go on the page's body,
 * over the canvas's tools (`onCanvas`, rich-text-bubble-canvas).
 */
export const menuHost = (editor: Editor): HTMLElement =>
  editorDom(editor)?.closest<HTMLElement>(".rich-text") ?? document.body;

/** The nearest element around this one that scrolls, if any. */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const { overflowY } = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(overflowY)) return node;
  }
  return null;
}

/**
 * A menu's options over a text on the canvas: it follows the element the
 * canvas scrolls in, not the window.
 */
export function canvasMenuOptions<Options extends object>(
  editor: Editor,
  options: Options,
): Options & { scrollTarget?: HTMLElement } {
  const dom = editorDom(editor);
  const scrollTarget = dom ? scrollParent(dom) : null;
  return scrollTarget ? { ...options, scrollTarget } : options;
}

type Keys = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};
type Key = Keys & {
  target: EventTarget | null;
  preventDefault: () => void;
  stopPropagation: () => void;
};

/** ⌘S (Ctrl+S): the page's save, which a text being edited passes on. */
export const savesPage = (event: Keys) =>
  (event.metaKey || event.ctrlKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === "s";

const typedIn = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement);

/**
 * Backspace or Delete on one of the text's buttons (a menu's Bold, the
 * Done button) does nothing. WebKit would otherwise delete the words still
 * selected behind the button, and the menu would go with them.
 */
export function keepMenuKey(event: Key) {
  if (
    (event.key === "Backspace" || event.key === "Delete") &&
    !typedIn(event.target)
  )
    event.preventDefault();
}

/**
 * Keeps a key in a text on the canvas, or in its menus, from the page
 * editor's shortcuts: Backspace on the menu's Bold or the Done button is
 * the text's, never "delete the layer". Escape (done with the text) and ⌘S
 * (save the page) go on.
 */
export function keepCanvasKey(event: Key) {
  if (event.key === "Escape" || savesPage(event)) return;
  event.stopPropagation();
  keepMenuKey(event);
}

/**
 * The editor's element, or null before it's mounted or once it's gone: an
 * effect can run for an editor that `useEditor` has already replaced (a
 * panel hidden and shown again), whose view throws when it's read.
 */
export function editorDom(editor: Editor): HTMLElement | null {
  if (editor.isDestroyed) return null;
  try {
    return editor.view.dom;
  } catch {
    return null;
  }
}

/**
 * Keeps a menu over the text on the page when its effects run twice
 * (StrictMode in development, or a panel shown again quickly). TipTap's
 * menu takes its element off the page a frame after the old plugin goes,
 * even when the new one has just shown it for a selection made before it
 * was registered, as a Text block's double-clicked word is: put back, the
 * menu stays where it belongs.
 */
export function useMenuOnPage(
  editor: Editor,
  menu: RefObject<HTMLElement | null>,
  pluginKey: string,
) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const element = menu.current;
      if (
        !element ||
        element.isConnected ||
        element.style.visibility !== "visible" ||
        !editorDom(editor)
      )
        return;
      menuHost(editor).appendChild(element);
      editor.view.dispatch(
        editor.state.tr.setMeta(pluginKey, "updatePosition"),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, menu, pluginKey]);
}
