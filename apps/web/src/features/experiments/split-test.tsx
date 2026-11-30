/*
 * A section under test. SplitTest holds one SplitArm canvas per variant of a
 * block experiment; the editor shows every arm as tabs, visitors see only the
 * arm the server assigned them (or the control when there is no assignment).
 */
import { Element, type UserComponent, useEditor, useNode } from "@craftjs/core";
import { controlKey } from "@repo/contracts";
import {
  Button,
  PanelSection,
  PropertyRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SeriesSwatch,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FlaskConical } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { markBlock, PreviewMarks } from "../site/kit/preview-marks";
import { experimentOptions, experimentsOptions } from "./queries";

/** experimentId → the variant key this visitor sees. */
export const ExperimentContext = createContext<Record<string, string>>({});

export type Arm = { key: string; name: string };
export type SplitTestProps = {
  experimentId?: string;
  arms?: Arm[];
};

const defaultArms: Arm[] = [
  { key: "a", name: "Control" },
  { key: "b", name: "Variant B" },
];

export const SplitArm: UserComponent<{ children?: ReactNode }> = ({
  children,
}) => {
  const {
    id,
    connectors: { connect },
    empty,
  } = useNode((node) => ({ empty: node.data.nodes.length === 0 }));
  const { enabled } = useEditor((state) => ({
    enabled: state.options.enabled,
  }));
  // A test preview on the live site marks the arm shown (PRD 84).
  const marks = useContext(PreviewMarks);
  return (
    <div
      ref={(element) => {
        if (!element) return;
        if (enabled) connect(element);
        else markBlock(element, id, marks);
      }}
      data-block="split-arm"
    >
      {children}
      {enabled && empty && (
        <div className="grid min-h-40 place-content-center px-6 pt-10 pb-6 text-center font-sans text-(--fr-text-muted) text-sm">
          Drag blocks here to build this arm, or select it and click a block in
          Insert.
        </div>
      )}
    </div>
  );
};
SplitArm.craft = {
  displayName: "Arm",
  rules: { canDrag: () => false },
};

export const SplitTest: UserComponent<SplitTestProps> = ({
  experimentId = "",
  arms = defaultArms,
}) => {
  const {
    id,
    connectors: { connect, drag },
  } = useNode();
  // The arm holding the selection (picked in Layers or on the canvas), so its
  // tab shows instead of leaving the selection inside a hidden arm.
  const { enabled, actions, selectedArm, selectedId } = useEditor(
    (state, query) => {
      const selected = [...state.events.selected][0];
      const linked = state.nodes[id]?.data.linkedNodes ?? {};
      let arm: string | null = null;
      if (selected && state.nodes[selected]) {
        const chain = [selected, ...query.node(selected).ancestors(true)];
        const entry = Object.entries(linked).find(([, node]) =>
          chain.includes(node),
        );
        arm = entry ? entry[0].replace(/^arm-/, "") : null;
      }
      return {
        enabled: state.options.enabled,
        selectedArm: arm,
        selectedId: arm ? selected : null,
      };
    },
  );
  const assigned = useContext(ExperimentContext)[experimentId];
  const [shown, setShown] = useState(arms[0]?.key ?? controlKey);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new selection in the same arm shows it again
  useEffect(() => {
    if (selectedArm) setShown(selectedArm);
  }, [selectedArm, selectedId]);
  // In the editor the arms follow the experiment's variants, so a variant
  // added or renamed later gets its arm. Not an undo step.
  const detail = useQuery({
    ...experimentOptions(experimentId),
    enabled: enabled && Boolean(experimentId),
  });
  const variants = detail.data?.variants;
  useEffect(() => {
    if (!variants) return;
    const next = variants.map(({ key, name }) => ({ key, name }));
    if (JSON.stringify(next) === JSON.stringify(arms)) return;
    actions.history.ignore().setProp(id, (props: SplitTestProps) => {
      props.arms = next;
    });
  }, [variants, arms, actions, id]);
  if (!enabled) {
    const key = arms.some((arm) => arm.key === assigned)
      ? assigned
      : controlKey;
    return <Element id={`arm-${key}`} is={SplitArm} canvas />;
  }
  return (
    <div
      ref={(element) => {
        if (element) connect(drag(element));
      }}
      data-block="split-test"
      className="relative outline-1 outline-(--fr-component)/40 outline-dashed"
    >
      <div
        role="tablist"
        aria-label="Variants"
        className="absolute top-2 left-2 z-10 flex items-center gap-0.5 rounded-md bg-(--fr-panel) p-0.5 font-sans text-[11px] text-foreground shadow-(--fr-card-shadow)"
      >
        <FlaskConical className="mx-1 size-3 text-(--fr-component)" />
        {arms.map((arm, index) => (
          <button
            key={arm.key}
            type="button"
            role="tab"
            aria-selected={arm.key === shown}
            onClick={() => setShown(arm.key)}
            className="flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-muted-foreground hover:text-foreground aria-selected:bg-(--fr-segment-selected) aria-selected:text-foreground"
          >
            <SeriesSwatch index={index} />
            {arm.name}
          </button>
        ))}
      </div>
      {arms.map((arm) => (
        // Every arm stays mounted so each keeps its own tree.
        <div key={arm.key} hidden={arm.key !== shown}>
          <Element id={`arm-${arm.key}`} is={SplitArm} canvas />
        </div>
      ))}
    </div>
  );
};

function SplitTestSettings() {
  const { experimentId, actions } = useNode((node) => ({
    experimentId: (node.data.props as SplitTestProps).experimentId ?? "",
  }));
  const list = useQuery(experimentsOptions);
  const blocks =
    list.data?.experiments.filter((item) => item.kind === "block") ?? [];
  const current = blocks.find((item) => item.id === experimentId);
  return (
    <PanelSection title="Experiment">
      <PropertyRow label="Test">
        <Select
          value={experimentId || undefined}
          // The block fills in one arm per variant once the test loads.
          onValueChange={(next) =>
            actions.setProp((props: SplitTestProps) => {
              props.experimentId = next;
            })
          }
        >
          <SelectTrigger aria-label="Experiment">
            <SelectValue placeholder="Choose a test" />
          </SelectTrigger>
          <SelectContent>
            {blocks.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PropertyRow>
      <p className="px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
        {blocks.length === 0
          ? "Create a one-section experiment in Admin → Experiments first."
          : current
            ? current.status === "draft"
              ? "Build each arm, publish the page, then start the test."
              : "The test has started; visitors see one arm each."
            : "Each variant of the test becomes an arm you build here."}
      </p>
      {current?.status === "draft" && (
        <div className="px-2.5 pt-2">
          <Button asChild variant="secondary" className="w-full">
            <Link
              to="/admin/experiments/$experimentId"
              params={{ experimentId: current.id }}
            >
              <FlaskConical />
              Review and start
            </Link>
          </Button>
        </div>
      )}
    </PanelSection>
  );
}

SplitTest.craft = {
  displayName: "Split test",
  props: { experimentId: "", arms: defaultArms },
  related: { settings: SplitTestSettings },
};
