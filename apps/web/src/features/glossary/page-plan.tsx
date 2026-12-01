/*
 * A site page's term links (PRD 96), decided once for the whole page from
 * its layers in reading order (pageTermPlan): the first mention of each
 * term links, at most ten a page, in body text only. The page's root holds
 * the plan, and each Text and Article block reads its part. The same plan
 * is made on the server and in the browser from the same terms (those the
 * page came with), so the HTML and hydration match; on the canvas it
 * follows the edits, a moment after typing stops.
 */
import { useEditor } from "@craftjs/core";
import { pageTermPlan, type TermPlanNode } from "@repo/contracts";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { TermPlanContext, type TermPlanValue, useTermMatcher } from "./links";

type CraftNodeData = {
  name: string;
  props: Record<string, unknown>;
  nodes: string[];
  linkedNodes: Record<string, string>;
  hidden: boolean;
};
type CraftNodes = Record<string, { data: CraftNodeData }>;
type PlanNodes = Record<string, TermPlanNode>;

// What the plan reads of a layer, kept per layer: Craft gives a layer new
// data when it changes, and keeps the same data through hovers and clicks.
const planNodes = new WeakMap<CraftNodeData, TermPlanNode>();
function planNode(id: string, data: CraftNodeData): TermPlanNode {
  let node = planNodes.get(data);
  if (node) return node;
  const { name, props, nodes, linkedNodes, hidden } = data;
  const kept: Record<string, unknown> = {};
  if (typeof props.href === "string") kept.href = props.href;
  if (id === "ROOT") {
    kept.termLinks = props.termLinks;
    kept.termLinkSkips = props.termLinkSkips;
  } else if (name === "Text") {
    kept.tag = props.tag;
    kept.text = props.text;
    kept.effect = props.effect;
  } else if (name === "Article") kept.markdown = props.markdown;
  node = {
    type: { resolvedName: name },
    props: kept,
    nodes: nodes ?? [],
    linkedNodes,
    hidden,
  };
  planNodes.set(data, node);
  return node;
}

/**
 * The page's layers as the plan reads them. The editor asks on every
 * change, hovers and selection included; until a layer's data changes,
 * this is the same object as last time, so nothing is planned again.
 */
function usePlanNodes() {
  const last = useRef<{ data: CraftNodeData[]; nodes: PlanNodes } | null>(null);
  return useEditor((state) => {
    const entries = Object.entries(state.nodes as unknown as CraftNodes);
    const previous = last.current;
    if (
      !previous ||
      previous.data.length !== entries.length ||
      entries.some(([, node], index) => node.data !== previous.data[index])
    ) {
      const nodes: PlanNodes = {};
      for (const [id, node] of entries) nodes[id] = planNode(id, node.data);
      last.current = { data: entries.map(([, node]) => node.data), nodes };
    }
    return {
      editor: state.options.enabled,
      nodes: (last.current as { nodes: PlanNodes }).nodes,
    };
  });
}

/** The value, once it has held still for `delay` ms; at once with none. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return delay ? settled : value;
}

// While writing on the canvas, links follow once typing pauses.
const EDIT_DELAY = 300;

/**
 * The plan for the page this root draws, for its blocks. Off for a site
 * part (header, footer), a form's screen or an overlay: links belong to
 * the page's own text.
 */
export function TermPlanProvider({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  // A part, screen or overlay reads no terms, and hides an outer page's plan.
  if (!active)
    return (
      <TermPlanContext.Provider value={null}>
        {children}
      </TermPlanContext.Provider>
    );
  return <PagePlan>{children}</PagePlan>;
}

function PagePlan({ children }: { children: ReactNode }) {
  const matcher = useTermMatcher();
  const { nodes, editor, actions } = usePlanNodes();
  // Published pages plan at once, for the server's HTML; the canvas waits
  // for a pause, and until then a changed text shows without its links.
  const settled = useSettled(nodes, editor ? EDIT_DELAY : 0);
  const onSkip = useCallback(
    (termId: string) =>
      actions.setProp("ROOT", (props: Record<string, unknown>) => {
        const skips = Array.isArray(props.termLinkSkips)
          ? (props.termLinkSkips as string[])
          : [];
        if (!skips.includes(termId)) props.termLinkSkips = [...skips, termId];
      }),
    [actions],
  );
  const value = useMemo<TermPlanValue | null>(() => {
    if (!matcher) return null;
    return {
      plan: pageTermPlan(settled, matcher),
      matcher,
      editor,
      onSkip: editor ? onSkip : undefined,
    };
  }, [settled, matcher, editor, onSkip]);
  return (
    <TermPlanContext.Provider value={value}>
      {children}
    </TermPlanContext.Provider>
  );
}
