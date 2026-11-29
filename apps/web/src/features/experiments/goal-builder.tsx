/*
 * An experiment's goal as registered events (PRD 32): one to five steps,
 * each an event from the registry, narrowed by page or link address where
 * the event allows it, counted when any or all of them happen.
 */
import {
  type AnalyticsCategory,
  type AnalyticsEventName,
  analyticsCategories,
  analyticsEventDefinition,
  analyticsEvents,
  analyticsLimits,
  describeGoal,
  type EventExperimentGoal,
  type GoalStep,
  goalNamesForms,
} from "@repo/contracts";
import { Button, Input, Segmented, SegmentedItem } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { formsOptions, useFormNames } from "../forms/api";

const selectClass =
  "h-7.5 w-full min-w-0 rounded-md border border-transparent bg-input px-[5px] text-(--fr-input-text) outline-none focus:border-(--fr-input-border-active) disabled:opacity-60";

const goalEvents = (
  Object.keys(analyticsEvents) as AnalyticsEventName[]
).filter((name) => analyticsEvents[name].goal);

/** A new step for an event, with a starting filter where it takes one. */
function stepFor(name: AnalyticsEventName): GoalStep {
  const field = analyticsEventDefinition(name)?.goalFilter;
  if (field === "path")
    return { name, filter: { op: "equals", value: "/pricing" } };
  if (field === "href")
    return { name, filter: { op: "starts_with", value: "/sign-up" } };
  return { name };
}

/** Why a goal can't be saved yet, or null when it can. */
export function goalProblem(goal: EventExperimentGoal) {
  for (const step of goal.events) {
    const field = analyticsEventDefinition(step.name)?.goalFilter;
    // Every visitor views a page right after seeing the test.
    if (step.name === "page_viewed" && !step.filter)
      return "Choose which page counts: any page view would convert everyone.";
    if (!step.filter) continue;
    if (field === "form" && !step.filter.value)
      return "Choose which form counts, or count any form.";
    if (!step.filter.value.trim())
      return "Give each page or link a value, or remove its filter.";
    if (field === "path" && !step.filter.value.startsWith("/"))
      return "A page address starts with /, like /pricing.";
  }
  return null;
}

function StepRow({
  step,
  index,
  onChange,
  onRemove,
  disabled,
}: {
  step: GoalStep;
  index: number;
  onChange: (step: GoalStep) => void;
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const definition = analyticsEventDefinition(step.name);
  const field = definition?.goalFilter;
  const categories = Object.keys(analyticsCategories) as AnalyticsCategory[];
  return (
    <div className="grid gap-2 rounded-(--fr-radius) bg-(--fr-input) p-2.5">
      <div className="flex items-center gap-2">
        <select
          aria-label={`Event ${index + 1}`}
          className={`${selectClass} bg-background`}
          value={step.name}
          disabled={disabled}
          onChange={(event) =>
            onChange(stepFor(event.target.value as AnalyticsEventName))
          }
        >
          {categories.map((category) => {
            const names = goalEvents.filter(
              (name) => analyticsEvents[name].category === category,
            );
            if (!names.length) return null;
            return (
              <optgroup key={category} label={analyticsCategories[category]}>
                {names.map((name) => (
                  <option key={name} value={name}>
                    {analyticsEvents[name].label}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        {onRemove && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove event ${index + 1}`}
            disabled={disabled}
            onClick={onRemove}
          >
            <X />
          </Button>
        )}
      </div>
      {definition && (
        <span className="text-(--fr-text-muted) leading-[1.5]">
          {definition.description}
        </span>
      )}
      {field === "form" && (
        <FormFilter step={step} onChange={onChange} disabled={disabled} />
      )}
      {(field === "path" || field === "href") && (
        <div className="grid grid-cols-[auto_1fr] items-center gap-2">
          <select
            aria-label={field === "path" ? "Which pages" : "Which links"}
            className={`${selectClass} w-auto bg-background`}
            value={step.filter ? step.filter.op : "any"}
            disabled={disabled}
            onChange={(event) => {
              const op = event.target.value;
              if (op === "any") return onChange({ name: step.name });
              onChange({
                name: step.name,
                filter: {
                  op: op as "equals" | "starts_with",
                  value:
                    step.filter?.value ??
                    (field === "path" ? "/pricing" : "/sign-up"),
                },
              });
            }}
          >
            <option value="any">
              {field === "path" ? "Any page" : "Any link"}
            </option>
            <option value="equals">
              {field === "path" ? "Page is" : "Link goes to"}
            </option>
            <option value="starts_with">
              {field === "path" ? "Page starts with" : "Link starts with"}
            </option>
          </select>
          {step.filter && (
            <Input
              aria-label={field === "path" ? "Page address" : "Link address"}
              className="bg-background"
              placeholder={
                field === "path" ? "/pricing" : "/sign-up or https://…"
              }
              value={step.filter.value}
              maxLength={analyticsLimits.text}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  name: step.name,
                  filter: {
                    op: step.filter?.op ?? "equals",
                    value: event.target.value,
                  },
                })
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Which form a form event counts for: any, or one from Admin → Forms. */
function FormFilter({
  step,
  onChange,
  disabled,
}: {
  step: GoalStep;
  onChange: (step: GoalStep) => void;
  disabled?: boolean;
}) {
  const forms = useQuery(formsOptions);
  const list = forms.data?.forms ?? [];
  const value = step.filter?.value ?? "";
  return (
    <select
      aria-label="Which form"
      className={`${selectClass} bg-background`}
      value={value}
      disabled={disabled || forms.isPending}
      onChange={(event) =>
        onChange(
          event.target.value
            ? {
                name: step.name,
                filter: { op: "equals", value: event.target.value },
              }
            : { name: step.name },
        )
      }
    >
      <option value="">Any form</option>
      {value && !list.some((form) => form.id === value) && !forms.isPending && (
        <option value={value}>A deleted form</option>
      )}
      {list.map((form) => (
        <option key={form.id} value={form.id}>
          {form.name}
        </option>
      ))}
    </select>
  );
}

export function GoalBuilder({
  goal,
  onChange,
  disabled,
}: {
  goal: EventExperimentGoal;
  onChange: (goal: EventExperimentGoal) => void;
  disabled?: boolean;
}) {
  const setStep = (index: number, step: GoalStep) =>
    onChange({
      ...goal,
      events: goal.events.map((item, at) => (at === index ? step : item)),
    });
  const problem = goalProblem(goal);
  const formNames = useFormNames(goalNamesForms(goal));
  return (
    <div className="grid gap-2.5">
      {goal.events.length > 1 && (
        <Segmented
          type="single"
          aria-label="Count a conversion when"
          value={goal.match}
          disabled={disabled}
          onValueChange={(match) =>
            match && onChange({ ...goal, match: match as "any" | "all" })
          }
        >
          <SegmentedItem value="any">Any of these happen</SegmentedItem>
          <SegmentedItem value="all">All of these happen</SegmentedItem>
        </Segmented>
      )}
      {goal.events.map((step, index) => (
        <StepRow
          // Steps have no id; their order is stable while editing.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          key={index}
          step={step}
          index={index}
          disabled={disabled}
          onChange={(next) => setStep(index, next)}
          onRemove={
            goal.events.length > 1
              ? () =>
                  onChange({
                    ...goal,
                    events: goal.events.filter((_, at) => at !== index),
                  })
              : undefined
          }
        />
      ))}
      {goal.events.length < analyticsLimits.goalSteps && (
        <Button
          variant="secondary"
          className="justify-self-start"
          disabled={disabled}
          onClick={() =>
            onChange({
              ...goal,
              events: [...goal.events, { name: "account.created" }],
            })
          }
        >
          <Plus />
          Add an event
        </Button>
      )}
      <span
        aria-live="polite"
        className={
          problem ? "text-destructive" : "text-muted-foreground leading-[1.6]"
        }
      >
        {problem ??
          `Counts a visitor who, after seeing the test: ${describeGoal(goal, formNames)}.`}
      </span>
    </div>
  );
}
