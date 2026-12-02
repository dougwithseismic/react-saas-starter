/*
 * Writing on the canvas with formatting (PRD 97 part B): a Text block's
 * bold, italic, code and links from a menu over the selection, and an
 * Article's body in the rich text editor, both in place on the page. The
 * editors are TipTap, which a published page never loads: the editor's
 * screens load them (`features/markdown/canvas-editors.tsx`) and hand them
 * down here. Until they arrive, or where nobody provides them, text edits
 * as plain text and an Article's body in the panel, as before.
 */
import {
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { InlineTextEditorProps } from "../../../components/rich-text/inline";

export type CanvasArticleProps = {
  /** The editable area's id: the panel's field points at it. */
  id: string;
  /** Markdown. */
  value: string;
  /** Each pause's Markdown, as one undo step on the page. */
  onChange: (markdown: string) => void;
  /** Escape or Done, the text passed on. */
  onDone: () => void;
  /** Where it was double-clicked, for the cursor. */
  focusAt?: { x: number; y: number };
  /** The article's address, which the link box never offers. */
  self?: string;
};

export type CanvasEditors = {
  InlineText: ComponentType<Omit<InlineTextEditorProps, "providers">>;
  Article: ComponentType<CanvasArticleProps>;
};

export const CanvasEditorsContext = createContext<CanvasEditors | null>(null);

/** The canvas's editors, once the screen has loaded them. */
export const useCanvasEditors = () => useContext(CanvasEditorsContext);

let loaded: CanvasEditors | null = null;
let loading: Promise<CanvasEditors> | null = null;

/**
 * Loads the editors as the page editor opens, in the background, and hands
 * them to the blocks inside. A failed load leaves plain text editing, and
 * the next editor to open tries again.
 */
export function CanvasEditorsProvider({ children }: { children: ReactNode }) {
  const [editors, setEditors] = useState(loaded);
  useEffect(() => {
    if (editors) return;
    let current = true;
    loading ??= import("../../markdown/canvas-editors").then((module) => {
      loaded = module.canvasEditors;
      return loaded;
    });
    loading.then(
      (value) => {
        if (current) setEditors(value);
      },
      () => {
        loading = null;
      },
    );
    return () => {
      current = false;
    };
  }, [editors]);
  return (
    <CanvasEditorsContext.Provider value={editors}>
      {children}
    </CanvasEditorsContext.Provider>
  );
}

/*
 * Which block's text is open on the canvas ("<node>:<path>"), so its field
 * in the panel can say so rather than edit the same text twice.
 */
let open: string | null = null;
const listeners = new Set<() => void>();

export const canvasEditing = {
  get: () => open,
  set(key: string | null) {
    if (open === key) return;
    open = key;
    for (const listener of listeners) listener();
  },
  /** Lets go of `key` only if it's still the one open. */
  release(key: string) {
    if (open === key) canvasEditing.set(null);
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const canvasEditingKey = (node: string, path: string) =>
  `${node}:${path}`;

/** Whether this block's text is open on the canvas. */
export function useOpenOnCanvas(key: string) {
  return useSyncExternalStore(
    canvasEditing.subscribe,
    () => canvasEditing.get() === key,
    () => false,
  );
}
