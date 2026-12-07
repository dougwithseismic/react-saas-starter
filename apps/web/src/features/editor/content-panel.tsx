/*
 * The page editor's right-hand panel for a content editor (PRD 83, part B):
 * the selected layer's words and pictures, from the same content paths the
 * server holds a save to, in the fields Style shows an admin. Nothing about
 * its layout, styles, links or settings.
 */
import { NodeProvider, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  appBlockName,
  appBlockOf,
  componentInstanceBlock,
  contentPaths,
} from "@repo/contracts";
import { SidePanel } from "@repo/ui";
import { blockPanelFields } from "../app-blocks/fields";
import {
  ContentPathsContext,
  NoContentNote,
  SchemaSettings,
} from "../site/kit/fields";
import type { BlockSchema } from "../site/kit/ui";
import { primitives } from "../site/primitives";
import { resolver } from "../site/resolver";
import { givenName } from "./icons";
import { Breadcrumb } from "./layers";
import { PrimitiveContent } from "./layout-panel";

/** The fields for one layer's content, inside its node. */
function LayerContent({ type, block }: { type: string; block: unknown }) {
  if (type in primitives) return <PrimitiveContent name={type} />;
  if (type === appBlockName) {
    const definition = appBlockOf(block);
    return definition ? (
      <SchemaSettings
        title={definition.title}
        fields={blockPanelFields(definition)}
      />
    ) : null;
  }
  const schema = (resolver[type] as { schema?: BlockSchema } | undefined)
    ?.schema;
  return schema ? (
    <SchemaSettings
      title={schema.label}
      fields={schema.fields}
      bound={schema.bound}
    />
  ) : null;
}

const note = "px-2.5 pt-2.5 text-(--fr-text-muted) leading-[1.6]";

export function ContentPanel({ rootLabel }: { rootLabel?: string }) {
  const { selected } = useEditor((state) => {
    const [id] = state.events.selected;
    const node = id ? state.nodes[id] : undefined;
    if (!id || !node || id === ROOT_NODE) return { selected: null };
    return {
      selected: {
        id,
        name: givenName(node.data),
        type: node.data.name,
        // Which block from code it is: its content paths depend on it.
        block: node.data.props.block as unknown,
      },
    };
  });
  const paths = selected
    ? contentPaths({
        type: { resolvedName: selected.type },
        props: { block: selected.block },
      })
    : [];
  return (
    <SidePanel
      side="right"
      aria-label="Content"
      className="max-[1023px]:hidden"
    >
      <div className="flex h-12.75 shrink-0 items-center pl-1.25">
        <span className="truncate font-[550] text-foreground">
          {selected ? selected.name : "Content"}
        </span>
      </div>
      {selected && <Breadcrumb id={selected.id} rootLabel={rootLabel} />}
      {!selected ? (
        <p className={note}>
          Select some text or a picture on the canvas, or in Layers, to change
          it here. You can also type straight into text on the canvas.
        </p>
      ) : selected.type === componentInstanceBlock ? (
        <p className={note}>
          This is a component, the same wherever it's used: an admin changes its
          words and pictures in the component itself.
        </p>
      ) : selected.type === "SplitTest" ? (
        <p className={note}>
          This is a split test: an admin changes its versions.
        </p>
      ) : paths.length === 0 ? (
        <NoContentNote />
      ) : (
        <ContentPathsContext.Provider value={paths}>
          <NodeProvider id={selected.id}>
            <LayerContent type={selected.type} block={selected.block} />
          </NodeProvider>
        </ContentPathsContext.Provider>
      )}
    </SidePanel>
  );
}
