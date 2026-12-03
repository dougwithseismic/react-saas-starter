/*
 * The slim toolbar over the field, and the bubble toolbar over a selection.
 * Both are toolbars to assistive tech: one stop on Tab, arrow keys between
 * buttons, each button named, its shortcut in its tooltip, and its state
 * (pressed) announced. In a narrow field (the page editor's Style panel, a
 * phone) the less-used tools fold into a More menu, by the field's own width
 * (a container query), so the bar fits without scrolling; on a touch screen
 * every button is 40px.
 */
import type { HeadingLevel } from "@repo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Tooltip,
} from "@repo/ui";
import type { Editor } from "@tiptap/core";
import { isInTable, selectedRect } from "@tiptap/pm/tables";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowRightToLine,
  Bold,
  ChevronDown,
  Code,
  Code2,
  FileCode2,
  ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
  MoreHorizontal,
  Pilcrow,
  Strikethrough,
  Table2,
  Trash2,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isMac } from "../../lib/platform";
import {
  type BlockAction,
  blockActions,
  canvasMenuOptions,
  editorDom,
  keepCanvasKey,
  keepMenuKey,
  keyLabel,
  menuHost,
  textStyle,
  useMenuOnPage,
} from "./commands";

/** Arrow keys move between a toolbar's buttons (the ones showing); Tab leaves it. */
const toolbarItems = (bar: HTMLElement | null) =>
  Array.from(
    bar?.querySelectorAll<HTMLElement>("[data-toolbar-item]") ?? [],
  ).filter(
    (item) => !item.hasAttribute("disabled") && item.getClientRects().length,
  );

function useRovingFocus() {
  const bar = useRef<HTMLDivElement>(null);
  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const list = toolbarItems(bar.current);
    const index = list.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % list.length
        : event.key === "ArrowLeft"
          ? (index - 1 + list.length) % list.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? list.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    for (const item of list) item.tabIndex = -1;
    const target = list[next];
    if (target) {
      target.tabIndex = 0;
      target.focus();
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, []);
  // The first button is the toolbar's one stop on Tab until another is used.
  const onFocus = useCallback(() => {
    const list = toolbarItems(bar.current);
    if (!list.some((item) => item.tabIndex === 0) && list[0])
      list[0].tabIndex = 0;
  }, []);
  return { ref: bar, onKeyDown, onFocus };
}

function ToolButton({
  label,
  keys,
  icon: Icon,
  pressed,
  disabled,
  onClick,
  first,
  children,
}: {
  label: string;
  keys?: readonly string[];
  icon: LucideIcon;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  first?: boolean;
  children?: ReactNode;
}) {
  return (
    <Tooltip
      content={
        <span className="flex items-center gap-2">
          {label}
          {keys && (
            <span className="text-(--fr-text-muted)">{keyLabel(keys)}</span>
          )}
        </span>
      }
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-toolbar-item
        tabIndex={first ? 0 : -1}
        aria-label={label}
        aria-pressed={pressed === undefined ? undefined : pressed}
        aria-keyshortcuts={keys ? keyShortcut(keys) : undefined}
        data-state={pressed ? "on" : "off"}
        disabled={disabled}
        // Keep the text's selection while the button is pressed.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        className="rich-text-tool"
      >
        <Icon aria-hidden />
        {children}
      </Button>
    </Tooltip>
  );
}

/** keys as aria-keyshortcuts writes them: Meta+Alt+2 or Control+Alt+2. */
function keyShortcut(keys: readonly string[]) {
  const mac = isMac();
  return keys
    .map(
      (key) =>
        ({ mod: mac ? "Meta" : "Control", shift: "Shift", alt: "Alt" })[
          key as "mod"
        ] ?? key.toUpperCase(),
    )
    .join("+");
}

function Divider({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`mx-0.5 h-4 w-px shrink-0 bg-(--fr-panel-divider) ${className ?? ""}`}
    />
  );
}

/**
 * Tools that fold into the More menu when the field is narrow: `1` first
 * (task list, table, image), then `2` (the other lists), then `3` (Italic,
 * in the narrowest field). `rich-text.css` hides a fold by the field's
 * width; the More menu lists what's hidden.
 */
type FoldLevel = 1 | 2 | 3;

function Fold({ level, children }: { level: FoldLevel; children: ReactNode }) {
  return (
    <span className="rich-text-fold" data-fold={level}>
      {children}
    </span>
  );
}

/** Aligns every cell in the cursor's column: Markdown aligns columns, not cells. */
const align = (editor: Editor, value: "left" | "center" | "right" | null) =>
  editor
    .chain()
    .focus()
    .command(({ state, tr }) => {
      if (!isInTable(state)) return false;
      const { map, left, right, tableStart } = selectedRect(state);
      for (let row = 0; row < map.height; row++)
        for (let column = left; column < right; column++) {
          const pos = tableStart + (map.map[row * map.width + column] ?? 0);
          const cell = tr.doc.nodeAt(pos);
          if (cell && cell.attrs.align !== value)
            tr.setNodeMarkup(pos, undefined, { ...cell.attrs, align: value });
        }
      return true;
    })
    .run();

/** Everything the toolbar shows, read from the editor once per change. */
function useToolbarState(editor: Editor, levels: readonly HeadingLevel[]) {
  return useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      style: textStyle(current, levels),
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      strike: current.isActive("strike"),
      code: current.isActive("code"),
      link: current.isActive("link"),
      bulletList: current.isActive("bulletList"),
      orderedList: current.isActive("orderedList"),
      taskList: current.isActive("taskList"),
      blockquote: current.isActive("blockquote"),
      codeBlock: current.isActive("codeBlock"),
      table: current.isActive("table"),
      editable: current.isEditable,
    }),
  });
}

export function Toolbar({
  editor,
  levels,
  markdown,
  onMarkdown,
  onLink,
  onImage,
  canImage,
  readOnly,
  uploading = false,
  compact = false,
  code = false,
}: {
  editor: Editor | null;
  levels: readonly HeadingLevel[];
  /** A short field's tools: bold, italic, link and the two lists. */
  compact?: boolean;
  /** With `compact`, a comment's: a code block too. */
  code?: boolean;
  /** Markdown mode is on. */
  markdown: boolean;
  onMarkdown: (on: boolean) => void;
  /** An image is uploading: the Markdown switch waits for it. */
  uploading?: boolean;
  onLink: () => void;
  onImage: () => void;
  canImage: boolean;
  readOnly?: boolean;
}) {
  const roving = useRovingFocus();
  const tools = useScrollEdges();
  // A short field has no menu over its selection: Alt+F10 moves to these
  // tools instead, and Escape comes back to the text. A dialog round the
  // field hears Escape before the toolbar does, and would close: it's
  // marked as handled first, here.
  useEffect(() => {
    if (!compact || !editor) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (!target) return;
      if (event.key === "Escape") {
        if (roving.ref.current?.contains(target)) event.preventDefault();
        return;
      }
      if (!menuShortcut(event) || !editorDom(editor)?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      const first = toolbarItems(roving.ref.current)[0];
      if (first) {
        first.tabIndex = 0;
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [compact, editor, roving.ref]);
  return (
    <div
      ref={roving.ref}
      role="toolbar"
      aria-label={compact ? "Formatting (Alt+F10)" : "Formatting"}
      aria-orientation="horizontal"
      onKeyDown={(event) => {
        keepMenuKey(event);
        if (compact && editor && event.key === "Escape") {
          // Back to the text; not the dialog's Escape.
          event.preventDefault();
          event.stopPropagation();
          editor.commands.focus();
          return;
        }
        roving.onKeyDown(event);
      }}
      onFocus={roving.onFocus}
      className="rich-text-toolbar"
    >
      {/* A narrow field folds tools into More (rich-text.css); in one too
          narrow even for that they scroll sideways. Markdown stays put. */}
      <div
        ref={tools.ref}
        onScroll={tools.update}
        data-more={tools.more}
        className="rich-text-tools"
      >
        <div className="rich-text-tools-row">
          {editor && !markdown && !readOnly && compact ? (
            <CompactTools editor={editor} onLink={onLink} code={code} />
          ) : editor && !markdown && !readOnly ? (
            <Tools
              editor={editor}
              levels={levels}
              onLink={onLink}
              onImage={onImage}
              canImage={canImage}
            />
          ) : (
            <span className="px-2 text-(--fr-text-muted) text-[11px]">
              {readOnly ? "Read only" : "Markdown"}
            </span>
          )}
        </div>
      </div>
      {!readOnly && <Divider />}
      {!readOnly && (
        <Tooltip
          content={
            uploading
              ? "Wait for the image to finish uploading"
              : markdown
                ? "Show it formatted"
                : "Write the Markdown itself"
          }
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-toolbar-item
            // In Markdown it's the toolbar's only item, so its Tab stop.
            tabIndex={markdown ? 0 : -1}
            aria-label="Markdown"
            aria-pressed={markdown}
            aria-disabled={uploading || undefined}
            data-state={markdown ? "on" : "off"}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onMarkdown(!markdown)}
            className="rich-text-tool rich-text-mode gap-1"
          >
            <FileCode2 aria-hidden />
            <span className="rich-text-mode-label">Markdown</span>
          </Button>
        </Tooltip>
      )}
    </div>
  );
}

/** A short field's tools (RichTextVariant "compact"). */
function CompactTools({
  editor,
  onLink,
  code = false,
}: {
  editor: Editor;
  onLink: () => void;
  code?: boolean;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      link: current.isActive("link"),
      bulletList: current.isActive("bulletList"),
      orderedList: current.isActive("orderedList"),
      codeBlock: current.isActive("codeBlock"),
    }),
  });
  const run = (fn: (chain: ReturnType<Editor["chain"]>) => unknown) => () =>
    fn(editor.chain().focus());
  return (
    <>
      <ToolButton
        first
        label="Bold"
        keys={["mod", "b"]}
        icon={Bold}
        pressed={state.bold}
        onClick={run((chain) => chain.toggleBold().run())}
      />
      <ToolButton
        label="Italic"
        keys={["mod", "i"]}
        icon={Italic}
        pressed={state.italic}
        onClick={run((chain) => chain.toggleItalic().run())}
      />
      <ToolButton
        label="Link"
        keys={["mod", "k"]}
        icon={Link2}
        pressed={state.link}
        onClick={onLink}
      />
      <Divider />
      <ToolButton
        label="Bulleted list"
        keys={["mod", "shift", "8"]}
        icon={List}
        pressed={state.bulletList}
        onClick={run((chain) => chain.toggleBulletList().run())}
      />
      <ToolButton
        label="Numbered list"
        keys={["mod", "shift", "7"]}
        icon={ListOrdered}
        pressed={state.orderedList}
        onClick={run((chain) => chain.toggleOrderedList().run())}
      />
      {code && (
        <ToolButton
          label="Code block"
          keys={["mod", "alt", "c"]}
          icon={Code2}
          pressed={state.codeBlock}
          onClick={run((chain) => chain.toggleCodeBlock().run())}
        />
      )}
    </>
  );
}

/** Which ends of a sideways scroller have more past them, for its fade. */
function useScrollEdges() {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState<"start" | "end" | "both">();
  const update = useCallback(() => {
    const box = ref.current;
    if (!box) return;
    const start = box.scrollLeft > 1;
    const end = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
    setMore(start && end ? "both" : start ? "start" : end ? "end" : undefined);
  }, []);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, [update]);
  return { ref, more, update };
}

function Tools({
  editor,
  levels,
  onLink,
  onImage,
  canImage,
}: {
  editor: Editor;
  levels: readonly HeadingLevel[];
  onLink: () => void;
  onImage: () => void;
  canImage: boolean;
}) {
  const state = useToolbarState(editor, levels);
  const actions = useMemo(() => blockActions(levels), [levels]);
  const host = { pickImage: onImage };
  const byId = (id: string) => {
    const found = actions.find((each) => each.id === id);
    if (!found) throw new Error(`No block action "${id}"`);
    return found;
  };
  // The style menu: the text's kind, then the blocks that hold text.
  const styles = actions.filter(
    (action) => action.id === "paragraph" || action.id.startsWith("heading"),
  );
  const holders = actions.filter(
    (action) => action.id === "quote" || action.id === "code-block",
  );
  const current =
    [...styles, ...holders].find((action) => action.id === state.style) ??
    styles[0];
  const holding = (id: string) =>
    id === "quote" ? state.blockquote : state.codeBlock;
  const run = (fn: (chain: ReturnType<Editor["chain"]>) => unknown) => () =>
    fn(editor.chain().focus());
  // Plain text from a quote or code is out of it, not a paragraph inside.
  const choose = (chosen: BlockAction) =>
    chosen.id === "paragraph"
      ? editor.chain().focus().setParagraph().lift("blockquote").run()
      : chosen.run(editor, host);
  const italic = {
    tool: "italic",
    fold: 3 as const,
    label: "Italic",
    keys: ["mod", "i"],
    icon: Italic,
    pressed: state.italic,
    onClick: run((chain) => chain.toggleItalic().run()),
  };
  // The lists and the table as the slash menu names them (commands.ts).
  const pressed = {
    "bullet-list": state.bulletList,
    "ordered-list": state.orderedList,
    "task-list": state.taskList,
  };
  const lists = (["bullet-list", "ordered-list", "task-list"] as const).map(
    (id) => {
      const list = byId(id);
      return {
        tool: id,
        fold: id === "task-list" ? (1 as const) : (2 as const),
        label: list.label,
        keys: list.keys,
        icon: list.icon,
        pressed: pressed[id],
        onClick: () => list.run(editor, host),
      };
    },
  );
  const insertTable = () => byId("table").run(editor, host);
  const CurrentIcon = current?.icon ?? Pilcrow;
  const more = useRef<HTMLSpanElement>(null);
  const [folded, setFolded] = useState<ReadonlySet<number>>(new Set());
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip content="Text style">
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-toolbar-item
              tabIndex={0}
              aria-label={`Text style: ${current?.label ?? "Paragraph"}`}
              onMouseDown={(event) => event.preventDefault()}
              className="rich-text-tool rich-text-style justify-between"
            >
              <CurrentIcon aria-hidden className="rich-text-style-icon" />
              <span className="rich-text-style-label truncate">
                {current?.label ?? "Paragraph"}
              </span>
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent
          align="start"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editor.view.focus();
          }}
        >
          {styles.map((action) => (
            <DropdownMenuItem
              key={action.id}
              onSelect={() => choose(action)}
              data-active={action.id === state.style || undefined}
              className="data-[active]:font-[550]"
            >
              <action.icon aria-hidden />
              {action.label}
              {action.keys && (
                <DropdownMenuShortcut>
                  {keyLabel(action.keys)}
                </DropdownMenuShortcut>
              )}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {holders.map((action) => (
            <DropdownMenuItem
              key={action.id}
              onSelect={() => choose(action)}
              data-active={holding(action.id) || undefined}
              className="data-[active]:font-[550]"
            >
              <action.icon aria-hidden />
              {action.label}
              {action.keys && (
                <DropdownMenuShortcut>
                  {keyLabel(action.keys)}
                </DropdownMenuShortcut>
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Divider className="rich-text-style-divider" />
      <ToolButton
        label="Bold"
        keys={["mod", "b"]}
        icon={Bold}
        pressed={state.bold}
        onClick={run((chain) => chain.toggleBold().run())}
      />
      <Fold level={3}>
        <ToolButton {...italic} />
      </Fold>
      <ToolButton
        label="Link"
        keys={["mod", "k"]}
        icon={Link2}
        pressed={state.link}
        onClick={onLink}
      />
      <Fold level={2}>
        <Divider />
      </Fold>
      {lists.map((button) => (
        <Fold key={button.tool} level={button.fold}>
          <ToolButton {...button} />
        </Fold>
      ))}
      <Fold level={1}>
        <Divider />
        {state.table ? (
          <TableMenu editor={editor} />
        ) : (
          <ToolButton label="Table" icon={Table2} onClick={insertTable} />
        )}
        {canImage && (
          <ToolButton label="Image" icon={ImageIcon} onClick={onImage} />
        )}
      </Fold>
      <span ref={more} className="rich-text-more">
        <DropdownMenu
          modal={false}
          onOpenChange={(open) => {
            if (open) setFolded(foldedAt(more.current));
          }}
        >
          <Tooltip content="More formatting">
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-toolbar-item
                tabIndex={-1}
                aria-label="More formatting"
                onMouseDown={(event) => event.preventDefault()}
                className="rich-text-tool"
              >
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>
          <MoreMenu
            editor={editor}
            folded={folded}
            items={[italic, ...lists]}
            table={state.table}
            onTable={insertTable}
            onImage={canImage ? onImage : undefined}
          />
        </DropdownMenu>
      </span>
    </>
  );
}

/** Which `Fold`s rich-text.css has hidden at the field's current width. */
function foldedAt(from: HTMLElement | null): ReadonlySet<number> {
  const folds =
    from
      ?.closest(".rich-text-toolbar")
      ?.querySelectorAll<HTMLElement>(".rich-text-fold") ?? [];
  return new Set(
    Array.from(folds)
      .filter((fold) => getComputedStyle(fold).display === "none")
      .map((fold) => Number(fold.dataset.fold)),
  );
}

/** The tools folded away in a narrow field, in a menu at the bar's end. */
function MoreMenu({
  editor,
  folded,
  items,
  table,
  onTable,
  onImage,
}: {
  editor: Editor;
  folded: ReadonlySet<number>;
  items: {
    tool: string;
    fold: FoldLevel;
    label: string;
    keys?: readonly string[];
    icon: LucideIcon;
    pressed: boolean;
    onClick: () => void;
  }[];
  table: boolean;
  onTable: () => void;
  onImage?: () => void;
}) {
  return (
    <DropdownMenuContent
      align="end"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        editor.view.focus();
      }}
    >
      {items
        .filter((item) => folded.has(item.fold))
        .map((item) => (
          <DropdownMenuItem
            key={item.tool}
            onSelect={item.onClick}
            data-active={item.pressed || undefined}
            className="data-[active]:font-[550]"
          >
            <item.icon aria-hidden />
            {item.label}
            {item.keys && (
              <DropdownMenuShortcut>{keyLabel(item.keys)}</DropdownMenuShortcut>
            )}
          </DropdownMenuItem>
        ))}
      {folded.has(1) && (
        <>
          <DropdownMenuSeparator />
          {table ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Table2 aria-hidden />
                Table
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <TableItems editor={editor} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            <DropdownMenuItem onSelect={onTable}>
              <Table2 aria-hidden />
              Table
            </DropdownMenuItem>
          )}
          {onImage && (
            <DropdownMenuItem onSelect={onImage}>
              <ImageIcon aria-hidden />
              Image
            </DropdownMenuItem>
          )}
        </>
      )}
    </DropdownMenuContent>
  );
}

/** Rows, columns and alignment of the table the cursor is in. */
function TableMenu({ editor }: { editor: Editor }) {
  return (
    <DropdownMenu modal={false}>
      <Tooltip content="Table">
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-toolbar-item
            tabIndex={-1}
            aria-label="Table options"
            data-state="on"
            onMouseDown={(event) => event.preventDefault()}
            className="rich-text-tool gap-0.5"
          >
            <Table2 aria-hidden />
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <TableItems editor={editor} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What can be done to the table the cursor is in, as menu items. */
function TableItems({ editor }: { editor: Editor }) {
  const run = (fn: (chain: ReturnType<Editor["chain"]>) => unknown) => () =>
    fn(editor.chain().focus());
  return (
    <>
      <DropdownMenuItem onSelect={run((chain) => chain.addRowAfter().run())}>
        <ArrowDownToLine aria-hidden />
        Add a row below
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={run((chain) => chain.addColumnAfter().run())}>
        <ArrowRightToLine aria-hidden />
        Add a column to the right
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => align(editor, "left")}>
        <AlignLeft aria-hidden />
        Align column left
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => align(editor, "center")}>
        <AlignCenter aria-hidden />
        Centre column
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => align(editor, "right")}>
        <AlignRight aria-hidden />
        Align column right
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={run((chain) => chain.deleteRow().run())}>
        <Trash2 aria-hidden />
        Delete this row
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={run((chain) => chain.deleteColumn().run())}>
        <Trash2 aria-hidden />
        Delete this column
      </DropdownMenuItem>
      <DropdownMenuItem
        variant="destructive"
        onSelect={run((chain) => chain.deleteTable().run())}
      >
        <Trash2 aria-hidden />
        Delete the table
      </DropdownMenuItem>
    </>
  );
}

/** Over a text selection: bold, italic, strikethrough, code and link. */
// Kept the same between renders, as the image menu's are: the menu applies
// its options again whenever one of these changes.
const selectionMenuOptions = (placement: "top" | "bottom") =>
  ({ placement, offset: 8, flip: true, shift: { padding: 8 } }) as const;
const selectionMenuAbove = selectionMenuOptions("top");
// Under the selection on a phone, where the system's own menu sits above it.
const selectionMenuBelow = selectionMenuOptions("bottom");
const showSelectionMenu = ({
  editor,
  state,
  from,
  to,
}: {
  editor: Editor;
  state: Editor["state"];
  from: number;
  to: number;
}) => {
  if (!editor.isEditable || from === to) return false;
  if (editor.isActive("codeBlock") || editor.isActive("image")) return false;
  return state.doc.textBetween(from, to, " ").trim().length > 0;
};

/** The marks a selection menu offers, in its order. */
export type SelectionMark = "bold" | "italic" | "strike" | "code" | "link";
const allMarks: readonly SelectionMark[] = [
  "bold",
  "italic",
  "strike",
  "code",
  "link",
];

/** The shortcut that moves focus to the selection's menu: Alt+F10. */
export const menuShortcut = (event: {
  altKey: boolean;
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}) => event.altKey && !event.metaKey && !event.ctrlKey && event.key === "F10";

/**
 * Over a text selection. From the keyboard, Alt+F10 moves into it (choosing
 * the word at the cursor when nothing is chosen), the arrow keys move along
 * it and Escape goes back to the text, the selection kept.
 */
export function SelectionMenu({
  editor,
  onLink,
  marks = allMarks,
  onCanvas = false,
}: {
  editor: Editor;
  onLink: () => void;
  marks?: readonly SelectionMark[];
  /**
   * Over a page's text on the canvas: the menu follows the canvas as it
   * scrolls, sits above the editor's panels, and its keys stay its own
   * rather than reaching the page editor's shortcuts.
   */
  onCanvas?: boolean;
}) {
  const roving = useRovingFocus();
  useEffect(() => {
    // On the document, before the text's own keys, for whichever element
    // the editor has when the key comes.
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!menuShortcut(event)) return;
      const dom = editorDom(editor);
      if (
        !dom ||
        !(event.target instanceof Node) ||
        !dom.contains(event.target)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const { from, to, $from } = editor.state.selection;
      if (from === to) {
        // The word at the cursor, so there's something to format.
        // A character per inline node, so offsets are positions.
        const text = $from.parent.textBetween(
          0,
          $from.parent.content.size,
          undefined,
          "\ufffc",
        );
        const at = $from.parentOffset;
        const start = text.slice(0, at).search(/[\p{L}\p{N}'’-]*$/u);
        const end =
          at + (text.slice(at).match(/^[\p{L}\p{N}'’-]*/u)?.[0].length ?? 0);
        if (end > start)
          editor.commands.setTextSelection({
            from: from - (at - start),
            to: from + (end - at),
          });
      }
      // After the menu has shown for the new selection.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const first = toolbarItems(roving.ref.current)[0];
          if (first) {
            first.tabIndex = 0;
            first.focus();
          }
        }),
      );
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [editor, roving.ref]);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      strike: current.isActive("strike"),
      code: current.isActive("code"),
      link: current.isActive("link"),
    }),
  });
  const coarse =
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: coarse)").matches;
  const appendTo = useCallback(() => menuHost(editor), [editor]);
  const menu = useRef<HTMLDivElement | null>(null);
  useMenuOnPage(editor, menu, "richTextSelectionMenu");
  // On the canvas, the scrolling element the text is in.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per editor
  const options = useMemo(() => {
    const base = coarse ? selectionMenuBelow : selectionMenuAbove;
    return onCanvas ? canvasMenuOptions(editor, base) : base;
  }, [editor, onCanvas]);
  const run = (fn: (chain: ReturnType<Editor["chain"]>) => unknown) => () =>
    fn(editor.chain().focus());
  return (
    <BubbleMenu
      ref={menu}
      editor={editor}
      className={
        onCanvas
          ? "rich-text-bubble rich-text-bubble-canvas"
          : "rich-text-bubble"
      }
      appendTo={appendTo}
      pluginKey="richTextSelectionMenu"
      shouldShow={showSelectionMenu}
      options={options}
    >
      <div
        ref={roving.ref}
        role="toolbar"
        aria-label="Format the selection (Alt+F10)"
        onKeyDown={(event) => {
          // The page editor's shortcuts (Delete removes the layer) aren't
          // for the menu's buttons.
          if (onCanvas) keepCanvasKey(event);
          else keepMenuKey(event);
          if (event.key === "Escape") {
            // Back to the text, the selection kept; not the field's Escape.
            event.preventDefault();
            event.stopPropagation();
            editor.commands.focus();
            return;
          }
          roving.onKeyDown(event);
        }}
        onFocus={roving.onFocus}
        className="rich-text-floating flex items-center gap-0.5 rounded-xl bg-(--fr-menu) p-1 shadow-(--fr-modal-shadow)"
      >
        {marks.map((mark, index) =>
          mark === "link" ? (
            <ToolButton
              key={mark}
              first={index === 0}
              label="Link"
              keys={["mod", "k"]}
              icon={Link2}
              pressed={state.link}
              onClick={onLink}
            />
          ) : (
            <ToolButton
              key={mark}
              first={index === 0}
              label={markButtons[mark].label}
              keys={markButtons[mark].keys}
              icon={markButtons[mark].icon}
              pressed={state[mark]}
              onClick={run((chain) => chain.toggleMark(mark).run())}
            />
          ),
        )}
      </div>
    </BubbleMenu>
  );
}

const markButtons = {
  bold: { label: "Bold", keys: ["mod", "b"], icon: Bold },
  italic: { label: "Italic", keys: ["mod", "i"], icon: Italic },
  strike: {
    label: "Strikethrough",
    keys: ["mod", "shift", "x"],
    icon: Strikethrough,
  },
  code: { label: "Inline code", keys: ["mod", "e"], icon: Code },
} as const satisfies Record<
  Exclude<SelectionMark, "link">,
  { label: string; keys: readonly string[]; icon: LucideIcon }
>;
