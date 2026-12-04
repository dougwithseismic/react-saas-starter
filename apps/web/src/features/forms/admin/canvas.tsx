/*
 * The Build tab's Form screen (PRD 87, part B): the form built like a page.
 * Its steps are Step containers on a page-editor canvas, one under the
 * other, and its fields are Field blocks in them, with any of the page's
 * blocks between (an image, columns, text, a video, a button). Layers,
 * Insert, the Style panel, breakpoints and undo are the page editor's own;
 * a selected field or step shows its settings on the right. Every edit
 * derives the definition from the tree (steps in order, fields in order)
 * and hands it up with the layout, to save with the draft.
 */
import {
  type Node as CraftNode,
  Editor,
  Element,
  Frame,
  ROOT_NODE,
  useEditor,
} from "@craftjs/core";
import {
  deriveForm,
  type FormDefinition,
  type FormField,
  type FormFieldProps,
  type FormFieldType,
  type FormLayout,
  type FormScreens,
  type FormStepProps,
  formFieldKey,
  formFields,
  formFieldTypeInfo,
  formFieldTypes,
  formLimits,
  inflateFormLayout,
  isContentField,
  lockBlockNames,
  newFormId,
  type PageContent,
  reconcileFormLayout,
} from "@repo/contracts";
import {
  Button,
  cn,
  PanelRow,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  SidePanel,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  toast,
} from "@repo/ui";
import {
  ListPlus,
  Moon,
  MousePointerClick,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  RotateCcw,
  Sun,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  createElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Changes, inOverlay, isTyping } from "../../editor/autosave";
import { sectionInsertables } from "../../editor/blocks";
import { Canvas, InsertTab } from "../../editor/editor";
import { LayerContext, layerLabel } from "../../editor/icons";
import { Breadcrumb, LayersTab } from "../../editor/layers";
import { BreakpointContext, PaletteContext } from "../../editor/layout-panel";
import { RenderNode } from "../../editor/overlay";
import { StyleStateProvider } from "../../editor/style-state";
import { type ViewportId, viewports } from "../../editor/viewports";
import { EditorMedia } from "../../media/editor-media";
import { CanvasEditorsProvider } from "../../site/kit/canvas-text";
import { SiteContext } from "../../site/kit/editable";
import { primitives, upgradeContent } from "../../site/primitives";
import { resolver as siteResolver } from "../../site/resolver";
import { FormRenderer } from "../renderer";
import "../../site/kit/site.css";
import "../forms.css";
import { formPalette } from "../tokens";
import {
  CanvasFormContext,
  canvasResolver,
  FormFieldBlock,
  type FormLayerFlags,
  FormStepBlock,
  focusInspector,
} from "./blocks";
import { newField, type Problem } from "./draft";
import { fieldIcons } from "./icons";
import { FieldInspector, StepInspector } from "./inspector";

// Between the fields go text, buttons, images, columns and embeds, not page
// sections (another form among them) or a split test.
const hidden: ReadonlySet<string> = new Set([
  "Section",
  ...sectionInsertables,
  "SplitTest",
  ...lockBlockNames,
]);
const fieldGroups = ["Text", "Choice", "Other", "Content"] as const;
// The canvas is a form's column on a page, as on the site.
const site = { nav: "light", part: false } as const;

/** A field or step to select from outside (the first problem, say). */
export type CanvasRequest = {
  kind: "field" | "step";
  id: string;
  /** When it was asked for: asking again selects it again. */
  at: number;
};

type Props = {
  /** On show; once opened it stays, hidden, keeping its undo. */
  active: boolean;
  /** The draft as it stands: settings, and the fields the panels edit. */
  definition: FormDefinition;
  /** The stored layout the canvas opens with; none draws the definition. */
  layout: FormLayout | null;
  /**
   * The stored layout couldn't be read, so the canvas opens plain and
   * locked: it's kept until someone chooses to start a new one.
   */
  unreadable: boolean;
  problems: Problem[];
  /** Why the latest layout can't be saved, if it can't. */
  problem: string | undefined;
  keyFollowsLabel: boolean;
  readOnly: boolean;
  /** The draft's designed screens, for Try it. */
  screens: FormScreens;
  /** The Screens switcher, at the start of the toolbar. */
  switcher: ReactNode;
  request: CanvasRequest | null;
  onChange: (definition: FormDefinition, layout: FormLayout) => void;
};

export default function FormCanvas(props: Props) {
  const changes = useRef<Changes | null>(null);
  // The tree the editor opens with; later edits don't reload it.
  const [content] = useState(() =>
    inflateFormLayout(
      reconcileFormLayout(props.layout, props.definition),
      props.definition,
    ),
  );
  // A layout that can't be read stays locked until someone starts anew.
  const [startedAnew, setStartedAnew] = useState(false);
  const locked = props.unreadable && !startedAnew;
  const readOnly = props.readOnly || locked;
  return (
    <SiteContext.Provider value={site}>
      <EditorMedia>
        <CanvasEditorsProvider>
          <Editor
            resolver={canvasResolver}
            enabled={!readOnly}
            onRender={RenderNode}
            indicator={{ success: "#0099ff", error: "#f24a58", thickness: 2 }}
            onNodesChange={(query) =>
              changes.current?.(() => query.serialize())
            }
          >
            <CanvasChrome
              {...props}
              readOnly={readOnly}
              viewer={props.readOnly}
              locked={locked}
              onStartAnew={() => setStartedAnew(true)}
              content={content}
              changes={changes}
            />
          </Editor>
        </CanvasEditorsProvider>
      </EditorMedia>
    </SiteContext.Provider>
  );
}

/**
 * Hands each edit up once the tree has loaded (Craft normalises it first).
 * Read-only, nothing is handed up: a change that slips through (a style
 * control, say) stays on this screen instead of failing to save.
 */
function useTreeChanges(
  content: PageContent,
  changes: RefObject<Changes | null>,
  readOnly: boolean,
  onChange: (content: PageContent) => void,
) {
  const { query } = useEditor();
  const baseline = useRef<string | null>(null);
  const ignore = useRef(readOnly);
  ignore.current = readOnly;
  useEffect(() => {
    const complete = (json: string) =>
      Object.keys(JSON.parse(json) as object).length >=
      Object.keys(content).length;
    if (baseline.current === null) {
      const loaded = query.serialize();
      if (complete(loaded)) baseline.current = loaded;
    }
    changes.current = (serialize) => {
      const json = serialize();
      if (baseline.current === null) {
        if (complete(json)) baseline.current = json;
        return;
      }
      if (json === baseline.current) return;
      baseline.current = json;
      if (ignore.current) return;
      onChange(JSON.parse(json) as PageContent);
    };
    return () => {
      changes.current = null;
    };
  }, [changes, content, onChange, query]);
}

const taken = (definition: FormDefinition) => ({
  ids: [
    ...definition.steps.map((step) => step.id),
    ...formFields(definition).map((field) => field.id),
  ],
  keys: formFields(definition).map((field) => field.key),
});

/** A node id no node has. */
function freshId(used: Record<string, unknown>) {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 12);
    if (id && !(id in used)) return id;
  }
}

/**
 * What the canvas does to the tree: add a field or step, duplicate, delete
 * and nudge. Each is one change, so ⌘Z takes it back.
 */
function useFormOps(definition: FormDefinition) {
  const { actions, query } = useEditor();
  const current = useRef(definition);
  current.current = definition;

  return useMemo(() => {
    const fieldCount = () => formFields(current.current).length;
    const stepIds = () => query.node(ROOT_NODE).get().data.nodes;
    /** The step a layer is in, and the layer in it that holds it. */
    const placeIn = (id: string) => {
      let child = id;
      for (;;) {
        const parent = query.node(child).get().data.parent;
        if (!parent) return null;
        if (parent === ROOT_NODE) return null;
        if (query.node(parent).get().data.name === "FormStep")
          return { step: parent, child };
        child = parent;
      }
    };
    /** Where a new field goes: after the selection, else the last step. */
    const placeForField = () => {
      const [selected] = query.getEvent("selected").all();
      if (selected && selected !== ROOT_NODE) {
        if (query.node(selected).get().data.name === "FormStep")
          return { parent: selected, index: undefined };
        const place = placeIn(selected);
        if (place)
          return {
            parent: place.step,
            index:
              query.node(place.step).get().data.nodes.indexOf(place.child) + 1,
          };
      }
      return { parent: stepIds().at(-1) ?? ROOT_NODE, index: undefined };
    };
    const fieldElement = (field: FormField) => (
      <FormFieldBlock fieldId={field.id} field={field} />
    );
    const fieldFull = () => {
      if (fieldCount() < formLimits.fields) return false;
      toast.error(`A form holds up to ${formLimits.fields} fields.`);
      return true;
    };

    /** A new field of a type, for a drag from Insert. */
    const makeField = (type: FormFieldType) =>
      fieldElement(newField(current.current, type));

    function addField(type: FormFieldType) {
      if (fieldFull()) return;
      const tree = query.parseReactElement(makeField(type)).toNodeTree();
      const place = placeForField();
      actions.addNodeTree(tree, place.parent, place.index);
      actions.selectNode(tree.rootNodeId);
      focusInspector();
    }

    function addStep() {
      const steps = stepIds();
      if (steps.length >= formLimits.steps) {
        toast.error(`A form holds up to ${formLimits.steps} steps.`);
        return;
      }
      const id = newFormId(taken(current.current).ids, "s");
      const tree = query
        .parseReactElement(
          <Element
            is={FormStepBlock}
            canvas
            stepId={id}
            step={{ id, title: `Step ${steps.length + 1}` }}
          />,
        )
        .toNodeTree();
      // After the step holding the selection, else at the end.
      const [selected] = query.getEvent("selected").all();
      const holder =
        selected && selected !== ROOT_NODE
          ? query.node(selected).get().data.name === "FormStep"
            ? selected
            : placeIn(selected)?.step
          : undefined;
      actions.addNodeTree(
        tree,
        ROOT_NODE,
        holder ? steps.indexOf(holder) + 1 : undefined,
      );
      actions.selectNode(tree.rootNodeId);
      focusInspector();
    }

    /** A copy after the original: a field gets its own id and key. */
    function duplicate(id: string) {
      if (id === ROOT_NODE) return;
      const node = query.node(id).get();
      const parent = node.data.parent;
      if (!parent) return;
      const index = query.node(parent).get().data.nodes.indexOf(id) + 1;
      const source = query.node(id).toNodeTree();
      const fields = (Object.values(source.nodes) as CraftNode[]).filter(
        (each) => each.data.name === "FormField",
      );
      if (fieldCount() + fields.length > formLimits.fields) {
        toast.error(`A form holds up to ${formLimits.fields} fields.`);
        return;
      }
      if (
        node.data.name === "FormStep" &&
        stepIds().length >= formLimits.steps
      ) {
        toast.error(`A form holds up to ${formLimits.steps} steps.`);
        return;
      }
      const used = taken(current.current);
      const all = query.getNodes();
      const ids = new Map<string, string>();
      const idFor = (old: string) => {
        let next = ids.get(old);
        if (!next) {
          next = freshId({ ...all, ...Object.fromEntries(ids) });
          ids.set(old, next);
        }
        return next;
      };
      const copies: Record<string, CraftNode> = {};
      for (const old of Object.keys(source.nodes)) {
        const serial = query.node(old).toSerializedNode();
        const name = query.node(old).get().data.name;
        let props = structuredClone(serial.props) as Record<string, unknown>;
        if (name === "FormField") {
          const field = (props as FormFieldProps).field;
          if (field) {
            const fieldId = newFormId(used.ids);
            used.ids.push(fieldId);
            const key = formFieldKey(field.key, used.keys);
            used.keys.push(key);
            props = { fieldId, field: { ...field, id: fieldId, key } };
          }
        } else if (name === "FormStep") {
          const step = (props as FormStepProps).step;
          const stepId = newFormId(used.ids, "s");
          used.ids.push(stepId);
          props = {
            stepId,
            step: {
              ...step,
              id: stepId,
              title: step?.title ? `${step.title} (copy)` : undefined,
            },
          };
        }
        const copy = query
          .parseSerializedNode({
            ...serial,
            props,
            nodes: serial.nodes.map(idFor),
            linkedNodes: Object.fromEntries(
              Object.entries(serial.linkedNodes ?? {}).map(([key, child]) => [
                key,
                idFor(child),
              ]),
            ),
            parent:
              old === source.rootNodeId || !serial.parent
                ? parent
                : idFor(serial.parent),
          })
          .toNode((made) => {
            made.id = idFor(old);
          });
        copies[copy.id] = copy;
      }
      const rootNodeId = idFor(source.rootNodeId);
      actions.addNodeTree({ rootNodeId, nodes: copies }, parent, index);
      actions.selectNode(rootNodeId);
    }

    function remove(id: string) {
      if (id === ROOT_NODE) return;
      const node = query.node(id).get();
      if (node.data.name === "FormStep" && stepIds().length <= 1) {
        toast.error("A form needs one step.");
        return;
      }
      if (!query.node(id).isDeletable()) return;
      actions.delete(id);
    }

    /**
     * One place up or down. A step moves among the steps; a layer at the
     * end of its step crosses into the next one.
     */
    function nudge(id: string, direction: -1 | 1) {
      if (id === ROOT_NODE) return;
      const node = query.node(id).get();
      const parent = node.data.parent;
      if (!parent) return;
      const siblings = query.node(parent).get().data.nodes;
      const at = siblings.indexOf(id);
      const target = at + direction;
      // Craft counts the index before taking the layer out.
      if (target >= 0 && target < siblings.length) {
        actions.move(id, parent, direction === 1 ? at + 2 : at - 1);
        return;
      }
      if (query.node(parent).get().data.name !== "FormStep") return;
      const steps = stepIds();
      const next = steps[steps.indexOf(parent) + direction];
      if (!next) return;
      actions.move(
        id,
        next,
        direction === 1 ? 0 : query.node(next).get().data.nodes.length,
      );
    }

    return { makeField, addField, addStep, duplicate, remove, nudge };
  }, [actions, query]);
}

type Ops = ReturnType<typeof useFormOps>;

function CanvasChrome({
  active,
  definition,
  problems,
  problem,
  keyFollowsLabel,
  readOnly,
  viewer,
  locked,
  onStartAnew,
  screens,
  switcher,
  request,
  onChange,
  content,
  changes,
}: Omit<Props, "unreadable"> & {
  /** The signed-in user can't edit (a viewer). */
  viewer: boolean;
  /** The stored layout can't be read, and no one has started anew yet. */
  locked: boolean;
  onStartAnew: () => void;
  content: PageContent;
  changes: RefObject<Changes | null>;
}) {
  const { actions, query, canUndo, canRedo, selectedId } = useEditor(
    (state, q) => ({
      canUndo: q.history.canUndo(),
      canRedo: q.history.canRedo(),
      selectedId: [...state.events.selected][0] ?? null,
    }),
  );
  const ops = useFormOps(definition);
  const [tab, setTab] = useState("layers");
  const [tone, setTone] = useState<"light" | "dark">("light");
  // A narrow window starts on the phone's width, which fits it.
  const [viewportId, setViewportId] = useState<ViewportId>(() =>
    typeof window !== "undefined" && window.innerWidth < 810
      ? "phone"
      : "desktop",
  );
  const [mode, setMode] = useState<"edit" | "try">("edit");
  // Try it as a visitor whose send works, fails (the Error screen) or who
  // finds the form closed.
  const [outcome, setOutcome] = useState<"sends" | "fails" | "closed">("sends");
  const [run, setRun] = useState(0);
  // On a narrow window the panels open over the canvas, one at a time.
  const [drawer, setDrawer] = useState<"left" | "right" | null>(null);
  // A field dragged from Insert, which Craft doesn't name while it's new.
  const fieldDrag = useRef(false);
  const viewport =
    viewports.find((item) => item.id === viewportId) ?? viewports[0];
  const data = useMemo(
    () => JSON.stringify(upgradeContent(content)),
    [content],
  );

  // Each edit: the definition from the tree, with the draft's settings.
  const settings = useRef(definition.settings);
  settings.current = definition.settings;
  const handOn = useRef(onChange);
  handOn.current = onChange;
  const derive = useCallback((nodes: PageContent) => {
    const derived = deriveForm(nodes, settings.current);
    handOn.current(derived.definition, derived.layout);
  }, []);
  useTreeChanges(content, changes, readOnly, derive);
  // Starting anew saves the form as it shows now, the fields as listed,
  // in place of the layout that couldn't be read.
  const startAnew = () => {
    onStartAnew();
    derive(JSON.parse(query.serialize()) as PageContent);
  };

  // The first problem's field or step, asked for from the header.
  // biome-ignore lint/correctness/useExhaustiveDependencies: per request
  useEffect(() => {
    if (!request) return;
    const found = Object.entries(query.getNodes()).find(([, node]) =>
      request.kind === "field"
        ? node.data.name === "FormField" &&
          node.data.props.fieldId === request.id
        : node.data.name === "FormStep" &&
          node.data.props.stepId === request.id,
    );
    if (!found) return;
    setMode("edit");
    actions.selectNode(found[0]);
    found[1].dom?.scrollIntoView({ block: "center" });
    focusInspector();
  }, [request]);

  // On a narrow window, picking a layer brings its settings over.
  useEffect(() => {
    if (
      selectedId &&
      selectedId !== ROOT_NODE &&
      window.matchMedia("(max-width: 1023px)").matches
    )
      setDrawer("right");
  }, [selectedId]);

  // The page editor's keys, and the field builder's: undo, redo, delete,
  // duplicate, nudge, and Esc to the parent.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!active || inOverlay(event.target) || isTyping(event.target)) return;
      if (event.key === "Escape" && drawer) {
        setDrawer(null);
        return;
      }
      if (readOnly || mode !== "edit") return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) actions.history.redo();
        else actions.history.undo();
        return;
      }
      const [selected] = query.getEvent("selected").all();
      if (!selected || selected === ROOT_NODE || !query.node(selected).get())
        return;
      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        ops.remove(selected);
      } else if (mod && event.key.toLowerCase() === "d") {
        event.preventDefault();
        ops.duplicate(selected);
      } else if (
        event.altKey &&
        (event.key === "ArrowUp" || event.key === "ArrowDown")
      ) {
        event.preventDefault();
        ops.nudge(selected, event.key === "ArrowUp" ? -1 : 1);
      } else if (event.key === "Escape") {
        const parent = query.node(selected).get().data.parent;
        actions.selectNode(parent && parent !== ROOT_NODE ? parent : undefined);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const flagged = useMemo(
    () =>
      new Set(problems.flatMap((item) => (item.fieldId ? [item.fieldId] : []))),
    [problems],
  );
  // What Layers marks as needing attention.
  const layerFlags = useMemo<FormLayerFlags>(
    () => ({
      fields: flagged,
      steps: new Set(
        problems.flatMap((item) =>
          item.stepId && !item.fieldId ? [item.stepId] : [],
        ),
      ),
    }),
    [problems, flagged],
  );
  const form = useMemo(
    () => ({ settings: definition.settings, tone, flagged }),
    [definition.settings, tone, flagged],
  );
  const background = tone === "dark" ? "var(--secondary)" : "#fff";
  const trying = mode === "try";

  return (
    <StyleStateProvider>
      <div
        className={active ? "relative flex min-h-0 min-w-0 flex-1" : "hidden"}
        // A panel open over the canvas: Escape closes it (a sheet around
        // the canvas leaves that Escape to it).
        data-drawer={drawer ?? undefined}
      >
        <SidePanel
          aria-label="Layers and blocks"
          className={cn(
            // Trying it out is the form alone, as a visitor meets it.
            trying && "hidden",
            drawer === "left"
              ? "max-[809px]:absolute max-[809px]:inset-y-0 max-[809px]:left-0 max-[809px]:z-30 max-[809px]:shadow-[0_8px_24px_#0000002e]"
              : "max-[809px]:hidden",
          )}
        >
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="py-2.5">
              <TabsTrigger value="layers">Layers</TabsTrigger>
              {!readOnly && <TabsTrigger value="insert">Insert</TabsTrigger>}
            </TabsList>
            <TabsContent value="layers">
              <LayerContext.Provider value={layerFlags}>
                <LayersTab rootLabel="Form" />
              </LayerContext.Provider>
            </TabsContent>
            {!readOnly && (
              <TabsContent value="insert">
                <FieldsInsert
                  definition={definition}
                  ops={ops}
                  fieldDrag={fieldDrag}
                  onInserted={() => setDrawer(null)}
                />
                <InsertTab hide={hidden} />
              </TabsContent>
            )}
          </Tabs>
        </SidePanel>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* On a narrow canvas the controls wrap under the switcher. */}
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-border border-b bg-panel px-2.5 py-1.5">
            <Tooltip content="Layers and Insert">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Layers and blocks panel"
                aria-pressed={drawer === "left"}
                className="min-[810px]:hidden"
                disabled={trying}
                onClick={() =>
                  setDrawer((now) => (now === "left" ? null : "left"))
                }
              >
                <PanelLeft />
              </Button>
            </Tooltip>
            <Tooltip content="Settings">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Settings panel"
                aria-pressed={drawer === "right"}
                className="min-[1024px]:hidden"
                disabled={trying}
                onClick={() =>
                  setDrawer((now) => (now === "right" ? null : "right"))
                }
              >
                <PanelRight />
              </Button>
            </Tooltip>
            {switcher}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Segmented
                type="single"
                aria-label="Preview colour"
                className="w-auto shrink-0"
                value={tone}
                onValueChange={(value) =>
                  value && setTone(value as "light" | "dark")
                }
              >
                <SegmentedItem
                  value="light"
                  className="w-8 flex-none"
                  aria-label="Light section"
                >
                  <Sun className="size-3.5" />
                </SegmentedItem>
                <SegmentedItem
                  value="dark"
                  className="w-8 flex-none"
                  aria-label="Dark section"
                >
                  <Moon className="size-3.5" />
                </SegmentedItem>
              </Segmented>
              <Segmented
                type="single"
                aria-label="Breakpoint"
                className="w-auto shrink-0"
                value={viewportId}
                onValueChange={(value) =>
                  value && setViewportId(value as ViewportId)
                }
              >
                {viewports.map((item) => (
                  <SegmentedItem
                    key={item.id}
                    value={item.id}
                    className="w-8 flex-none"
                    aria-label={`${item.label} width`}
                  >
                    <item.icon className="size-3.5" />
                  </SegmentedItem>
                ))}
              </Segmented>
              <Segmented
                type="single"
                aria-label="Canvas mode"
                className="w-auto shrink-0"
                value={mode}
                onValueChange={(value) => {
                  if (!value) return;
                  setMode(value as "edit" | "try");
                  setRun((count) => count + 1);
                  if (value === "try") setDrawer(null);
                }}
              >
                <SegmentedItem
                  value="edit"
                  className="flex-none whitespace-nowrap px-2.5"
                >
                  <MousePointerClick className="size-3.5" />
                  Edit
                </SegmentedItem>
                <SegmentedItem
                  value="try"
                  className="flex-none whitespace-nowrap px-2.5"
                >
                  Try it
                </SegmentedItem>
              </Segmented>
              {!readOnly && !trying && (
                <>
                  <Tooltip content="Undo (⌘Z)">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Undo"
                      disabled={!canUndo}
                      onClick={() => actions.history.undo()}
                    >
                      <Undo2 />
                    </Button>
                  </Tooltip>
                  <Tooltip content="Redo (⇧⌘Z)">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Redo"
                      disabled={!canRedo}
                      onClick={() => actions.history.redo()}
                    >
                      <Redo2 />
                    </Button>
                  </Tooltip>
                </>
              )}
            </div>
          </div>
          {problem && (
            <p
              role="alert"
              className="shrink-0 border-border border-b bg-destructive/8 px-3 py-2 text-foreground"
            >
              {problem}, so this change isn't saved. Undo it to carry on; the
              last saved version is kept.
            </p>
          )}
          {locked && (
            <div
              role="status"
              className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-border border-b bg-(--fr-warning)/8 px-3 py-2 text-foreground"
            >
              <p className="min-w-0 flex-1 basis-60">
                This form's saved layout can't be read here, so the form shows
                its fields alone, and the saved layout is kept as it is.
                {viewer
                  ? ""
                  : " To edit or publish it here, start a new layout from the fields; it replaces the saved one."}
              </p>
              {!viewer && (
                <Button size="sm" variant="secondary" onClick={startAnew}>
                  Start a new layout
                </Button>
              )}
            </div>
          )}
          {trying && (
            <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-border border-b bg-panel px-3 py-2">
              <p className="min-w-0 flex-1 basis-60 text-(--fr-text-muted)">
                Fill it in as a visitor: rules, checks and the screens all run.
                Nothing is sent.
              </p>
              <Segmented
                type="single"
                aria-label="Try it as"
                value={outcome}
                onValueChange={(value) =>
                  value && setOutcome(value as "sends" | "fails" | "closed")
                }
                className="w-auto shrink-0"
              >
                <SegmentedItem
                  value="sends"
                  className="flex-none whitespace-nowrap px-2.5"
                >
                  Sends
                </SegmentedItem>
                <SegmentedItem
                  value="fails"
                  className="flex-none whitespace-nowrap px-2.5"
                >
                  Send fails
                </SegmentedItem>
                <SegmentedItem
                  value="closed"
                  className="flex-none whitespace-nowrap px-2.5"
                >
                  Closed
                </SegmentedItem>
              </Segmented>
              <Tooltip content="Start again">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Start again"
                  onClick={() => setRun((count) => count + 1)}
                >
                  <RotateCcw />
                </Button>
              </Tooltip>
            </div>
          )}
          {trying && (
            <TryIt
              key={run}
              definition={definition}
              screens={screens}
              tone={tone}
              outcome={outcome}
              viewport={viewport}
              background={background}
            />
          )}
          {/* Kept while trying it out, so the tree and its undo stay. */}
          <div className={trying ? "hidden" : "contents"}>
            <Canvas
              page={{ title: "Form" }}
              viewport={viewport}
              zoom="fit"
              preview={readOnly}
            >
              {/* The page around the form: breakpoints follow its width. */}
              <div className="site @container/page" style={{ background }}>
                <div
                  className="fm fm-canvas mx-auto px-5 py-16"
                  data-tone={tone}
                  style={{ maxWidth: 600 }}
                >
                  <CanvasFormContext.Provider value={form}>
                    <Frame data={data} />
                  </CanvasFormContext.Provider>
                  <RefusedDrops fieldDrag={fieldDrag} />
                </div>
              </div>
            </Canvas>
          </div>
        </div>
        <BreakpointContext.Provider value={viewportId}>
          <PaletteContext.Provider value={formPalette}>
            <CanvasPanel
              definition={definition}
              problems={problems}
              keyFollowsLabel={keyFollowsLabel}
              readOnly={readOnly}
              locked={locked}
              ops={ops}
              className={cn(
                trying && "hidden",
                drawer === "right" && !trying
                  ? "max-[1023px]:absolute max-[1023px]:inset-y-0 max-[1023px]:right-0 max-[1023px]:z-30 max-[1023px]:shadow-[0_8px_24px_#0000002e]"
                  : "max-[1023px]:hidden",
              )}
            />
          </PaletteContext.Provider>
        </BreakpointContext.Provider>
      </div>
    </StyleStateProvider>
  );
}

const fieldPlacement =
  "Fields sit directly in a step; set Width to Half to pair two.";

/**
 * Says why a drop was refused, which the red line alone doesn't: a field
 * let go in columns or a row, a block between steps, a step in a step.
 */
function RefusedDrops({ fieldDrag }: { fieldDrag: RefObject<boolean> }) {
  const { drop } = useEditor((state) => {
    const indicator = state.indicator;
    if (!indicator) return { drop: null };
    const dragged = [...state.events.dragged].map(
      (id) => state.nodes[id]?.data.name,
    );
    return {
      drop: {
        refused: Boolean(indicator.error),
        into: indicator.placement.parent.data.name,
        field: dragged.includes("FormField"),
        step: dragged.includes("FormStep"),
      },
    };
  });
  const last = useRef(drop);
  last.current = drop;
  useEffect(() => {
    // The browser's drop comes before Craft lets go of the indicator.
    function onDrop() {
      const was = last.current;
      if (!was?.refused) return;
      const field = was.field || fieldDrag.current;
      fieldDrag.current = false;
      const why = field
        ? was.into !== "FormStep" && fieldPlacement
        : was.step
          ? was.into !== "Page" &&
            "Steps sit at the top of the form, one under another."
          : was.into === "Page" &&
            "Blocks sit inside a step, among its fields.";
      if (why) toast(why);
    }
    window.addEventListener("drop", onDrop, true);
    return () => window.removeEventListener("drop", onDrop, true);
  }, [fieldDrag]);
  return null;
}

/** Try it: the form as it stands, run as a visitor, sending nothing. */
function TryIt({
  definition,
  screens,
  tone,
  outcome,
  viewport,
  background,
}: {
  definition: FormDefinition;
  screens: FormScreens;
  tone: "light" | "dark";
  outcome: "sends" | "fails" | "closed";
  viewport: (typeof viewports)[number];
  background: string;
}) {
  const { query } = useEditor();
  // The layout as it stands when Try it opens or starts again.
  const [layout] = useState(
    () =>
      deriveForm(
        JSON.parse(query.serialize()) as PageContent,
        definition.settings,
      ).layout,
  );
  return (
    <Canvas page={{ title: "Try it" }} viewport={viewport} zoom="fit" preview>
      <div className="site @container/page" style={{ background }}>
        <div className="mx-auto px-5 py-16" style={{ maxWidth: 600 }}>
          <FormRenderer
            definition={definition}
            tone={tone}
            mode="preview"
            screens={screens}
            layout={layout}
            resolver={siteResolver}
            failSends={outcome === "fails"}
            closed={outcome === "closed"}
          />
        </div>
      </div>
    </Canvas>
  );
}

/** Insert's fields and steps, above the page's blocks. */
function FieldsInsert({
  definition,
  ops,
  fieldDrag,
  onInserted,
}: {
  definition: FormDefinition;
  ops: Ops;
  /** Set while a field is dragged from here. */
  fieldDrag: RefObject<boolean>;
  onInserted: () => void;
}) {
  const { connectors, actions } = useEditor();
  const full = formFields(definition).length >= formLimits.fields;
  const created = {
    onCreate: (tree: { rootNodeId: string }) => {
      actions.selectNode(tree.rootNodeId);
      focusInspector();
    },
  };
  return (
    <>
      <PanelSection title="Fields">
        {full && (
          <p className="pb-2 pl-1.25 text-(--fr-text-muted)">
            A form holds up to {formLimits.fields} fields.
          </p>
        )}
        <div className="grid gap-3">
          {fieldGroups.map((group) => (
            <div key={group} className="grid gap-1">
              <span className="pl-1.25 text-label">{group}</span>
              <div className="grid grid-cols-2 gap-1">
                {formFieldTypes
                  .filter((type) => formFieldTypeInfo[type].group === group)
                  .map((type) => {
                    const Icon = fieldIcons[type];
                    return (
                      <button
                        key={type}
                        type="button"
                        disabled={full}
                        ref={(element) => {
                          if (element && !full)
                            connectors.create(
                              element,
                              () => ops.makeField(type),
                              created,
                            );
                        }}
                        onDragStart={() => {
                          fieldDrag.current = true;
                        }}
                        onDragEnd={() => {
                          fieldDrag.current = false;
                        }}
                        onClick={() => {
                          ops.addField(type);
                          onInserted();
                        }}
                        className="flex h-8 items-center gap-1.5 rounded-md bg-(--fr-input) px-2 text-left text-foreground transition-colors hover:bg-button-hover disabled:opacity-50"
                      >
                        <Icon
                          aria-hidden="true"
                          className="size-3.5 flex-none text-(--fr-text-muted)"
                        />
                        <span className="truncate">
                          {formFieldTypeInfo[type].label}
                        </span>
                      </button>
                    );
                  })}
              </div>
              {group === "Content" && (
                <p className="pl-1.25 text-(--fr-text-muted)">
                  Words that show and hide with the form's rules. For styled
                  text, use Heading or Text under Basic.
                </p>
              )}
            </div>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Steps">
        <PanelRow
          icon={<ListPlus />}
          iconClassName="text-tint"
          label="Step"
          trailing={<Plus className="size-3" />}
          disabled={definition.steps.length >= formLimits.steps}
          onClick={() => {
            ops.addStep();
            onInserted();
          }}
        />
      </PanelSection>
    </>
  );
}

/** The right panel: the selection's settings, or what the canvas does. */
function CanvasPanel({
  definition,
  problems,
  keyFollowsLabel,
  readOnly,
  locked,
  ops,
  className,
}: {
  definition: FormDefinition;
  problems: Problem[];
  keyFollowsLabel: boolean;
  readOnly: boolean;
  locked: boolean;
  ops: Ops;
  className?: string;
}) {
  const { actions, selected } = useEditor((state, query) => {
    const [id] = state.events.selected;
    if (!id || !state.nodes[id] || id === ROOT_NODE) return { selected: null };
    const node = state.nodes[id];
    return {
      selected: {
        id,
        kind: node.data.name,
        fieldId: node.data.props.fieldId as string | undefined,
        stepId: node.data.props.stepId as string | undefined,
        name: layerLabel(node.data, state.nodes).name,
        settings: node.related?.settings,
        deletable: query.node(id).isDeletable(),
        hidden: node.data.hidden,
        primitive: node.data.name in primitives,
      },
    };
  });
  const field =
    selected?.kind === "FormField"
      ? formFields(definition).find((item) => item.id === selected.fieldId)
      : undefined;
  const stepIndex =
    selected?.kind === "FormStep"
      ? definition.steps.findIndex((step) => step.id === selected.stepId)
      : -1;
  const step = definition.steps[stepIndex];
  const id = selected?.id ?? "";

  let body: ReactNode;
  if (field)
    body = (
      <FieldInspector
        key={field.id}
        definition={definition}
        field={field}
        problems={problems.filter((item) => item.fieldId === field.id)}
        keyFollowsLabel={keyFollowsLabel}
        onChange={(next) =>
          actions.history.throttle(500).setProp(id, (props: FormFieldProps) => {
            props.field = next;
          })
        }
        onDuplicate={() => ops.duplicate(id)}
        onDelete={() => ops.remove(id)}
        onNudge={(direction) => ops.nudge(id, direction)}
      />
    );
  else if (step)
    body = (
      <StepInspector
        key={step.id}
        definition={definition}
        step={step}
        index={stepIndex}
        problems={problems.filter(
          (item) => item.stepId === step.id && !item.fieldId,
        )}
        onChange={({ fields: _fields, ...next }) =>
          actions.history.throttle(500).setProp(id, (props: FormStepProps) => {
            props.step = next;
          })
        }
        onDelete={() => ops.remove(id)}
        onMove={(direction) => ops.nudge(id, direction)}
      />
    );
  else if (selected)
    body = (
      <>
        <div className="flex h-12.75 shrink-0 items-center justify-between pl-1.25">
          <span className="truncate font-[550] text-foreground">
            {selected.name}
          </span>
          {selected.deletable && !readOnly && (
            <Tooltip content="Delete (⌫)">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${selected.name}`}
                onClick={() => ops.remove(selected.id)}
              >
                <Trash2 />
              </Button>
            </Tooltip>
          )}
        </div>
        <Breadcrumb id={selected.id} rootLabel="Form" />
        {!selected.primitive && (
          <PanelSection title="Visibility">
            <PropertyRow label="Visible">
              <Switch
                aria-label="Visible"
                checked={!selected.hidden}
                disabled={readOnly}
                onCheckedChange={(on) => actions.setHidden(selected.id, !on)}
              />
            </PropertyRow>
          </PanelSection>
        )}
        {selected.settings ? createElement(selected.settings) : null}
      </>
    );
  else body = <FormHelp definition={definition} locked={locked} />;

  return (
    <SidePanel
      side="right"
      aria-label="Settings"
      data-inspector
      className={className}
    >
      {readOnly ? (
        // Read-only, every setting shows and none changes: inputs are
        // disabled, and controls that aren't inputs take no pointer.
        <fieldset disabled className="contents [&_*]:pointer-events-none">
          {body}
        </fieldset>
      ) : (
        body
      )}
    </SidePanel>
  );
}

function FormHelp({
  definition,
  locked,
}: {
  definition: FormDefinition;
  locked: boolean;
}) {
  const questions = formFields(definition).some(
    (field) => !isContentField(field.type),
  );
  return (
    <div className="grid gap-3 px-1 py-4 text-muted-foreground leading-[1.6]">
      <h2 className="font-[550] text-[12px] text-foreground">
        Nothing selected
      </h2>
      <p>
        Click a field or block on the canvas, or in Layers, to change it. Add
        fields and blocks from Insert: an image, columns or text can sit between
        the fields, and visitors see them where you put them.
      </p>
      <ul className="grid gap-1.5 text-(--fr-text-muted)">
        <li>
          Drag fields and blocks to reorder them, or onto another step to move
          them there.
        </li>
        <li>{fieldPlacement}</li>
        <li>
          ⌘D duplicates the selection, ⌫ deletes it, ⌥↑ and ⌥↓ move it, Esc
          selects what holds it.
        </li>
        <li>⌘Z undoes, ⇧⌘Z redoes.</li>
      </ul>
      {!questions && (
        <p className="text-(--fr-warning)">This form has no questions yet.</p>
      )}
      {locked && (
        <p className="text-(--fr-warning)">
          The saved layout can't be read here, so nothing can change until a new
          layout is started.
        </p>
      )}
    </div>
  );
}
