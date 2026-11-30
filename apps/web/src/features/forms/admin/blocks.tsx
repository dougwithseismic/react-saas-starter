/*
 * The Form screen's own blocks in the builder's canvas (PRD 87, part B):
 * the form's root, a Step per step and a Field per field, each carrying its
 * step or field so an edit, a move or an undo is one change to one tree.
 * A field draws as visitors see it, inert, and keeps its "Edit" button for
 * the keyboard; a step of several shows its progress, intro and buttons as
 * that step does on the site. The live form draws the same tree with the
 * read-only versions in ../layout.tsx.
 */
import {
  type Node,
  ROOT_NODE,
  type UserComponent,
  useEditor,
  useNode,
} from "@craftjs/core";
import {
  defaultFormSettings,
  type FormFieldProps,
  type FormSettings,
  type FormStepProps,
  formFieldTypeInfo,
} from "@repo/contracts";
import { Asterisk, GitBranch, TriangleAlert } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import type { LayerBadge, LayerNamer } from "../../editor/icons";
import { resolver } from "../../editor/panels";
import { ButtonArrow } from "../../site/kit/glyph";
import {
  FieldPreview,
  FieldTag,
  fieldWidth,
  Progress,
  StepIntro,
} from "../renderer";
import { fieldIcons } from "./icons";

/** What the canvas's steps and fields read from the form around them. */
export type CanvasForm = {
  settings: FormSettings;
  tone: "light" | "dark";
  /** Fields with a problem to fix before the draft saves. */
  flagged: ReadonlySet<string>;
};

export const CanvasFormContext = createContext<CanvasForm>({
  settings: defaultFormSettings,
  tone: "light",
  flagged: new Set(),
});

/** The steps and fields with a problem, which Layers marks (its context). */
export type FormLayerFlags = {
  fields: ReadonlySet<string>;
  steps: ReadonlySet<string>;
};
const flagsIn = (context: unknown) => context as FormLayerFlags | undefined;
const ruled: LayerBadge = {
  icon: GitBranch,
  label: "Shown by a rule",
  tone: "accent",
};
const attention: LayerBadge = {
  icon: TriangleAlert,
  label: "Needs attention",
  tone: "warning",
};

/** Puts the cursor in the selected field's or step's first setting. */
export function focusInspector() {
  requestAnimationFrame(() => {
    const input = document.querySelector<
      HTMLInputElement | HTMLTextAreaElement
    >("[data-inspector] [data-autofocus]");
    input?.focus();
    input?.select();
  });
}

const short = (text: string) =>
  text.length > 32 ? `${text.slice(0, 31).trimEnd()}…` : text;

/** The form: its steps, one under the other. */
const FormRootBlock: UserComponent<{ children?: ReactNode }> = ({
  children,
}) => {
  const {
    connectors: { connect },
  } = useNode();
  const { many } = useEditor((state) => ({
    many: (state.nodes[ROOT_NODE]?.data.nodes.length ?? 0) > 1,
  }));
  return (
    <div
      ref={(element) => {
        if (element) connect(element);
      }}
      className="fm-canvas-root"
      data-many={many || undefined}
    >
      {children}
    </div>
  );
};
FormRootBlock.craft = {
  displayName: "Page",
  rules: {
    canDrag: () => false,
    // Only steps sit at the top; every other block goes in one.
    canMoveIn: (incoming: Node[]) =>
      incoming.every((node) => node.data.name === "FormStep"),
  },
};

/** A step: its fields and the blocks between them, then its buttons. */
const FormStepBlock: UserComponent<
  FormStepProps & { children?: ReactNode }
> = ({ step, children }) => {
  const {
    id,
    empty,
    selected,
    connectors: { connect, drag },
  } = useNode((node) => ({
    empty: node.data.nodes.length === 0,
    selected: node.events.selected,
  }));
  const { actions, titles, index } = useEditor((state) => {
    const order = state.nodes[ROOT_NODE]?.data.nodes ?? [];
    return {
      index: order.indexOf(id),
      titles: order.map((each, at) => {
        const props = state.nodes[each]?.data.props as
          | FormStepProps
          | undefined;
        return props?.step?.title || `Step ${at + 1}`;
      }),
    };
  });
  const { settings, tone } = useContext(CanvasFormContext);
  const many = titles.length > 1;
  const last = index === titles.length - 1;
  return (
    <section
      ref={(element) => {
        if (element) connect(drag(element));
      }}
      className="fm-canvas-step"
      data-many={many || undefined}
      data-selected={selected || undefined}
      aria-label={many ? `Step ${index + 1}` : "The form's questions"}
    >
      {(many || selected) && (
        <button
          type="button"
          className="fm-canvas-label"
          onClick={(event) => {
            actions.selectNode(id);
            if (event.detail === 0) focusInspector();
          }}
        >
          Step {index + 1}
          {step?.title ? ` · ${step.title}` : ""}
          {step?.showIf ? " · shown by a rule" : ""}
        </button>
      )}
      {many && settings.progress !== "none" && (
        <Progress kind={settings.progress} titles={titles} index={index} />
      )}
      {many && step && <StepIntro step={step} progress={settings.progress} />}
      <div className="fm-grid">{children}</div>
      {empty && (
        <p className="fm-empty t-sm" contentEditable={false}>
          This step is empty. Add a field from Insert, or drag one here.
        </p>
      )}
      {/* The step's buttons as visitors see them; they do nothing here. */}
      <div className="fm-actions" aria-hidden="true">
        <span
          className="site-btn t-btn justify-center rounded-[32px]"
          data-variant={tone === "dark" ? "light" : "dark"}
        >
          <span>{last ? settings.submitLabel : settings.nextLabel}</span>
          <ButtonArrow />
        </span>
        {index > 0 && (
          <span className="fm-back t-sm">{settings.backLabel}</span>
        )}
      </div>
    </section>
  );
};
FormStepBlock.craft = {
  displayName: "FormStep",
  rules: {
    canDrop: (target: Node) => target.id === ROOT_NODE,
    canMoveIn: (incoming: Node[]) =>
      incoming.every((node) => node.data.name !== "FormStep"),
  },
};

/** A field: the question as visitors see it, inert. */
const FormFieldBlock: UserComponent<FormFieldProps> = ({ field }) => {
  const {
    id,
    selected,
    connectors: { connect, drag },
  } = useNode((node) => ({ selected: node.events.selected }));
  const { actions } = useEditor();
  const { flagged } = useContext(CanvasFormContext);
  const ref = (element: HTMLDivElement | null) => {
    if (element) connect(drag(element));
  };
  if (!field) return <div ref={ref} className="fm-cell" />;
  return (
    <div
      ref={ref}
      className="fm-cell"
      data-width={fieldWidth(field)}
      data-key={field.key}
      data-selected={selected}
    >
      <button
        type="button"
        className="fm-pick"
        aria-label={`Edit ${field.label || field.key}`}
        aria-pressed={selected}
        onClick={(event) => {
          actions.selectNode(id);
          // From the keyboard, straight on to its settings.
          if (event.detail === 0) focusInspector();
        }}
      />
      <FieldTag field={field} />
      {flagged.has(field.id) && (
        <span className="fm-tag" data-warn="true">
          Needs attention
        </span>
      )}
      <FieldPreview field={field} />
    </div>
  );
};
FormFieldBlock.craft = {
  displayName: "FormField",
  rules: {
    // A field sits directly in a step, never in a block inside one.
    canDrop: (target: Node) => target.data.name === "FormStep",
    canMoveIn: () => false,
  },
};

// Layers, the breadcrumb and the selection's label name steps by their
// place and fields by their label, and Layers marks what's required, shown
// by a rule or needs attention. A step of several shows its own name above
// it, which its selection marks instead of adding a label.
Object.assign(FormStepBlock, {
  labelled: true,
  layer: (data, nodes) => {
    const props = data.props as FormStepProps;
    const order = nodes?.[ROOT_NODE]?.data.nodes ?? [];
    const at = order.findIndex((each) => nodes?.[each]?.data === data);
    return {
      name: at >= 0 ? `Step ${at + 1}` : "Step",
      hint: props.step?.title ? short(props.step.title) : undefined,
    };
  },
  badges: (props, context) => {
    const { stepId, step } = props as FormStepProps;
    return [
      ...(step?.showIf ? [ruled] : []),
      ...(flagsIn(context)?.steps.has(stepId) ? [attention] : []),
    ];
  },
} satisfies LayerNamer);
Object.assign(FormFieldBlock, {
  layer: (data) => {
    const field = (data.props as FormFieldProps).field;
    if (!field) return { name: "Field" };
    const type = formFieldTypeInfo[field.type].label;
    return {
      name: field.label ? short(field.label) : type,
      hint: field.label ? type : undefined,
      icon: fieldIcons[field.type],
    };
  },
  badges: (props, context) => {
    const { field } = props as FormFieldProps;
    if (!field) return [];
    return [
      ...(field.required ? [{ icon: Asterisk, label: "Required" }] : []),
      ...(field.showIf ? [ruled] : []),
      ...(flagsIn(context)?.fields.has(field.id) ? [attention] : []),
    ];
  },
} satisfies LayerNamer);

export { FormFieldBlock, FormStepBlock };

/** The page editor's blocks, with the form's root, steps and fields. */
export const canvasResolver = {
  ...resolver,
  Page: FormRootBlock,
  FormStep: FormStepBlock,
  FormField: FormFieldBlock,
};
