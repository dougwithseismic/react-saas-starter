/*
 * The slash menu: "/" on an empty line lists the blocks the field can add,
 * filtered as you type, in the look of the page editor's quick actions
 * (PRD 77). Arrow keys move, Enter adds, Escape closes.
 */
import { cn } from "@repo/ui";
import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { ReactRenderer } from "@tiptap/react";
import Suggestion, {
  exitSuggestion,
  type SuggestionKeyDownProps,
  type SuggestionProps,
} from "@tiptap/suggestion";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  type ActionHost,
  type BlockAction,
  keyLabel,
  menuHost,
} from "./commands";

/** Actions whose name or other words start with what was typed. */
export function matchActions(actions: BlockAction[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return actions;
  const score = (action: BlockAction) => {
    const label = action.label.toLowerCase();
    const all = `${label} ${action.keywords}`.split(/\s+/);
    if (!words.every((word) => all.some((part) => part.startsWith(word))))
      return -1;
    return label.startsWith(words[0] ?? "") ? 2 : 1;
  };
  return actions
    .map((action) => ({ action, rank: score(action) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => b.rank - a.rank)
    .map((entry) => entry.action);
}

type ListHandle = { onKeyDown: (event: KeyboardEvent) => boolean };
type ListProps = SuggestionProps<BlockAction, BlockAction>;

const SlashList = forwardRef<ListHandle, ListProps>(function SlashList(
  { items, command, query },
  ref,
) {
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new query starts at the top
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") {
        setActive((index) => (index + 1) % items.length);
        return true;
      }
      if (event.key === "ArrowUp") {
        setActive((index) => (index - 1 + items.length) % items.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const item = items[active];
        if (item) command(item);
        return true;
      }
      return false;
    },
  }));
  return (
    <div
      ref={list}
      role="listbox"
      aria-label="Add a block"
      className="rich-text-slash z-50 max-h-[min(320px,45vh)] w-64 overflow-y-auto overscroll-contain rounded-xl bg-(--fr-menu) p-1.5 text-popover-foreground shadow-(--fr-modal-shadow)"
    >
      {items.length === 0 ? (
        <p className="px-2.5 py-3 text-(--fr-text-muted) text-[12px]">
          Nothing matches “{query}”.
        </p>
      ) : (
        items.map((item, index) => (
          <div
            key={item.id}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            data-index={index}
            data-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => command(item)}
            onKeyDown={() => undefined}
            className={cn(
              "flex h-9 cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 text-[13px] outline-none data-[selected=true]:bg-accent [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-(--fr-text-muted)",
              "pointer-coarse:h-11",
            )}
          >
            <item.icon aria-hidden />
            <span className="flex-1 truncate">{item.label}</span>
            {item.keys ? (
              <span className="text-(--fr-text-muted) text-[11px]">
                {keyLabel(item.keys)}
              </span>
            ) : item.markdown ? (
              <code className="font-mono text-(--fr-text-muted) text-[11px]">
                {item.markdown}
              </code>
            ) : null}
          </div>
        ))
      )}
    </div>
  );
});

/**
 * The "/" trigger. `actions` and `host` are read when it opens, so the field
 * can change them without rebuilding the editor.
 */
export function slashCommands(
  actions: () => BlockAction[],
  host: () => ActionHost,
) {
  return Extension.create({
    name: "slashCommands",
    addProseMirrorPlugins() {
      const pluginKey = new PluginKey("slashCommands");
      return [
        Suggestion<BlockAction, BlockAction>({
          editor: this.editor,
          pluginKey,
          char: "/",
          startOfLine: true,
          // Only on a line of its own, outside tables and code.
          allow: ({ state, range }) => {
            const $from = state.doc.resolve(range.from);
            if ($from.parent.type.name !== "paragraph") return false;
            for (let depth = $from.depth; depth > 0; depth -= 1)
              if (/^table/.test($from.node(depth).type.name)) return false;
            return (
              $from.parentOffset === 0 &&
              $from.parent.content.size === range.to - range.from
            );
          },
          items: ({ query }) => matchActions(actions(), query),
          command: ({ editor, range, props }) => {
            editor.chain().focus().deleteRange(range).run();
            props.run(editor, host());
          },
          placement: "bottom-start",
          render: () => {
            let list: ReactRenderer<ListHandle, ListProps> | null = null;
            let unmount: (() => void) | undefined;
            let onEscape: ((event: KeyboardEvent) => void) | undefined;
            return {
              onStart: (props) => {
                list = new ReactRenderer(SlashList, {
                  props,
                  editor: props.editor,
                });
                // In the field rather than on the body, which takes no
                // clicks while a dialog is open.
                const element = list.element as HTMLElement;
                // Above the toolbar, which stays at the top as text scrolls.
                element.style.zIndex = "3";
                menuHost(props.editor).append(element);
                unmount = props.mount(element);
                // Escape closes the menu, not a dialog round the field,
                // which hears it before the editor does. ProseMirror then
                // leaves the handled key alone, so the menu closes here.
                const { view } = props.editor;
                onEscape = (event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  exitSuggestion(view, pluginKey);
                };
                window.addEventListener("keydown", onEscape, true);
              },
              onUpdate: (props) => list?.updateProps(props),
              onKeyDown: ({ event }: SuggestionKeyDownProps) =>
                event.key !== "Escape" &&
                (list?.ref?.onKeyDown(event) ?? false),
              onExit: () => {
                if (onEscape)
                  window.removeEventListener("keydown", onEscape, true);
                onEscape = undefined;
                unmount?.();
                unmount = undefined;
                list?.element.remove();
                list?.destroy();
                list = null;
              },
            };
          },
        }),
      ];
    },
  });
}
