/*
 * A site block's props in the workshop (PRD 108, part B): the very panel
 * the page editor shows for the block, generated from its schema, on an
 * editor of its own that holds the block alone and is never drawn. What's
 * changed goes to the view as a patch over the state's props, and from
 * there to the frames and the address. Nothing is saved: no page holds
 * this block.
 */
import { Editor, useEditor } from "@craftjs/core";
import type { PageComponentName, SiteStyles } from "@repo/contracts";
import { TooltipProvider } from "@repo/ui";
import {
  Component,
  createElement,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { resolver } from "../editor/panels";
import { StyleStateProvider } from "../editor/style-state";
import { EditorMedia } from "../media/editor-media";
import { SiteContext } from "../site/kit/editable";
import { upgradeContent } from "../site/primitives";
import { SiteStylesContext } from "../site-styles/sheet";
import { blockContent, blockFields, blockProps } from "./block-frame";
import { type Json, livePatch, propsPatch } from "./live-edits";

const site = { nav: "light" as const, part: true, preview: true };

/** The node a block's props are on: the Page root, or the block on it. */
export const blockNode = (name: string) => (name === "Page" ? "ROOT" : "block");

/** A block's props in a state, as its frame draws them. */
export function baseBlockProps(
  name: PageComponentName,
  state: string,
  background: string,
): Json {
  const content = upgradeContent(
    blockContent(name, blockProps(name, state), background),
  ) as Record<string, { props?: Json }>;
  return content[blockNode(name)]?.props ?? {};
}

class PanelBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  state = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  render() {
    return this.state.error !== null ? (
      <p role="alert" className="px-1.25 py-2 text-[11px] text-destructive">
        This block's fields couldn't be shown: {this.state.error}
      </p>
    ) : (
      this.props.children
    );
  }
}

/** Loads the block into the editor, then shows its panel. */
function Loaded({ data, node }: { data: string; node: string }) {
  const { actions, loaded, settings } = useEditor((state) => ({
    loaded: Boolean(state.nodes[node]),
    settings: state.nodes[node]?.related?.settings,
  }));
  // Once, after the panel listens to the editor, so it sees the block
  // arrive. (`actions` is new on every render.)
  const load = useRef(actions);
  load.current = actions;
  useEffect(() => {
    load.current.history.ignore().deserialize(data);
  }, [data]);
  if (!loaded) return null;
  if (!settings)
    return (
      <p className="px-1.25 py-2 text-[11px] text-(--fr-text-muted)">
        This block has no fields to change.
      </p>
    );
  return createElement(settings);
}

export default function BlockProps({
  name,
  state,
  background,
  patch,
  styles,
  onPatch,
}: {
  name: PageComponentName;
  state: string;
  background: string;
  /** What's changed so far, read once: the view mounts this again on Reset. */
  patch: Json;
  styles: SiteStyles | null;
  onPatch: (patch: Json) => void;
}) {
  const node = blockNode(name);
  const base = useMemo(
    () => baseBlockProps(name, state, background),
    [name, state, background],
  );
  // The block as the frame draws it, with what's been changed so far: its
  // own fields only, as the frame takes them.
  const start = useRef(patch);
  const data = useMemo(() => {
    const own = blockProps(name, state);
    const content = upgradeContent(
      blockContent(name, own, background),
    ) as Record<string, { props?: Json }>;
    const target = content[node];
    if (target)
      target.props = {
        ...target.props,
        ...livePatch(start.current, { data: blockFields(name, own) }),
      };
    return JSON.stringify(content);
  }, [name, state, background, node]);
  const report = useRef(onPatch);
  report.current = onPatch;

  return (
    <TooltipProvider delayDuration={400}>
      <SiteContext.Provider value={site}>
        <EditorMedia>
          <SiteStylesContext.Provider value={styles}>
            <Editor
              resolver={resolver}
              onNodesChange={(query) => {
                const props = query.getState().nodes[node]?.data.props as
                  | Json
                  | undefined;
                if (props) report.current(propsPatch(base, props));
              }}
            >
              <StyleStateProvider>
                <PanelBoundary>
                  <Loaded data={data} node={node} />
                </PanelBoundary>
              </StyleStateProvider>
            </Editor>
          </SiteStylesContext.Provider>
        </EditorMedia>
      </SiteContext.Provider>
    </TooltipProvider>
  );
}
