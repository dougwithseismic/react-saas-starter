/*
 * Which state the Style panel edits (Default, Hover or Pressed, PRD 79) and
 * what the canvas previews: the selected layer drawn in that state, its
 * transition replayed, or its scroll effect played once. Nothing here is
 * saved; it lives beside the canvas and the panel in both editors.
 *
 * On a component's canvas whose states play as a whole (PRD 78, part B),
 * the state is the component's: it stays as layers are selected, the
 * canvas draws every layer in it, and going back to Default plays the
 * transition back.
 */
import { type Nodes, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  primitiveNames,
  type StyleState,
  type StyleView,
} from "@repo/contracts";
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
  everyLayer,
  StylePreviewContext,
} from "../site/primitives/style";

export type EditState = "default" | StyleState;

type StyleStateValue = {
  state: EditState;
  setState: (state: EditState) => void;
  /** Shows `view` on the selected layer for `ms`, then what the tab shows. */
  play: (view: StyleView, ms: number) => void;
  /** The state is the component's, shown on every layer (see above). */
  whole: boolean;
};

const StyleStateContext = createContext<StyleStateValue>({
  state: "default",
  setState: () => {},
  play: () => {},
  whole: false,
});

// How long going back to Default from a whole state plays the transition.
const backMs = 1500;

export const useStyleState = () => useContext(StyleStateContext);

/** The layer being edited, its tab, and what its preview is playing. */
type Edit = {
  id: string | null;
  whole: boolean;
  state: EditState;
  playing: StyleView | null;
};

/**
 * Whether a component's main, on its canvas, has styles to play as one
 * (a site block's main doesn't), and whether it does (`componentStates`).
 */
export function wholeStates(nodes: Nodes) {
  const root = nodes[ROOT_NODE];
  const main = root?.data.nodes[0];
  const can =
    !!main &&
    (primitiveNames as readonly string[]).includes(
      nodes[main]?.data.name ?? "",
    );
  return { can, whole: can && root?.data.custom?.states === "whole" };
}

export function StyleStateProvider({
  children,
  component = false,
}: {
  children: ReactNode;
  /** A component's canvas: its ROOT says whether its states are whole. */
  component?: boolean;
}) {
  const { selected, whole } = useEditor((editor) => {
    const [id] = editor.events.selected;
    return {
      selected: id && editor.nodes[id] ? id : null,
      whole: component && wholeStates(editor.nodes).whole,
    };
  });
  const [edit, setEdit] = useState<Edit>({
    id: selected,
    whole,
    state: "default",
    playing: null,
  });
  // A new selection starts on Default with nothing playing, unless the
  // state is the whole component's. Resetting while rendering means the
  // new layer is never drawn in the old one's state.
  if (edit.whole !== whole || (edit.id !== selected && !whole))
    setEdit({ id: selected, whole, state: "default", playing: null });
  else if (edit.id !== selected) setEdit({ ...edit, id: selected });
  const timer = useRef(0);
  const frame = useRef(0);
  const setState = useCallback(
    (state: EditState) => {
      window.clearTimeout(timer.current);
      window.cancelAnimationFrame(frame.current);
      setEdit((e) => ({
        ...e,
        state,
        // Back from a whole state, its transition plays to rest.
        playing:
          e.whole && state === "default" && e.state !== state ? "rest" : null,
      }));
      if (whole && state === "default")
        timer.current = window.setTimeout(
          () =>
            setEdit((e) =>
              e.playing === "rest" ? { ...e, playing: null } : e,
            ),
          backMs,
        );
    },
    [whole],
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
    preview.set(
      !view
        ? null
        : whole
          ? { id: everyLayer, view }
          : selected
            ? { id: selected, view }
            : null,
    );
  }, [preview, selected, view, whole]);
  const value = useMemo(
    () => ({ state, setState, play, whole }),
    [state, setState, play, whole],
  );
  return (
    <StyleStateContext.Provider value={value}>
      <StylePreviewContext.Provider value={preview}>
        {children}
      </StylePreviewContext.Provider>
    </StyleStateContext.Provider>
  );
}
