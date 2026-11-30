/*
 * The Build tab (PRD 73): the outline of steps and fields with the palette
 * on the left, the form as visitors see it in the middle, and the selected
 * field's settings on the right. Fields drag between steps; the canvas
 * switches to "Try it" to fill the form in with its rules and checks live.
 * The toolbar starts with the Screens switcher (PRD 87, part A).
 */
import {
  type FormDefinition,
  type FormFieldType,
  type FormScreens,
  formFieldTypeInfo,
  formFieldTypes,
  formLimits,
  isContentField,
} from "@repo/contracts";
import {
  Button,
  cn,
  PanelSection,
  Segmented,
  SegmentedItem,
  SidePanel,
  Tooltip,
} from "@repo/ui";
import {
  Asterisk,
  ChevronRight,
  GitBranch,
  Monitor,
  Moon,
  MousePointerClick,
  RotateCcw,
  Smartphone,
  Sun,
  TriangleAlert,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useState } from "react";
import { inOverlay, isTyping } from "../../editor/autosave";
import { EditorMedia } from "../../media/editor-media";
import { resolver } from "../../site/resolver";
import { FormRenderer } from "../renderer";
import {
  addStep,
  duplicateField,
  insertField,
  moveField,
  moveStep,
  newField,
  nudgeField,
  type Problem,
  removeField,
  removeStep,
  updateField,
  updateStep,
} from "./draft";
import { SiteFrame } from "./frame";
import { fieldIcons } from "./icons";
import { FieldInspector, StepInspector } from "./inspector";

export type Selection = { kind: "field" | "step"; id: string } | null;

type Props = {
  definition: FormDefinition;
  onChange: (definition: FormDefinition, coalesce?: string) => void;
  problems: Problem[];
  keyFollowsLabel: boolean;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** The draft's designed screens, for Try it. */
  screens: FormScreens;
  /** The Screens switcher, at the start of the canvas toolbar. */
  switcher?: ReactNode;
};

const groups = ["Text", "Choice", "Other", "Content"] as const;
const dragType = "application/x-form-field";

/** The step a selection is in, or the first. */
export function selectedStep(definition: FormDefinition, selection: Selection) {
  if (selection?.kind === "step")
    return definition.steps.find((step) => step.id === selection.id);
  if (selection?.kind === "field")
    return definition.steps.find((step) =>
      step.fields.some((field) => field.id === selection.id),
    );
  return undefined;
}

function focusLabel() {
  requestAnimationFrame(() => {
    const input = document.querySelector<
      HTMLInputElement | HTMLTextAreaElement
    >("[data-inspector] [data-autofocus]");
    input?.focus();
    input?.select();
  });
}

function Outline({
  definition,
  onChange,
  problems,
  selection,
  onSelect,
}: Omit<Props, "keyFollowsLabel" | "screens" | "switcher">) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const step = selectedStep(definition, selection) ?? definition.steps[0];
  const total = definition.steps.reduce(
    (sum, item) => sum + item.fields.length,
    0,
  );
  const full = total >= formLimits.fields;

  const add = (type: FormFieldType) => {
    if (!step || full) return;
    const field = newField(definition, type);
    const after = selection?.kind === "field" ? selection.id : null;
    onChange(insertField(definition, field, step.id, after));
    onSelect({ kind: "field", id: field.id });
    focusLabel();
  };

  const dragProps = (fieldId: string) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(dragType, fieldId);
      event.dataTransfer.effectAllowed = "move";
      setDragging(fieldId);
    },
    onDragEnd: () => {
      setDragging(null);
      setOver(null);
    },
  });
  const dropProps = (
    target: string,
    stepId: string,
    beforeId: string | null,
  ) => ({
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(dragType)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setOver(target);
    },
    onDragLeave: () =>
      setOver((current) => (current === target ? null : current)),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const id = event.dataTransfer.getData(dragType);
      setOver(null);
      setDragging(null);
      if (id) onChange(moveField(definition, id, stepId, beforeId));
    },
  });

  return (
    <SidePanel aria-label="Form outline" className="pb-6">
      <PanelSection
        title="Steps"
        onAction={
          definition.steps.length < formLimits.steps
            ? () => {
                const result = addStep(definition);
                onChange(result.definition);
                onSelect({ kind: "step", id: result.id });
                focusLabel();
              }
            : undefined
        }
        actionLabel="Add a step"
      >
        <ul
          className="grid min-w-0 grid-cols-[minmax(0,1fr)]"
          aria-label="Steps and fields"
        >
          {definition.steps.map((item, stepIndex) => {
            const open = !collapsed.has(item.id);
            const stepProblem = problems.some(
              (problem) => problem.stepId === item.id && !problem.fieldId,
            );
            return (
              <li key={item.id}>
                <div
                  className={cn(
                    "group flex h-7.5 items-center gap-1 rounded-md pr-1 pl-0.5",
                    selection?.kind === "step" && selection.id === item.id
                      ? "bg-tint-dimmed text-tint"
                      : "hover:bg-button",
                    over === `step:${item.id}` && "ring-1 ring-tint",
                  )}
                  {...dropProps(`step:${item.id}`, item.id, null)}
                >
                  <button
                    type="button"
                    aria-label={open ? "Collapse step" : "Expand step"}
                    aria-expanded={open}
                    className="grid size-5 place-content-center rounded text-(--fr-text-muted)"
                    onClick={() =>
                      setCollapsed((current) => {
                        const next = new Set(current);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        return next;
                      })
                    }
                  >
                    <ChevronRight
                      className={cn(
                        "size-3 transition-transform",
                        open && "rotate-90",
                      )}
                    />
                  </button>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    onClick={() => onSelect({ kind: "step", id: item.id })}
                  >
                    <span className="font-[550] tabular-nums">
                      {stepIndex + 1}
                    </span>
                    <span className="truncate font-[550]">
                      {item.title || `Step ${stepIndex + 1}`}
                    </span>
                    {item.showIf && (
                      <GitBranch
                        aria-label="Shown by a rule"
                        className="size-3 flex-none text-(--fr-component)"
                      />
                    )}
                    {stepProblem && (
                      <TriangleAlert
                        aria-label="Needs attention"
                        className="size-3 flex-none text-(--fr-warning)"
                      />
                    )}
                  </button>
                </div>
                {open && (
                  <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
                    {item.fields.map((field) => {
                      const Icon = fieldIcons[field.type];
                      const selected =
                        selection?.kind === "field" &&
                        selection.id === field.id;
                      const flagged = problems.some(
                        (problem) => problem.fieldId === field.id,
                      );
                      return (
                        <li
                          key={field.id}
                          className={cn(
                            "relative",
                            dragging === field.id && "opacity-40",
                          )}
                          {...dropProps(`field:${field.id}`, item.id, field.id)}
                        >
                          {over === `field:${field.id}` &&
                            dragging !== field.id && (
                              <span className="absolute inset-x-1 -top-px z-1 h-0.5 rounded bg-tint" />
                            )}
                          <button
                            type="button"
                            {...dragProps(field.id)}
                            aria-current={selected || undefined}
                            onClick={() =>
                              onSelect({ kind: "field", id: field.id })
                            }
                            className={cn(
                              "flex h-7.5 w-full cursor-grab items-center gap-1.5 rounded-md pr-1.5 pl-6.5 text-left active:cursor-grabbing",
                              selected
                                ? "bg-tint text-white"
                                : "text-foreground hover:bg-button",
                            )}
                          >
                            <Icon
                              aria-hidden="true"
                              className={cn(
                                "size-3.5 flex-none",
                                selected
                                  ? "text-white"
                                  : "text-(--fr-text-muted)",
                              )}
                            />
                            <span className="min-w-0 flex-1 truncate">
                              {field.label ||
                                formFieldTypeInfo[field.type].label}
                            </span>
                            {field.required && (
                              <Asterisk
                                aria-label="Required"
                                className="size-3 flex-none opacity-60"
                              />
                            )}
                            {field.showIf && (
                              <GitBranch
                                aria-label="Shown by a rule"
                                className={cn(
                                  "size-3 flex-none",
                                  selected
                                    ? "text-white"
                                    : "text-(--fr-component)",
                                )}
                              />
                            )}
                            {flagged && (
                              <TriangleAlert
                                aria-label="Needs attention"
                                className={cn(
                                  "size-3 flex-none",
                                  selected
                                    ? "text-white"
                                    : "text-(--fr-warning)",
                                )}
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                    <li
                      className={cn(
                        "mx-1 h-2 rounded",
                        over === `end:${item.id}` && "bg-tint/30",
                      )}
                      {...dropProps(`end:${item.id}`, item.id, null)}
                    />
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </PanelSection>
      <PanelSection title="Add">
        {full && (
          <p className="pb-2 pl-1.25 text-(--fr-text-muted)">
            A form holds up to {formLimits.fields} fields.
          </p>
        )}
        <div className="grid gap-3">
          {groups.map((group) => (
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
                        onClick={() => add(type)}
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
            </div>
          ))}
        </div>
        {step && definition.steps.length > 1 && (
          <p className="pt-3 pl-1.25 text-(--fr-text-muted) leading-[1.5]">
            Adds to {step.title || "the selected step"}
            {selection?.kind === "field" ? ", under the selected field" : ""}.
          </p>
        )}
      </PanelSection>
    </SidePanel>
  );
}

function Canvas({
  definition,
  selection,
  onSelect,
  screens,
  switcher,
}: Pick<
  Props,
  "definition" | "selection" | "onSelect" | "screens" | "switcher"
>) {
  const [mode, setMode] = useState<"edit" | "try">("edit");
  const [tone, setTone] = useState<"light" | "dark">("light");
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  // Try it as a visitor whose send works, fails (the Error screen) or who
  // finds the form closed.
  const [outcome, setOutcome] = useState<"sends" | "fails" | "closed">("sends");
  const [run, setRun] = useState(0);
  const step = selectedStep(definition, selection) ?? definition.steps[0];
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-canvas">
      {/* On a narrow canvas the controls wrap under the switcher. */}
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-border border-b bg-panel px-2.5 py-1.5">
        {switcher}
        {definition.steps.length > 1 && mode === "edit" ? (
          <nav
            aria-label="Steps"
            className="flex min-w-0 items-center gap-1 overflow-x-auto"
          >
            {definition.steps.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-current={item.id === step?.id ? "step" : undefined}
                onClick={() => onSelect({ kind: "step", id: item.id })}
                className={cn(
                  "flex h-6.5 flex-none items-center gap-1.5 rounded-md px-2 text-(--fr-text-muted) transition-colors hover:text-foreground",
                  item.id === step?.id && "bg-button text-foreground",
                )}
              >
                <span className="tabular-nums">{index + 1}</span>
                <span className="max-w-32 truncate">
                  {item.title || `Step ${index + 1}`}
                </span>
              </button>
            ))}
          </nav>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {mode === "try" && (
            <Tooltip content="Start again">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Start again"
                onClick={() => setRun((value) => value + 1)}
              >
                <RotateCcw />
              </Button>
            </Tooltip>
          )}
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
            aria-label="Preview width"
            className="w-auto shrink-0"
            value={device}
            onValueChange={(value) =>
              value && setDevice(value as "desktop" | "phone")
            }
          >
            <SegmentedItem
              value="desktop"
              className="w-8 flex-none"
              aria-label="Desktop"
            >
              <Monitor className="size-3.5" />
            </SegmentedItem>
            <SegmentedItem
              value="phone"
              className="w-8 flex-none"
              aria-label="Phone"
            >
              <Smartphone className="size-3.5" />
            </SegmentedItem>
          </Segmented>
          <Segmented
            type="single"
            aria-label="Canvas mode"
            className="w-auto shrink-0"
            value={mode}
            onValueChange={(value) => {
              if (!value) return;
              setMode(value as "edit" | "try");
              setRun((current) => current + 1);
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
        </div>
      </div>
      {/* Clicking the backdrop deselects; Esc does the same from the keyboard. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: pointer shortcut for Esc */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc is handled globally */}
      <div
        className="min-h-0 flex-1 overflow-auto p-8 max-md:p-3"
        onClick={(event) => {
          if (event.target === event.currentTarget && mode === "edit")
            onSelect(null);
        }}
      >
        {/* Above the form, not in the toolbar: it has room here at any width. */}
        {mode === "try" && (
          <div
            className="mx-auto mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
            style={{ maxWidth: device === "phone" ? 390 : 720 }}
          >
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
          </div>
        )}
        <SiteFrame
          tone={tone}
          className={cn(
            "mx-auto rounded-[10px] shadow-card transition-[max-width] duration-300",
            // A phone's page: designed screens take their phone styles
            // (layer styles follow the page's width, as on the site).
            device === "phone" && "@container/page",
          )}
          style={{
            maxWidth: device === "phone" ? 390 : 720,
            padding: device === "phone" ? 24 : 48,
          }}
        >
          {mode === "edit" ? (
            <FormRenderer
              definition={definition}
              tone={tone}
              mode="editing"
              editStep={step?.id}
              selected={selection?.kind === "field" ? selection.id : null}
              onSelect={(id) => onSelect({ kind: "field", id })}
            />
          ) : (
            <EditorMedia>
              <FormRenderer
                key={run}
                definition={definition}
                tone={tone}
                mode="preview"
                screens={screens}
                resolver={resolver}
                failSends={outcome === "fails"}
                closed={outcome === "closed"}
              />
            </EditorMedia>
          )}
        </SiteFrame>
      </div>
    </div>
  );
}

export function Builder({
  definition,
  onChange,
  problems,
  keyFollowsLabel,
  selection,
  onSelect,
  screens,
  switcher,
}: Props) {
  const field =
    selection?.kind === "field"
      ? definition.steps
          .flatMap((step) => step.fields)
          .find((item) => item.id === selection.id)
      : undefined;
  const stepIndex =
    selection?.kind === "step"
      ? definition.steps.findIndex((step) => step.id === selection.id)
      : -1;
  const step = definition.steps[stepIndex];

  // Delete, duplicate and nudge the selected field from the keyboard.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || inOverlay(event.target)) return;
      if (!field) {
        if (event.key === "Escape") onSelect(null);
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        onChange(removeField(definition, field.id));
        onSelect(null);
      } else if (mod && event.key.toLowerCase() === "d") {
        event.preventDefault();
        const copy = duplicateField(definition, field.id);
        if (copy) {
          onChange(copy.definition);
          onSelect({ kind: "field", id: copy.id });
        }
      } else if (
        event.altKey &&
        (event.key === "ArrowUp" || event.key === "ArrowDown")
      ) {
        event.preventDefault();
        onChange(
          nudgeField(definition, field.id, event.key === "ArrowUp" ? -1 : 1),
        );
      } else if (event.key === "Escape") {
        onSelect(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [definition, field, onChange, onSelect]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <Outline
        definition={definition}
        onChange={onChange}
        problems={problems}
        selection={selection}
        onSelect={onSelect}
      />
      <Canvas
        definition={definition}
        selection={selection}
        onSelect={onSelect}
        screens={screens}
        switcher={switcher}
      />
      <SidePanel side="right" aria-label="Settings" data-inspector>
        {field ? (
          <FieldInspector
            key={field.id}
            definition={definition}
            field={field}
            problems={problems.filter(
              (problem) => problem.fieldId === field.id,
            )}
            keyFollowsLabel={keyFollowsLabel}
            onChange={(next) =>
              onChange(
                updateField(definition, field.id, () => next),
                `field:${field.id}`,
              )
            }
            onDuplicate={() => {
              const copy = duplicateField(definition, field.id);
              if (!copy) return;
              onChange(copy.definition);
              onSelect({ kind: "field", id: copy.id });
            }}
            onDelete={() => {
              onChange(removeField(definition, field.id));
              onSelect(null);
            }}
            onNudge={(direction) =>
              onChange(nudgeField(definition, field.id, direction))
            }
          />
        ) : step ? (
          <StepInspector
            key={step.id}
            definition={definition}
            step={step}
            index={stepIndex}
            problems={problems.filter(
              (problem) => problem.stepId === step.id && !problem.fieldId,
            )}
            onChange={(next) =>
              onChange(
                updateStep(definition, step.id, () => next),
                `step:${step.id}`,
              )
            }
            onDelete={() => {
              onChange(removeStep(definition, step.id));
              onSelect(null);
            }}
            onMove={(direction) =>
              onChange(moveStep(definition, step.id, direction))
            }
          />
        ) : (
          <div className="grid gap-3 px-1 py-4 text-muted-foreground leading-[1.6]">
            <h2 className="font-[550] text-[12px] text-foreground">
              Nothing selected
            </h2>
            <p>
              Click a field on the canvas or in the outline to change it, or add
              one from the panel on the left.
            </p>
            <ul className="grid gap-1.5 text-(--fr-text-muted)">
              <li>
                Drag fields in the outline to reorder them or move them between
                steps.
              </li>
              <li>
                ⌘D duplicates the selected field, ⌫ deletes it, ⌥↑ and ⌥↓ move
                it.
              </li>
              <li>⌘Z undoes, ⇧⌘Z redoes.</li>
            </ul>
            {definition.steps.some((item) =>
              item.fields.some((candidate) => !isContentField(candidate.type)),
            ) ? null : (
              <p className="text-(--fr-warning)">
                This form has no questions yet.
              </p>
            )}
          </div>
        )}
      </SidePanel>
    </div>
  );
}
