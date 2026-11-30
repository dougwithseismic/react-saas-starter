/*
 * Which state the Style panel edits (Default, Hover or Pressed, PRD 79) and
 * what the canvas previews: the selected layer drawn in that state, its
 * transition replayed, or its scroll effect played once. Nothing here is
 * saved; it lives beside the canvas and the panel in both editors.
 */
import { useEditor } from "@craftjs/core";
import type { StyleState, StyleView } from "@repo/contracts";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  createStylePreview,
  StylePreviewContext,
} from "../site/primitives/style";

export type EditState = "default" | StyleState;

type StyleStateValue = {
  state: EditState;
  setState: (state: EditState) => void;
  /** Shows `view` on the selected layer for `ms`, then what the tab shows. */
  play: (view: StyleView, ms: number) => void;
};

const StyleStateContext = createContext<StyleStateValue>({
  state: "default",
  setState: () => {},
  play: () => {},
});

export const useStyleState = () => useContext(StyleStateContext);

/** The layer being edited, its tab, and what its preview is playing. */
type Edit = { id: string | null; state: EditState; playing: StyleView | null };

export function StyleStateProvider({ children }: { children: ReactNode }) {
  const { selected } = useEditor((editor) => {
    const [id] = editor.events.selected;
    return { selected: id && editor.nodes[id] ? id : null };
  });
  const [edit, setEdit] = useState<Edit>({
    id: selected,
    state: "default",
    playing: null,
  });
  // A new selection starts on Default with nothing playing. Resetting while
  // rendering means the new layer is never drawn in the old one's state.
  if (edit.id !== selected)
    setEdit({ id: selected, state: "default", playing: null });
  const timer = useRef(0);
  const frame = useRef(0);
  const setState = useCallback(
    (state: EditState) => setEdit((e) => ({ ...e, state, playing: null })),
    [],
  );
  const play = useCallback(
    (view: StyleView, ms: number) => {
      window.clearTimeout(timer.current);
      window.cancelAnimationFrame(frame.current);
      // Only for the layer it was asked for, and from a painted frame
      // without it, so playing again starts it over.
      const on = (playing: StyleView | null) => () =>
        setEdit((e) => (e.id === selected ? { ...e, playing } : e));
      on(null)();
      frame.current = window.requestAnimationFrame(() => {
        frame.current = window.requestAnimationFrame(on(view));
      });
      timer.current = window.setTimeout(on(null), ms);
    },
    [selected],
  );
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.cancelAnimationFrame(frame.current);
    },
    [],
  );
  const [preview] = useState(createStylePreview);
  const { state, playing } = edit;
  const view = playing ?? (state === "default" ? null : state);
  useLayoutEffect(() => {
    preview.set(selected && view ? { id: selected, view } : null);
  }, [preview, selected, view]);
  const value = useMemo(
    () => ({ state, setState, play }),
    [state, setState, play],
  );
  return (
    <StyleStateContext.Provider value={value}>
      <StylePreviewContext.Provider value={preview}>
        {children}
      </StylePreviewContext.Provider>
    </StyleStateContext.Provider>
  );
}
