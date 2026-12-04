/*
 * Page-editor blocks registered in code (PRD 105, part C2), drawn. A page
 * keeps one as an AppBlock layer: `block` names the buyer's block
 * (packages/contracts/src/app/blocks.ts) and `props` holds its props. It
 * draws the buyer's view of that name (apps/web/src/app/blocks.tsx) inside
 * a section, with the props as the block's schema reads them (defaults
 * filled in), on the server and in the browser like the built-in blocks.
 * A block no longer in code, props its schema refuses or a view that
 * throws draw as a note in the editors and as nothing for visitors.
 */
import type { UserComponent } from "@craftjs/core";
import {
  type AppBlockKey,
  type AppBlockPropsOf,
  appBlockOf,
  checkAppBlockProps,
} from "@repo/contracts";
import { TriangleAlert } from "lucide-react";
import { Component, type ReactNode, Suspense } from "react";
import { appBlockViews } from "../../app/blocks";
import { useEditing } from "../site/kit/motion";
import { Block } from "../site/kit/ui";

/** A view for every block in code, by its name. */
export type AppBlockViews = {
  [Key in AppBlockKey]: (props: AppBlockPropsOf<Key>) => ReactNode;
};

type AppBlockLayerProps = {
  block?: unknown;
  props?: Record<string, unknown>;
};

type View = (props: Record<string, unknown>) => ReactNode;

/** What the editors say about a layer whose block is no longer in code. */
export const missingAppBlock = (block: unknown) =>
  `${typeof block === "string" ? block : "This block"} isn't in your code any more`;

/** Why a layer draws as a note instead of its block, or its view and props. */
function appBlockProblem({ block, props }: AppBlockLayerProps) {
  const definition = appBlockOf(block);
  const view = definition
    ? (appBlockViews as unknown as Record<string, View | undefined>)[
        definition.name
      ]
    : undefined;
  if (!definition || !view)
    return {
      problem: `${missingAppBlock(block)}. Visitors see nothing here: put it back in code, or delete this layer.`,
    } as const;
  const checked = checkAppBlockProps(definition, props);
  if ("where" in checked)
    return {
      problem: `Its props don't fit ${definition.title}: ${checked.where}: ${checked.message}. Fix it in the Style panel; visitors see nothing here until then.`,
    } as const;
  return { view, props: checked.data } as const;
}

export function AppBlock(layer: AppBlockLayerProps) {
  const editing = useEditing();
  const drawn = appBlockProblem(layer);
  if ("problem" in drawn)
    return editing ? (
      <Block>
        <Note>{drawn.problem}</Note>
      </Block>
    ) : null;
  const View = drawn.view;
  // Error boundaries don't run on the server: there a view that throws
  // leaves the Suspense boundary empty instead of failing the page, and the
  // browser draws it again, into `Caught`.
  return (
    <Block>
      <Suspense fallback={null}>
        <Caught editing={editing}>
          <View {...drawn.props} />
        </Caught>
      </Suspense>
    </Block>
  );
}

AppBlock.craft = {
  displayName: "Block",
  // A leaf: its look is the buyer's view, its content the props.
  isCanvas: false,
  rules: { canMoveIn: () => false },
} satisfies UserComponent["craft"];

/** A view that throws draws a note in the editors, nothing for visitors. */
class Caught extends Component<
  { editing: boolean; children: ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  render() {
    if (this.state.error === null) return this.props.children;
    return this.props.editing ? (
      <Note>{`This block's view threw: ${this.state.error}`}</Note>
    ) : null;
  }
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p
      role="note"
      className="site-wrap t-sm flex items-start gap-2 rounded-[2px] px-3 py-2"
      style={{ background: "#fffaeb", color: "#93370d" }}
    >
      <TriangleAlert
        size={15}
        className="mt-0.5 flex-none"
        aria-hidden="true"
      />
      <span>{children}</span>
    </p>
  );
}
