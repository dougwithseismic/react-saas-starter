/*
 * An instance of a reusable component (PRD 78) on the editor's canvas. A
 * page keeps only a reference ({ component, variant, values, overrides });
 * the server expands it into plain layers for visitors, so this block draws
 * only in the editors: the main with its variant, values and overrides
 * applied, read-only, as one layer. It holds no layers of its own. The main
 * may hold instances of other components (part B2), drawn the same way: one
 * inside itself, or deeper than `componentLimits.depth`, draws as a note.
 */
import {
  Editor,
  Frame,
  type Resolver,
  type UserComponent,
  useEditor,
  useNode,
} from "@craftjs/core";
import {
  type ComponentData,
  componentLimits,
  type ComponentInstance as InstanceProps,
  instanceLayers,
  type PageContent,
} from "@repo/contracts";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { StillMotion, useEditing } from "./kit/motion";
import { upgradeContent } from "./primitives";

export type EditorComponentsValue = {
  /**
   * A component by id. It reads what the editor knows now, so an instance
   * made a moment ago draws at once; `version` changes as the list does,
   * so the instances draw again.
   */
  get: (componentId: string) => ComponentData | undefined;
  version: unknown;
  /** Opens the component's main (a double-click on an instance). */
  edit?: (componentId: string, variant: string | null) => void;
  /** The component whose main the canvas is (its own editor), if any. */
  within?: string;
};

/** The components an editor draws its instances from; none on the live site. */
export const EditorComponents = createContext<EditorComponentsValue | null>(
  null,
);

/** The components an instance draws inside, outermost first (part B2). */
const DrawnInside = createContext<readonly string[]>([]);

/**
 * The tree an instance draws: its layers rooted at the main, with the
 * main's own ids, so a Frame draws the main and nothing around it.
 */
export function instanceTree(
  data: ComponentData,
  props: Pick<InstanceProps, "variant" | "values" | "overrides">,
): PageContent | null {
  const layers = instanceLayers(
    data,
    "ROOT",
    {
      parent: null,
      hidden: false,
      props: { component: "drawn", ...props },
    },
    { drafts: true, idFor: (id) => id },
  );
  return layers ? (layers.nodes as PageContent) : null;
}

/** A read-only tree on its own, drawn by the outer editor's blocks. */
export function DrawnTree({
  tree,
  resolver,
}: {
  tree: PageContent;
  resolver: Resolver;
}) {
  const data = useMemo(() => JSON.stringify(upgradeContent(tree)), [tree]);
  return (
    <Editor key={data} resolver={resolver} enabled={false}>
      <Frame data={data} />
    </Editor>
  );
}

/**
 * Hands the outer editor the main's element as the instance's own, so it
 * selects, hovers, drags and outlines like any layer, and lays out as the
 * main does (the wrapper draws no box of its own).
 */
function useConnectedMain(connect: (dom: HTMLElement) => unknown) {
  const wrapper = useRef<HTMLDivElement>(null);
  const latest = useRef(connect);
  latest.current = connect;
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    let current: Element | null = null;
    const attach = () => {
      const main = element.firstElementChild;
      if (main === current || !(main instanceof HTMLElement)) return;
      current = main;
      latest.current(main);
    };
    attach();
    const observer = new MutationObserver(attach);
    observer.observe(element, { childList: true });
    return () => observer.disconnect();
  }, []);
  return wrapper;
}

export const ComponentInstance: UserComponent<
  Partial<InstanceProps> & { children?: ReactNode }
> = ({ component = "", variant = null, values, overrides }) => {
  const {
    connectors: { connect, drag },
  } = useNode();
  const editing = useEditing();
  const { query } = useEditor();
  const context = useContext(EditorComponents);
  const outer = useContext(DrawnInside);
  // On a component's own canvas, its instances draw inside it.
  const within = context?.within;
  const inside = useMemo(
    () => (outer.length === 0 && within ? [within] : outer),
    [outer, within],
  );
  const looped =
    inside.includes(component) || inside.length >= componentLimits.depth;
  const chain = useMemo(() => [...inside, component], [inside, component]);
  const drawn = looped ? undefined : context?.get(component);
  const tree = useMemo(
    () =>
      drawn
        ? instanceTree(drawn, {
            variant,
            values: values ?? {},
            overrides: overrides ?? [],
          })
        : null,
    [drawn, variant, values, overrides],
  );
  const wrapper = useConnectedMain((dom) => connect(drag(dom)));
  // The live site never gets an instance: the server expands it.
  if (!context) return null;
  if (!tree)
    return (
      <div
        ref={(dom) => {
          if (dom) connect(drag(dom));
        }}
        className="grid min-h-16 place-content-center rounded-md border border-dashed border-current/30 p-4 text-center text-sm opacity-70"
      >
        {!looped
          ? "This component isn't on this site. Detach it or delete it."
          : inside.includes(component)
            ? "This component would draw inside itself, so it isn't shown. Delete this instance."
            : `Components go ${componentLimits.depth} deep at most, so this one isn't shown. Detach it or delete it.`}
      </div>
    );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a double-click opens the main; the layer menu and Edit component do it from the keyboard
    <div
      ref={wrapper}
      className="contents"
      data-instance={component}
      onDoubleClick={(event) => {
        if (!editing || !context.edit) return;
        event.stopPropagation();
        context.edit(component, variant);
      }}
    >
      {/* Its main draws read-only, so its motion would play: held while editing. */}
      <StillMotion still={editing}>
        <DrawnInside.Provider value={chain}>
          <DrawnTree tree={tree} resolver={query.getOptions().resolver} />
        </DrawnInside.Provider>
      </StillMotion>
    </div>
  );
};

ComponentInstance.craft = {
  displayName: "Component",
  // A leaf: what it shows is the main's, edited on the main's canvas.
  isCanvas: false,
  rules: { canMoveIn: () => false },
};
