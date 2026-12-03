/*
 * The builder's right panel: everything about the selected field or step.
 * Each change edits the draft at once; the page saves it after a pause.
 * `FieldInspector` and `StepInspector` stand alone: each takes the
 * definition and its field or step and hands back a changed copy, so a
 * sheet outside the canvas (the overlay studio, say) can edit them too.
 */
import {
  type FormDefinition,
  type FormField,
  type FormFieldType,
  type FormOption,
  type FormRule,
  type FormRuleOp,
  type FormStep,
  formAsksWhereFrom,
  formAudienceFieldTypes,
  formAudienceProperty,
  formFieldKey,
  formFieldKeySchema,
  formFieldScore,
  formFields,
  formFieldTypeInfo,
  formFileHint,
  formFileKindInfo,
  formFileKinds,
  formFileRules,
  formKeepsAnswersOnly,
  formLimits,
  formOtherLabel,
  formOtherValue,
  formRatingStyleLabels,
  formRatingStyles,
  formRuleOpLabels,
  formRuleOps,
  formRuleOpTakesValue,
  formScoreOptions,
  formScoreTypeLabels,
  isContentField,
  ratingStyle,
  slugFrom,
} from "@repo/contracts";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from "@repo/ui";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  MoreHorizontal,
  Plus,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { ShortTextField } from "../../markdown/short-text-field";
import { fieldsAbove, type Problem } from "./draft";
import { fieldIcons } from "./icons";

/** A label over a full-width control, for text that needs the room. */
function Stack({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="grid gap-1.5 py-1.25 pl-2.5">
      <label htmlFor={htmlFor} className="text-label">
        {label}
      </label>
      {children}
      {error ? (
        <span className="text-destructive leading-[1.5]">{error}</span>
      ) : (
        hint && (
          <span className="text-(--fr-text-muted) leading-[1.5]">{hint}</span>
        )
      )}
    </div>
  );
}

/** An optional number: empty clears it. */
function NumberInput({
  value,
  onChange,
  label,
  min,
  max,
  placeholder,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  label: string;
  min?: number;
  max?: number;
  placeholder?: string;
}) {
  return (
    <Input
      type="number"
      aria-label={label}
      inputMode="numeric"
      value={value ?? ""}
      min={min}
      max={max}
      placeholder={placeholder ?? "None"}
      onChange={(event) => {
        const next = event.target.value;
        if (next === "") return onChange(undefined);
        const number = Number(next);
        if (Number.isFinite(number)) onChange(number);
      }}
    />
  );
}

const families: FormFieldType[][] = [
  ["text", "email", "phone", "number", "url", "textarea", "date"],
  ["select", "radio", "checkboxes"],
  ["heading", "paragraph"],
];

const optionValue = (label: string) => slugFrom(label, 100);

function uniqueValue(base: string, taken: string[]) {
  const root = base || "option";
  let value = root;
  for (let n = 2; taken.includes(value); n++) value = `${root}-${n}`;
  return value;
}

function OptionsEditor({
  options,
  onChange,
  error,
}: {
  options: FormOption[];
  onChange: (options: FormOption[]) => void;
  error?: string;
}) {
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState("");
  const [values, setValues] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const set = (index: number, change: Partial<FormOption>) =>
    onChange(
      options.map((option, at) =>
        at === index ? { ...option, ...change } : option,
      ),
    );
  const move = (from: number, to: number) => {
    if (to < 0 || to >= options.length || from === to) return;
    const next = [...options];
    const [item] = next.splice(from, 1);
    if (item) next.splice(to, 0, item);
    onChange(next);
  };
  return (
    <div className="grid gap-1.5 pb-1.25 pl-2.5">
      <ul className="grid gap-1" aria-label="Options">
        {options.map((option, index) => (
          <li
            // Options have no id; values can be edited, so the place is the key.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            className={cn(
              "group grid grid-cols-[14px_1fr_auto] items-center gap-1",
              dragging === index && "opacity-50",
            )}
            draggable
            onDragStart={(event) => {
              setDragging(index);
              event.dataTransfer.effectAllowed = "move";
            }}
            onDragEnd={() => setDragging(null)}
            onDragOver={(event) => {
              if (dragging === null) return;
              event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragging !== null) move(dragging, index);
              setDragging(null);
            }}
          >
            <GripVertical
              aria-hidden="true"
              className="size-3.5 cursor-grab text-(--fr-text-muted)"
            />
            <div className="grid gap-1">
              <Input
                aria-label={`Option ${index + 1}`}
                value={option.label}
                maxLength={formLimits.label}
                onChange={(event) => {
                  const label = event.target.value;
                  // The value follows the label until it's been set by hand.
                  const follows = option.value === optionValue(option.label);
                  set(index, {
                    label,
                    ...(follows
                      ? {
                          value: uniqueValue(
                            optionValue(label),
                            options
                              .filter((_, at) => at !== index)
                              .map((item) => item.value),
                          ),
                        }
                      : {}),
                  });
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    const label = `Option ${options.length + 1}`;
                    const next = [...options];
                    next.splice(index + 1, 0, {
                      label,
                      value: uniqueValue(
                        optionValue(label),
                        options.map((item) => item.value),
                      ),
                    });
                    onChange(next);
                    requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLInputElement>(
                          `[aria-label="Option ${index + 2}"]`,
                        )
                        ?.select(),
                    );
                  }
                  if (event.altKey && event.key === "ArrowUp")
                    move(index, index - 1);
                  if (event.altKey && event.key === "ArrowDown")
                    move(index, index + 1);
                }}
              />
              {values && (
                <Input
                  aria-label={`Option ${index + 1} value`}
                  className="font-mono text-[11px]"
                  value={option.value}
                  maxLength={100}
                  onChange={(event) =>
                    set(index, { value: event.target.value.slice(0, 100) })
                  }
                />
              )}
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${option.label || `option ${index + 1}`}`}
              onClick={() => onChange(options.filter((_, at) => at !== index))}
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
      {error && <span className="text-destructive">{error}</span>}
      {pasting ? (
        <div className="grid gap-1.5">
          <Textarea
            aria-label="Options, one per line"
            placeholder={"One option per line\nLike this"}
            rows={5}
            value={paste}
            onChange={(event) => setPaste(event.target.value)}
          />
          <div className="flex justify-end gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setPasting(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => {
                const taken = options.map((option) => option.value);
                const added: FormOption[] = [];
                for (const line of paste.split("\n")) {
                  const label = line.trim().slice(0, formLimits.label);
                  if (!label) continue;
                  const value = uniqueValue(optionValue(label), [
                    ...taken,
                    ...added.map((item) => item.value),
                  ]);
                  added.push({ label, value });
                }
                onChange([...options, ...added].slice(0, formLimits.options));
                setPaste("");
                setPasting(false);
              }}
            >
              Add options
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="sm"
            disabled={options.length >= formLimits.options}
            onClick={() => {
              const label = `Option ${options.length + 1}`;
              onChange([
                ...options,
                {
                  label,
                  value: uniqueValue(
                    optionValue(label),
                    options.map((item) => item.value),
                  ),
                },
              ]);
            }}
          >
            <Plus />
            Add option
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setPasting(true)}>
            Paste a list
          </Button>
          <span className="flex-1" />
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={values}
            onClick={() => setValues(!values)}
          >
            {values ? "Hide values" : "Values"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** "Only show when…": conditions on the answers above. */
function RuleEditor({
  rule,
  onChange,
  candidates,
  problems,
  what,
}: {
  rule: FormRule | undefined;
  onChange: (rule: FormRule | undefined) => void;
  candidates: FormField[];
  problems: Problem[];
  what: "field" | "step";
}) {
  const usable = candidates.filter((field) => !isContentField(field.type));
  const on = Boolean(rule);
  return (
    <div className="grid gap-2 pb-1.25 pl-2.5">
      <div className="flex items-center justify-between gap-2.5">
        <span className="text-label">Show this {what} only when…</span>
        <Switch
          checked={on}
          disabled={!on && usable.length === 0}
          aria-label={`Show this ${what} only when a rule holds`}
          onCheckedChange={(checked) => {
            const first = usable.at(-1);
            onChange(
              checked && first
                ? {
                    match: "all",
                    conditions: [
                      {
                        field: first.id,
                        op: first.options?.length ? "equals" : "filled",
                        value: first.options?.[0]?.value,
                      },
                    ],
                  }
                : undefined,
            );
          }}
        />
      </div>
      {!on && usable.length === 0 && (
        <span className="text-(--fr-text-muted) leading-[1.5]">
          Rules look at answers to the questions above this {what}. Add one
          first.
        </span>
      )}
      {rule && (
        <>
          {rule.conditions.length > 1 && (
            <Segmented
              type="single"
              aria-label="Match"
              value={rule.match}
              onValueChange={(match) =>
                match && onChange({ ...rule, match: match as "all" | "any" })
              }
            >
              <SegmentedItem value="all">All of these</SegmentedItem>
              <SegmentedItem value="any">Any of these</SegmentedItem>
            </Segmented>
          )}
          <ul className="grid gap-1.5">
            {rule.conditions.map((condition, index) => {
              const field = usable.find((item) => item.id === condition.field);
              const problem = problems.find((item) =>
                item.path?.includes(`conditions.${index}`),
              );
              const ops: FormRuleOp[] =
                field?.type === "checkbox"
                  ? ["filled", "empty"]
                  : field?.options?.length
                    ? ["equals", "not_equals", "filled", "empty"]
                    : field?.type === "number" || field?.type === "rating"
                      ? ["equals", "not_equals", "gt", "lt", "filled", "empty"]
                      : formRuleOps.filter((op) => op !== "gt" && op !== "lt");
              const set = (change: Partial<typeof condition>) =>
                onChange({
                  ...rule,
                  conditions: rule.conditions.map((item, at) =>
                    at === index ? { ...item, ...change } : item,
                  ),
                });
              return (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no id
                  key={index}
                  className="grid gap-1 rounded-md bg-(--fr-input) p-1.5"
                >
                  <div className="flex items-center gap-1">
                    <Select
                      value={field ? condition.field : ""}
                      onValueChange={(next) => {
                        const target = usable.find((item) => item.id === next);
                        set({
                          field: next,
                          op:
                            target?.type === "checkbox"
                              ? "filled"
                              : target?.options?.length
                                ? "equals"
                                : condition.op,
                          value: target?.options?.[0]?.value ?? condition.value,
                        });
                      }}
                    >
                      <SelectTrigger
                        aria-label="Question"
                        className="min-w-0 flex-1 bg-background"
                      >
                        <SelectValue placeholder="A question above" />
                      </SelectTrigger>
                      <SelectContent>
                        {usable.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.label || item.key}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Remove condition"
                      onClick={() => {
                        const conditions = rule.conditions.filter(
                          (_, at) => at !== index,
                        );
                        onChange(
                          conditions.length
                            ? { ...rule, conditions }
                            : undefined,
                        );
                      }}
                    >
                      <X />
                    </Button>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-1">
                    <Select
                      value={condition.op}
                      onValueChange={(op) => set({ op: op as FormRuleOp })}
                    >
                      <SelectTrigger
                        aria-label="Condition"
                        className="bg-background"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ops.map((op) => (
                          <SelectItem key={op} value={op}>
                            {field?.type === "checkbox"
                              ? op === "filled"
                                ? "is ticked"
                                : "isn't ticked"
                              : formRuleOpLabels[op]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {formRuleOpTakesValue(condition.op) &&
                      (field?.options?.length ? (
                        <Select
                          value={condition.value ?? ""}
                          onValueChange={(value) => set({ value })}
                        >
                          <SelectTrigger
                            aria-label="Answer"
                            className="min-w-0 bg-background"
                          >
                            <SelectValue placeholder="Choose" />
                          </SelectTrigger>
                          <SelectContent>
                            {field.options.map((option) => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {option.label || option.value}
                              </SelectItem>
                            ))}
                            {field.other && (
                              <SelectItem value={formOtherValue}>
                                {formOtherLabel(field)}
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          aria-label="Answer"
                          className="bg-background"
                          value={condition.value ?? ""}
                          maxLength={200}
                          inputMode={
                            condition.op === "gt" || condition.op === "lt"
                              ? "decimal"
                              : undefined
                          }
                          placeholder="Value"
                          onChange={(event) =>
                            set({ value: event.target.value })
                          }
                        />
                      ))}
                  </div>
                  {problem && (
                    <span className="text-destructive">{problem.message}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {rule.conditions.length < formLimits.conditions && (
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => {
                const first = usable.at(-1);
                if (!first) return;
                onChange({
                  ...rule,
                  conditions: [
                    ...rule.conditions,
                    {
                      field: first.id,
                      op: first.options?.length ? "equals" : "filled",
                      value: first.options?.[0]?.value,
                    },
                  ],
                });
              }}
            >
              <Plus />
              Add a condition
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function ProblemNote({ problems }: { problems: Problem[] }) {
  if (!problems.length) return null;
  return (
    <div className="mx-0 mt-2.5 grid gap-1 rounded-md bg-(--fr-warning)/10 px-2.5 py-2 text-(--fr-warning)">
      {problems.map((problem) => (
        <span
          key={`${problem.path}-${problem.message}`}
          className="flex gap-1.5"
        >
          <TriangleAlert
            className="mt-px size-3.5 flex-none"
            aria-hidden="true"
          />
          {problem.message}
        </span>
      ))}
    </div>
  );
}

const scoreHints = {
  nps: "Results show its NPS: promoters (9–10) minus detractors (0–6).",
  csat: "Results show the share who chose 4 or 5, and the average.",
  pmf: 'Results show the share who chose the "very disappointed" option.',
  thumbs: "Results show the share of thumbs up, page by page.",
  choices: "Results show how often each option was picked.",
} as const;

/**
 * Whether its answer goes on the visitor's audience record (PRD 95, part B),
 * named by its key: the starters' "Which best describes you?" and "How did
 * you hear about us?" come with it on.
 */
function AudienceSection({
  answersOnly,
  field,
  onChange,
}: {
  answersOnly: boolean;
  field: FormField;
  onChange: (change: Partial<FormField>) => void;
}) {
  const id = useId();
  const on = formAudienceProperty(field) !== null;
  return (
    <PanelSection title="Audience">
      <PropertyRow label="Remember" htmlFor={`${id}-audience`}>
        <Switch
          id={`${id}-audience`}
          checked={on}
          onCheckedChange={(checked) => onChange({ audience: checked })}
        />
      </PropertyRow>
      <p className="pl-2.5 text-(--fr-text-muted) leading-[1.5]">
        {answersOnly
          ? "This form keeps only its answers, so nothing is saved to anyone's record."
          : on
            ? `Saved as “${field.key}” on the visitor's record, shown beside their subscriber details in Audience. A newer answer replaces it.`
            : "Kept with the answers only."}
      </p>
    </PanelSection>
  );
}

/** What its answers add up to in Results (PRD 95). */
function ScoreSection({
  field,
  onChange,
}: {
  field: FormField;
  onChange: (change: Partial<FormField>) => void;
}) {
  const options = formScoreOptions(field);
  const auto = options[0];
  const value =
    field.score === "off"
      ? "off"
      : field.score && options.includes(field.score)
        ? field.score
        : "auto";
  const shown = formFieldScore(field);
  return (
    <PanelSection title="Results">
      <PropertyRow label="Score">
        <Select
          value={value}
          onValueChange={(next) =>
            onChange({
              score: next === "auto" ? undefined : (next as FormField["score"]),
            })
          }
        >
          <SelectTrigger aria-label="Score">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">
              Auto{auto ? ` (${formScoreTypeLabels[auto]})` : ""}
            </SelectItem>
            {options.map((type) => (
              <SelectItem key={type} value={type}>
                {formScoreTypeLabels[type]}
              </SelectItem>
            ))}
            <SelectItem value="off">Off</SelectItem>
          </SelectContent>
        </Select>
      </PropertyRow>
      <p className="pl-2.5 text-(--fr-text-muted) leading-[1.5]">
        {shown ? scoreHints[shown] : "Results show no score for it."}
        {shown === "choices" &&
          formAsksWhereFrom(field) &&
          " Each sits beside where Analytics saw those visits come from."}
      </p>
    </PanelSection>
  );
}

export function FieldInspector({
  definition,
  field,
  problems,
  keyFollowsLabel,
  onChange,
  onDuplicate,
  onDelete,
  onNudge,
}: {
  definition: FormDefinition;
  field: FormField;
  problems: Problem[];
  /** True until the form is first published: the key tracks the label. */
  keyFollowsLabel: boolean;
  onChange: (field: FormField) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onNudge: (direction: -1 | 1) => void;
}) {
  const id = useId();
  const info = formFieldTypeInfo[field.type];
  const Icon = fieldIcons[field.type];
  const content = isContentField(field.type);
  const hidden = field.type === "hidden";
  const textual = ["text", "email", "phone", "url", "textarea"].includes(
    field.type,
  );
  const family = families.find((group) => group.includes(field.type));
  const otherKeys = formFields(definition)
    .filter((item) => item.id !== field.id)
    .map((item) => item.key);
  const [keyDraft, setKeyDraft] = useState<string | null>(null);
  const keyError = keyDraft !== null ? keyProblem(keyDraft, otherKeys) : null;
  const problemAt = (path: string) =>
    problems.find((problem) => problem.path === path)?.message;
  const set = (change: Partial<FormField>) => onChange({ ...field, ...change });
  const setLabel = (label: string) => {
    const derived = formFieldKey(field.label, otherKeys);
    // Until the form is live, a key made from the label follows it.
    const follow =
      keyFollowsLabel && !content && (field.key === derived || !field.label);
    set({
      label,
      ...(follow ? { key: formFieldKey(label || field.type, otherKeys) } : {}),
    });
  };
  const above = fieldsAbove(definition, field.id);
  return (
    <div className="grid pb-6">
      <div className="flex h-12.75 shrink-0 items-center gap-2 pl-1">
        <span className="grid size-6 place-content-center rounded-md bg-(--fr-input)">
          <Icon
            className="size-3.5 text-(--fr-text-muted)"
            aria-hidden="true"
          />
        </span>
        <h2 className="flex-1 truncate font-[550] text-[12px] text-foreground">
          {info.label}
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Move up"
          onClick={() => onNudge(-1)}
        >
          <ArrowUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Move down"
          onClick={() => onNudge(1)}
        >
          <ArrowDown />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Field actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem onSelect={onDuplicate}>
              <Copy />
              Duplicate
              <span className="ml-auto text-(--fr-text-muted)">⌘D</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 />
              Delete
              <span className="ml-auto opacity-70">⌫</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ProblemNote
        problems={problems.filter(
          (problem) => !problem.path?.startsWith("showIf"),
        )}
      />

      <PanelSection title={content ? "Text" : "Question"}>
        {family && family.length > 1 && (
          <PropertyRow label="Type">
            <Select
              value={field.type}
              onValueChange={(type) =>
                set({
                  type: type as FormFieldType,
                  ...(formFieldTypeInfo[type as FormFieldType].choices &&
                  !field.options?.length
                    ? {
                        options: [
                          { label: "Option one", value: "option-one" },
                          { label: "Option two", value: "option-two" },
                        ],
                      }
                    : {}),
                })
              }
            >
              <SelectTrigger aria-label="Type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {family.map((type) => (
                  <SelectItem key={type} value={type}>
                    {formFieldTypeInfo[type].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </PropertyRow>
        )}
        <Stack
          label={content ? "Text" : hidden ? "Name" : "Label"}
          htmlFor={`${id}-label`}
          error={problemAt("label")}
        >
          {field.type === "paragraph" ? (
            <ShortTextField
              id={`${id}-label`}
              kind="form-paragraph"
              label="Text"
              value={field.label}
              format={field.format}
              limit={formLimits.label}
              onChange={(label, format) => set({ label, format })}
            />
          ) : field.type === "checkbox" ? (
            <Textarea
              id={`${id}-label`}
              data-autofocus
              rows={3}
              value={field.label}
              maxLength={formLimits.label}
              onChange={(event) => setLabel(event.target.value)}
            />
          ) : (
            <Input
              id={`${id}-label`}
              data-autofocus
              value={field.label}
              maxLength={formLimits.label}
              onChange={(event) => setLabel(event.target.value)}
            />
          )}
        </Stack>
        {(textual || field.type === "number" || field.type === "select") && (
          <Stack label="Placeholder" htmlFor={`${id}-placeholder`}>
            <Input
              id={`${id}-placeholder`}
              value={field.placeholder ?? ""}
              maxLength={200}
              placeholder={field.type === "select" ? "Choose…" : "None"}
              onChange={(event) =>
                set({ placeholder: event.target.value || undefined })
              }
            />
          </Stack>
        )}
        {!content && !hidden && (
          <Stack label="Help text" htmlFor={`${id}-help`}>
            <Input
              id={`${id}-help`}
              value={field.help ?? ""}
              maxLength={formLimits.help}
              placeholder="Shown under the field"
              onChange={(event) =>
                set({ help: event.target.value || undefined })
              }
            />
          </Stack>
        )}
        {!content && !hidden && (
          <PropertyRow label="Required" htmlFor={`${id}-required`}>
            <Switch
              id={`${id}-required`}
              checked={Boolean(field.required)}
              onCheckedChange={(required) =>
                set({ required: required || undefined })
              }
            />
          </PropertyRow>
        )}
        {!content && !hidden && field.type !== "checkbox" && (
          <PropertyRow label="Width">
            <Segmented
              type="single"
              aria-label="Width"
              value={field.width ?? "full"}
              onValueChange={(width) =>
                width && set({ width: width === "half" ? "half" : undefined })
              }
            >
              <SegmentedItem value="full">Full</SegmentedItem>
              <SegmentedItem value="half">Half</SegmentedItem>
            </Segmented>
          </PropertyRow>
        )}
        {!content && !hidden && field.type !== "checkbox" && (
          <p className="pl-2.5 text-(--fr-text-muted) leading-[1.5]">
            Fields sit directly in a step, not in columns or rows. Two Half
            fields next to each other share a row.
          </p>
        )}
      </PanelSection>

      {info.choices && (
        <PanelSection title="Options">
          <OptionsEditor
            options={field.options ?? []}
            onChange={(options) => set({ options })}
            error={problemAt("options")}
          />
          {(field.type === "radio" || field.type === "checkboxes") && (
            <>
              <PropertyRow label="Other, with a box" htmlFor={`${id}-other`}>
                <Switch
                  id={`${id}-other`}
                  checked={Boolean(field.other)}
                  onCheckedChange={(other) =>
                    set({
                      other: other || undefined,
                      otherLabel: other ? field.otherLabel : undefined,
                    })
                  }
                />
              </PropertyRow>
              {field.other && (
                <>
                  <Stack label="Other's label" htmlFor={`${id}-other-label`}>
                    <Input
                      id={`${id}-other-label`}
                      value={field.otherLabel ?? ""}
                      maxLength={60}
                      placeholder="Other"
                      onChange={(event) =>
                        set({ otherLabel: event.target.value || undefined })
                      }
                    />
                  </Stack>
                  <p className="pl-2.5 text-(--fr-text-muted) leading-[1.5]">
                    Picking it shows a box to say more. Answers read "Other:"
                    and what they typed.
                  </p>
                </>
              )}
            </>
          )}
          {field.type === "checkboxes" && (
            <>
              <PropertyRow label="Pick at least">
                <NumberInput
                  label="Pick at least"
                  value={field.min}
                  min={0}
                  onChange={(min) => set({ min })}
                />
              </PropertyRow>
              <PropertyRow label="Pick at most">
                <NumberInput
                  label="Pick at most"
                  value={field.max}
                  min={1}
                  onChange={(max) => set({ max })}
                />
              </PropertyRow>
            </>
          )}
        </PanelSection>
      )}

      {field.type === "rating" && (
        <PanelSection title="Scale">
          <PropertyRow label="Style">
            <Select
              value={ratingStyle(field)}
              onValueChange={(value) => {
                const style = value as FormField["style"];
                // Faces are 1–5 and thumbs down or up whatever the range;
                // stars count 1 to 5.
                const fixed =
                  style === "faces" ||
                  style === "thumbs" ||
                  (style === "stars" &&
                    ((field.min ?? 1) !== 1 || (field.max ?? 5) > 5));
                set({
                  style,
                  ...(fixed ? { min: undefined, max: undefined } : {}),
                });
              }}
            >
              <SelectTrigger aria-label="Style">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {formRatingStyles.map((style) => (
                  <SelectItem key={style} value={style}>
                    {formRatingStyleLabels[style]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </PropertyRow>
          {ratingStyle(field) === "numbers" && (
            <PropertyRow label="Range">
              <Select
                value={`${field.min ?? 1}-${field.max ?? 5}`}
                onValueChange={(value) => {
                  const [min, max] = value.split("-").map(Number);
                  set({
                    style: "numbers",
                    min: min === 1 && max === 5 ? undefined : min,
                    max: min === 1 && max === 5 ? undefined : max,
                  });
                }}
              >
                <SelectTrigger aria-label="Range">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1-5">1–5</SelectItem>
                  <SelectItem value="1-10">1–10</SelectItem>
                  <SelectItem value="0-10">0–10 (NPS)</SelectItem>
                </SelectContent>
              </Select>
            </PropertyRow>
          )}
          <Stack
            label={
              ratingStyle(field) === "thumbs" ? "Thumbs down words" : "Low end"
            }
            htmlFor={`${id}-low`}
          >
            <Input
              id={`${id}-low`}
              value={field.lowLabel ?? ""}
              maxLength={60}
              placeholder={
                ratingStyle(field) === "thumbs"
                  ? "None, just the thumb"
                  : "Not likely"
              }
              onChange={(event) =>
                set({ lowLabel: event.target.value || undefined })
              }
            />
          </Stack>
          <Stack
            label={
              ratingStyle(field) === "thumbs" ? "Thumbs up words" : "High end"
            }
            htmlFor={`${id}-high`}
          >
            <Input
              id={`${id}-high`}
              value={field.highLabel ?? ""}
              maxLength={60}
              placeholder={
                ratingStyle(field) === "thumbs"
                  ? "None, just the thumb"
                  : "Very likely"
              }
              onChange={(event) =>
                set({ highLabel: event.target.value || undefined })
              }
            />
          </Stack>
        </PanelSection>
      )}

      {formScoreOptions(field).length > 0 && (
        <ScoreSection field={field} onChange={set} />
      )}

      {formAudienceFieldTypes.includes(field.type) && (
        <AudienceSection
          answersOnly={formKeepsAnswersOnly(definition.settings)}
          field={field}
          onChange={set}
        />
      )}

      {field.type === "file" && (
        <PanelSection title="Files">
          {formFileKinds.map((kind) => {
            const kinds = formFileRules(field).kinds;
            const on = kinds.includes(kind);
            return (
              <PropertyRow
                key={kind}
                label={formFileKindInfo[kind].label}
                htmlFor={`${id}-kind-${kind}`}
              >
                <Switch
                  id={`${id}-kind-${kind}`}
                  checked={on}
                  // One kind always stays allowed.
                  disabled={on && kinds.length === 1}
                  onCheckedChange={(checked) => {
                    const next = formFileKinds.filter((each) =>
                      each === kind ? checked : kinds.includes(each),
                    );
                    set({
                      accept:
                        next.length === formFileKinds.length ? undefined : next,
                    });
                  }}
                />
              </PropertyRow>
            );
          })}
          <PropertyRow label="Largest file (MB)">
            <NumberInput
              label="Largest file in MB"
              value={field.maxSize}
              min={1}
              max={formLimits.fileMb}
              placeholder={String(formLimits.defaultFileMb)}
              onChange={(maxSize) => set({ maxSize })}
            />
          </PropertyRow>
          <PropertyRow label="Number of files">
            <NumberInput
              label="Number of files"
              value={field.max}
              min={1}
              max={formLimits.files}
              placeholder="1"
              onChange={(max) => set({ max })}
            />
          </PropertyRow>
          {(problemAt("maxSize") || problemAt("max")) && (
            <span className="pl-2.5 text-destructive">
              {problemAt("maxSize") ?? problemAt("max")}
            </span>
          )}
          <p className="pl-2.5 text-(--fr-text-muted) leading-[1.5]">
            Visitors see: {formFileHint(field)} Files stay private: only admins
            can open them, from the inbox.
          </p>
        </PanelSection>
      )}

      {field.type === "number" && (
        <PanelSection title="Limits">
          <PropertyRow label="Lowest">
            <NumberInput
              label="Lowest"
              value={field.min}
              onChange={(min) => set({ min })}
            />
          </PropertyRow>
          <PropertyRow label="Highest">
            <NumberInput
              label="Highest"
              value={field.max}
              onChange={(max) => set({ max })}
            />
          </PropertyRow>
          {problemAt("min") && (
            <span className="pl-2.5 text-destructive">{problemAt("min")}</span>
          )}
        </PanelSection>
      )}

      {hidden && (
        <PanelSection title="Value">
          <Stack
            label="From the address"
            htmlFor={`${id}-param`}
            hint={
              field.param
                ? `A link ending ?${field.param}=spring-sale fills in “spring-sale”.`
                : "Leave empty to always use the fixed value."
            }
            error={problemAt("param")}
          >
            <Input
              id={`${id}-param`}
              className="font-mono"
              value={field.param ?? ""}
              maxLength={40}
              placeholder="source"
              onChange={(event) =>
                set({
                  param:
                    event.target.value.replace(/[^a-zA-Z0-9_-]/g, "") ||
                    undefined,
                })
              }
            />
          </Stack>
          <Stack
            label="Fixed value"
            htmlFor={`${id}-default`}
            hint="Used when the address doesn't have one."
          >
            <Input
              id={`${id}-default`}
              value={field.default ?? ""}
              maxLength={formLimits.shortText}
              onChange={(event) =>
                set({ default: event.target.value || undefined })
              }
            />
          </Stack>
        </PanelSection>
      )}

      {textual && field.type !== "email" && (
        <PanelSection title="Validation">
          <PropertyRow label="Shortest">
            <NumberInput
              label="Shortest answer"
              value={field.minLength}
              min={0}
              placeholder="Any"
              onChange={(minLength) => set({ minLength })}
            />
          </PropertyRow>
          <PropertyRow label="Longest">
            <NumberInput
              label="Longest answer"
              value={field.maxLength}
              min={1}
              max={formLimits.longText}
              placeholder={String(
                field.type === "textarea"
                  ? formLimits.longText
                  : formLimits.shortText,
              )}
              onChange={(maxLength) => set({ maxLength })}
            />
          </PropertyRow>
          {field.type === "text" && (
            <>
              <Stack
                label="Pattern"
                htmlFor={`${id}-pattern`}
                hint="A regular expression the answer must match."
                error={problemAt("pattern.regex")}
              >
                <Input
                  id={`${id}-pattern`}
                  className="font-mono"
                  value={field.pattern?.regex ?? ""}
                  maxLength={200}
                  placeholder="^[A-Z]{2}\d{4}$"
                  onChange={(event) =>
                    set({
                      pattern: event.target.value
                        ? {
                            regex: event.target.value,
                            message:
                              field.pattern?.message ?? "Check the format",
                          }
                        : undefined,
                    })
                  }
                />
              </Stack>
              {field.pattern && (
                <Stack
                  label="When it doesn't match"
                  htmlFor={`${id}-pattern-message`}
                >
                  <Input
                    id={`${id}-pattern-message`}
                    value={field.pattern.message}
                    maxLength={200}
                    onChange={(event) =>
                      set({
                        pattern: {
                          regex: field.pattern?.regex ?? "",
                          message: event.target.value,
                        },
                      })
                    }
                  />
                </Stack>
              )}
            </>
          )}
        </PanelSection>
      )}

      {!content && (
        <PanelSection title="Answer key">
          <Stack
            label="Key"
            htmlFor={`${id}-key`}
            hint={
              !keyFollowsLabel
                ? "Names the answer in the inbox, exports and webhooks. Changing it starts a new column."
                : field.key === formFieldKey(field.label, otherKeys)
                  ? "Names the answer in the inbox, exports and webhooks. Follows the label until the form is published."
                  : "Names the answer in the inbox, exports and webhooks."
            }
            error={keyError ?? problemAt("key")}
          >
            <Input
              id={`${id}-key`}
              className="font-mono"
              value={keyDraft ?? field.key}
              maxLength={40}
              onChange={(event) => {
                const next = event.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9_]/g, "_");
                setKeyDraft(next);
                if (!keyProblem(next, otherKeys)) set({ key: next });
              }}
              onBlur={() => setKeyDraft(null)}
            />
          </Stack>
        </PanelSection>
      )}

      <PanelSection title="Logic">
        <RuleEditor
          what="field"
          rule={field.showIf}
          onChange={(showIf) => set({ showIf })}
          candidates={above}
          problems={problems.filter((problem) =>
            problem.path?.startsWith("showIf"),
          )}
        />
      </PanelSection>
    </div>
  );
}

function keyProblem(key: string, taken: string[]) {
  const parsed = formFieldKeySchema.safeParse(key);
  if (!parsed.success)
    return (
      parsed.error.issues[0]?.message ?? "Use lowercase letters, numbers and _"
    );
  if (taken.includes(key)) return "Another field uses this key";
  return null;
}

export function StepInspector({
  definition,
  step,
  index,
  problems,
  onChange,
  onDelete,
  onMove,
}: {
  definition: FormDefinition;
  step: FormStep;
  index: number;
  problems: Problem[];
  onChange: (step: FormStep) => void;
  onDelete: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const id = useId();
  const count = definition.steps.length;
  return (
    <div className="grid pb-6">
      <div className="flex h-12.75 shrink-0 items-center gap-2 pl-1">
        <span className="grid size-6 place-content-center rounded-md bg-(--fr-input) font-[550] text-(--fr-text-muted) text-[11px] tabular-nums">
          {index + 1}
        </span>
        <h2 className="flex-1 truncate font-[550] text-[12px] text-foreground">
          Step {index + 1} of {count}
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Move step earlier"
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          <ArrowUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Move step later"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          <ArrowDown />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Delete step"
          disabled={count === 1}
          title={count === 1 ? "A form needs one step" : undefined}
          onClick={onDelete}
        >
          <Trash2 />
        </Button>
      </div>
      <ProblemNote
        problems={problems.filter(
          (problem) => !problem.path?.startsWith("showIf"),
        )}
      />
      <PanelSection title="Step">
        <Stack
          label="Title"
          htmlFor={`${id}-title`}
          hint={
            count > 1
              ? "Shown in the progress bar."
              : "Shown once the form has more than one step."
          }
        >
          <Input
            id={`${id}-title`}
            data-autofocus
            value={step.title ?? ""}
            maxLength={formLimits.label}
            placeholder={`Step ${index + 1}`}
            onChange={(event) =>
              onChange({ ...step, title: event.target.value || undefined })
            }
          />
        </Stack>
        <Stack label="Intro" htmlFor={`${id}-description`}>
          <ShortTextField
            id={`${id}-description`}
            kind="form-step-intro"
            label="Intro"
            value={step.description ?? ""}
            format={step.descriptionFormat}
            limit={formLimits.help}
            placeholder="A line above this step's questions"
            onChange={(description, descriptionFormat) =>
              onChange({
                ...step,
                description: description || undefined,
                descriptionFormat: description ? descriptionFormat : undefined,
              })
            }
          />
        </Stack>
      </PanelSection>
      {index > 0 && (
        <PanelSection title="Logic">
          <RuleEditor
            what="step"
            rule={step.showIf}
            onChange={(showIf) => onChange({ ...step, showIf })}
            candidates={fieldsAbove(definition, step.id)}
            problems={problems.filter((problem) =>
              problem.path?.startsWith("showIf"),
            )}
          />
        </PanelSection>
      )}
    </div>
  );
}
