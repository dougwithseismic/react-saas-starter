/*
 * A condition's fields (PRD 123, part B), wherever one is checked: an
 * automation's conditions, a branch, and a segment's rules. Each place
 * offers the kinds it can check; the fields for each kind are the same.
 */
import {
  analyticsEvents,
  type FlowBranchCondition,
  type FlowBranchConditionType,
  type FlowOptions,
  flowConditionLabels,
  flowEventNames,
  segmentLimits,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  cn,
  Field,
  Input,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Select as UiSelect,
} from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import {
  type ChangeEvent,
  Children,
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useId,
  useState,
} from "react";

/** A field's problem by its key, or null. */
export type IssueAt = (key: string) => string | null;

/** What a condition's fields choose from; segments' editor has fewer. */
type ConditionOptions = Pick<FlowOptions, "plans" | "products" | "tags"> &
  Partial<Pick<FlowOptions, "courses" | "segments">>;

/** An email step a branch can ask about: its id, and "Step 1 (“Hi”)". */
export type EmailChoice = { id: string; name: string };

const emptyOptionSentinel = "__empty__";

type OptionEntry = {
  value: string;
  label: ReactNode;
  disabled?: boolean;
};

function collectOptions(children: ReactNode): OptionEntry[] {
  const result: OptionEntry[] = [];
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child)) continue;
    const element = child as ReactElement<{
      value?: string | number;
      disabled?: boolean;
      children?: ReactNode;
    }>;
    if (element.type === "option") {
      const raw =
        element.props.value !== undefined
          ? String(element.props.value)
          : String(element.props.children ?? "");
      result.push({
        value: raw === "" ? emptyOptionSentinel : raw,
        label: element.props.children,
        disabled: element.props.disabled,
      });
    } else if (element.props.children) {
      result.push(...collectOptions(element.props.children));
    }
  }
  return result;
}

export function Select({
  id,
  className,
  value,
  defaultValue,
  disabled,
  onChange,
  children,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: ComponentProps<"select">) {
  const options = collectOptions(children);
  const rawValue = value !== undefined ? String(value) : undefined;
  const rawDefault =
    defaultValue !== undefined ? String(defaultValue) : undefined;
  const mappedValue =
    rawValue === undefined
      ? undefined
      : rawValue === ""
        ? emptyOptionSentinel
        : rawValue;
  const mappedDefault =
    rawDefault === undefined
      ? undefined
      : rawDefault === ""
        ? emptyOptionSentinel
        : rawDefault;
  return (
    <UiSelect
      value={mappedValue}
      defaultValue={mappedDefault}
      disabled={disabled}
      onValueChange={(next) => {
        const real = next === emptyOptionSentinel ? "" : next;
        onChange?.({
          target: { value: real },
          currentTarget: { value: real },
        } as ChangeEvent<HTMLSelectElement>);
      }}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        className={cn("w-full min-w-0 max-w-full", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  );
}

/**
 * A whole number that's only passed on while it's in range, so clearing
 * the box to type another doesn't jump to the minimum.
 */
export function NumberInput({
  value,
  min,
  max,
  onValue,
  ...props
}: Omit<ComponentProps<"input">, "value" | "onChange" | "min" | "max"> & {
  value: number;
  min: number;
  max: number;
  onValue: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(String(value));
  }
  return (
    <Input
      {...props}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const number = Number(next);
        if (
          next.trim() !== "" &&
          Number.isInteger(number) &&
          number >= min &&
          number <= max
        ) {
          setShown(number);
          onValue(number);
        }
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

/** A fresh condition of a kind, keeping what carries over from the last. */
export function newCondition<T extends FlowBranchCondition>(
  type: T["type"],
  before?: FlowBranchCondition,
  choices: { segments?: { id: string }[]; emails?: EmailChoice[] } = {},
): T {
  return freshCondition(type, before, choices) as T;
}

function freshCondition(
  type: FlowBranchConditionType,
  before: FlowBranchCondition | undefined,
  choices: { segments?: { id: string }[]; emails?: EmailChoice[] },
): FlowBranchCondition {
  const tag =
    before && (before.type === "has_tag" || before.type === "lacks_tag")
      ? before.tag
      : "";
  const bought =
    before && (before.type === "bought" || before.type === "not_bought")
      ? before
      : { product: null, days: null };
  switch (type) {
    case "plan":
      return { type, plans: [] };
    case "has_tag":
    case "lacks_tag":
      return { type, tag };
    case "bought":
    case "not_bought":
      return { type, product: bought.product, days: bought.days };
    case "course_unfinished":
      return { type, courseId: null };
    case "in_segment":
      return { type, segmentId: choices.segments?.[0]?.id ?? "" };
    case "opened":
      return { type, stepId: choices.emails?.at(-1)?.id ?? "" };
    case "did":
      return { type, event: "onboarding_completed" };
    case "subscribed":
    case "payment_overdue":
      return { type };
  }
}

function Problem({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-[11px] text-destructive">
      {children}
    </p>
  );
}

/**
 * One condition: its kind, then what narrows it. `label` names it to
 * screen readers and on the kind's field ("Condition 2", "Rule 1").
 */
export function ConditionFields<T extends FlowBranchCondition>({
  condition,
  label,
  kindLabel = label,
  types,
  options,
  emails = [],
  tagList,
  issue,
  readOnly = false,
  onChange,
  onRemove,
}: {
  condition: T;
  label: string;
  /** The kind's field label, when it isn't `label`. */
  kindLabel?: string;
  types: readonly T["type"][];
  options: ConditionOptions;
  /** Email steps before it, for "opened". */
  emails?: EmailChoice[];
  tagList: string;
  issue: IssueAt;
  readOnly?: boolean;
  onChange: (condition: T) => void;
  onRemove?: () => void;
}) {
  const ids = { type: useId(), detail: useId(), days: useId() };
  const change = (next: FlowBranchCondition) => onChange(next as T);
  const segments = options.segments ?? [];
  return (
    <div className="grid gap-3">
      <div className="flex items-end gap-2">
        <Field label={kindLabel} htmlFor={ids.type} className="min-w-0 flex-1">
          <Select
            id={ids.type}
            value={condition.type}
            onChange={(event) =>
              onChange(
                newCondition<T>(event.target.value as T["type"], condition, {
                  segments,
                  emails,
                }),
              )
            }
          >
            {types.map((type) => (
              <option key={type} value={type}>
                {flowConditionLabels[type as FlowBranchConditionType]}
              </option>
            ))}
          </Select>
        </Field>
        {onRemove && !readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${label.toLowerCase()}`}
            onClick={onRemove}
          >
            <X />
          </Button>
        )}
      </div>
      {condition.type === "plan" && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-foreground">Plans</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {options.plans.map((plan) => (
              <CheckboxField
                key={plan.id}
                label={plan.name}
                checked={condition.plans.includes(plan.id)}
                onCheckedChange={(checked) =>
                  change({
                    ...condition,
                    plans: checked
                      ? [...condition.plans, plan.id]
                      : condition.plans.filter((id) => id !== plan.id),
                  })
                }
              />
            ))}
          </div>
          <Problem>{issue("plans")}</Problem>
        </fieldset>
      )}
      {(condition.type === "has_tag" || condition.type === "lacks_tag") && (
        <Field label="Tag" htmlFor={ids.detail} error={issue("tag")}>
          <Input
            id={ids.detail}
            list={tagList}
            value={condition.tag}
            maxLength={segmentLimits.tagMax}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              change({ ...condition, tag: event.target.value })
            }
          />
        </Field>
      )}
      {(condition.type === "bought" || condition.type === "not_bought") && (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <Field label="Product" htmlFor={ids.detail}>
            <Select
              id={ids.detail}
              value={condition.product ?? ""}
              onChange={(event) =>
                change({ ...condition, product: event.target.value || null })
              }
            >
              <option value="">Anything</option>
              {options.products.map((product) => (
                <option key={product.slug} value={product.slug}>
                  {product.title}
                </option>
              ))}
              {condition.product &&
                !options.products.some(
                  (product) => product.slug === condition.product,
                ) && (
                  <option value={condition.product}>{condition.product}</option>
                )}
            </Select>
          </Field>
          <Field
            label="In the last"
            htmlFor={ids.days}
            hint="Days. Empty for ever."
            error={issue("days")}
          >
            <DaysInput
              id={ids.days}
              value={condition.days}
              onValue={(days) => change({ ...condition, days })}
            />
          </Field>
        </div>
      )}
      {condition.type === "course_unfinished" && (
        <Field label="Course" htmlFor={ids.detail}>
          <Select
            id={ids.detail}
            value={condition.courseId ?? ""}
            onChange={(event) =>
              change({ ...condition, courseId: event.target.value || null })
            }
          >
            <option value="">The course that set it off</option>
            {(options.courses ?? []).map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {condition.type === "in_segment" && (
        <Field
          label="Segment"
          htmlFor={ids.detail}
          error={issue("segmentId")}
          hint={
            <>
              Its rules are read each time it's checked.{" "}
              <Link
                to="/admin/automations/segments"
                className="underline underline-offset-2"
              >
                {segments.length ? "Edit segments" : "Make a segment"}
              </Link>
            </>
          }
        >
          <Select
            id={ids.detail}
            value={condition.segmentId}
            onChange={(event) =>
              change({ ...condition, segmentId: event.target.value })
            }
          >
            {!condition.segmentId && <option value="">Pick a segment</option>}
            {segments.map((segment) => (
              <option key={segment.id} value={segment.id}>
                {segment.name}
              </option>
            ))}
            {condition.segmentId &&
              !segments.some(
                (segment) => segment.id === condition.segmentId,
              ) && (
                <option value={condition.segmentId}>
                  A segment that's gone
                </option>
              )}
          </Select>
        </Field>
      )}
      {condition.type === "did" && (
        <Field
          label="What they did"
          htmlFor={ids.detail}
          hint="Any time, as the product records it for their account. What the browser sends is recorded only while they allow analytics, and never for admins; finishing onboarding counts either way."
        >
          <Select
            id={ids.detail}
            value={condition.event}
            onChange={(event) =>
              change({
                ...condition,
                event: event.target.value as typeof condition.event,
              })
            }
          >
            {flowEventNames.map((name) => (
              <option key={name} value={name}>
                {analyticsEvents[name].label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {condition.type === "opened" && (
        <Field
          label="Email"
          htmlFor={ids.detail}
          error={issue("stepId")}
          hint="Their mail app loaded its pictures. Some open every email to protect privacy, so it's a hint, not proof."
        >
          <Select
            id={ids.detail}
            value={condition.stepId}
            onChange={(event) =>
              change({ ...condition, stepId: event.target.value })
            }
          >
            {!emails.some((email) => email.id === condition.stepId) && (
              <option value={condition.stepId}>
                {emails.length
                  ? "Pick an email before this branch"
                  : "Add an email before this branch"}
              </option>
            )}
            {emails.map((email) => (
              <option key={email.id} value={email.id}>
                {email.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </div>
  );
}

/** Days, or empty for no limit. */
function DaysInput({
  value,
  onValue,
  ...props
}: Omit<ComponentProps<"input">, "value" | "onChange"> & {
  value: number | null;
  onValue: (days: number | null) => void;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(value === null ? "" : String(value));
  }
  return (
    <Input
      {...props}
      type="number"
      inputMode="numeric"
      min={1}
      max={segmentLimits.boughtDays}
      placeholder="Ever"
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        if (next.trim() === "") {
          setShown(null);
          onValue(null);
          return;
        }
        const number = Number(next);
        if (
          Number.isInteger(number) &&
          number >= 1 &&
          number <= segmentLimits.boughtDays
        ) {
          setShown(number);
          onValue(number);
        }
      }}
      onBlur={() => setText(value === null ? "" : String(value))}
    />
  );
}
