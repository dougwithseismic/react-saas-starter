/*
 * An experiment's goal as registered events (PRD 32, 158): one to five steps,
 * each an event from the registry picked via searchable Combobox, narrowed by
 * page, link, form or overlay where the event allows it, counted when any or
 * all of them happen.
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
  goalNames,
} from "@repo/contracts";
import {
  Button,
  Combobox,
  type ComboboxOption,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useMemo } from "react";
import { overlaysOptions } from "../admin/queries";
import { formsOptions, useFormNames } from "../forms/api";

const ANY_FILTER = "__any__";

const goalEvents = (
  Object.keys(analyticsEvents) as AnalyticsEventName[]
).filter((name) => analyticsEvents[name].goal);

const goalEventOptions: ComboboxOption[] = (
  Object.keys(analyticsCategories) as AnalyticsCategory[]
).flatMap((category) => {
  const group = analyticsCategories[category];
  return goalEvents
    .filter((name) => analyticsEvents[name].category === category)
    .map((name) => ({
      value: name,
      label: analyticsEvents[name].label,
      description: name,
      group,
      keywords: [analyticsEvents[name].description, name, category],
    }));
});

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
    if (field === "overlay" && !step.filter.value)
      return "Choose which overlay counts, or count any overlay.";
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
  return (
    <div className="grid gap-2 rounded-(--fr-radius) bg-(--fr-input) p-2.5">
      <div className="flex items-center gap-2">
        <Combobox
          ariaLabel={`Event ${index + 1}`}
          options={goalEventOptions}
          value={step.name}
          disabled={disabled}
          searchPlaceholder="Search events…"
          emptyText="No matching events."
          className="[&_button[role=combobox]]:bg-background"
          onValueChange={(value) => {
            if (value) onChange(stepFor(value as AnalyticsEventName));
          }}
        />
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
      {field === "overlay" && (
        <OverlayFilter step={step} onChange={onChange} disabled={disabled} />
      )}
      {(field === "path" || field === "href") && (
        <div className="grid grid-cols-[auto_1fr] items-center gap-2">
          <Select
            value={step.filter ? step.filter.op : "any"}
            disabled={disabled}
            onValueChange={(op) => {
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
            <SelectTrigger
              aria-label={field === "path" ? "Which pages" : "Which links"}
              className="w-auto min-w-36 bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">
                {field === "path" ? "Any page" : "Any link"}
              </SelectItem>
              <SelectItem value="equals">
                {field === "path" ? "Page is" : "Link goes to"}
              </SelectItem>
              <SelectItem value="starts_with">
                {field === "path" ? "Page starts with" : "Link starts with"}
              </SelectItem>
            </SelectContent>
          </Select>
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

/** One of a list by id, or any: which form or overlay a step counts. */
function PickFilter({
  step,
  onChange,
  disabled,
  label,
  any,
  gone,
  items,
  pending,
}: {
  step: GoalStep;
  onChange: (step: GoalStep) => void;
  disabled?: boolean;
  label: string;
  any: string;
  gone: string;
  items: { id: string; name: string }[];
  pending: boolean;
}) {
  const value = step.filter?.value ?? "";
  return (
    <Select
      value={value || ANY_FILTER}
      disabled={disabled || pending}
      onValueChange={(next) =>
        onChange(
          next !== ANY_FILTER
            ? {
                name: step.name,
                filter: { op: "equals", value: next },
              }
            : { name: step.name },
        )
      }
    >
      <SelectTrigger aria-label={label} className="bg-background">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY_FILTER}>{any}</SelectItem>
        {value && !items.some((item) => item.id === value) && !pending && (
          <SelectItem value={value}>{gone}</SelectItem>
        )}
        {items.map((item) => (
          <SelectItem key={item.id} value={item.id}>
            {item.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type FilterProps = {
  step: GoalStep;
  onChange: (step: GoalStep) => void;
  disabled?: boolean;
};

/** Which form a form event counts for: any, or one from Admin → Forms. */
function FormFilter(props: FilterProps) {
  const forms = useQuery(formsOptions);
  return (
    <PickFilter
      {...props}
      label="Which form"
      any="Any form"
      gone="A deleted form"
      items={forms.data?.forms ?? []}
      pending={forms.isPending}
    />
  );
}

/** Which overlay an overlay event counts for (PRD 79, part C). */
function OverlayFilter(props: FilterProps) {
  const overlays = useQuery(overlaysOptions);
  const items = useMemo(
    () =>
      (overlays.data?.overlays ?? []).map((overlay) => ({
        id: overlay.id,
        name: overlay.title,
      })),
    [overlays.data],
  );
  return (
    <PickFilter
      {...props}
      label="Which overlay"
      any="Any overlay"
      gone="A deleted overlay"
      items={items}
      pending={overlays.isPending}
    />
  );
}

/** The names a goal's sentence needs: its forms' and overlays'. */
export function useGoalNames(goal: EventExperimentGoal, enabled = true) {
  const forms = useFormNames(enabled && goalNames(goal, "form"));
  const overlays = useQuery({
    ...overlaysOptions,
    enabled: enabled && goalNames(goal, "overlay"),
  });
  return useMemo(
    () => ({
      ...forms,
      ...Object.fromEntries(
        (overlays.data?.overlays ?? []).map((overlay) => [
          overlay.id,
          overlay.title,
        ]),
      ),
    }),
    [forms, overlays.data],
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
  const names = useGoalNames(goal);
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
          `Counts a visitor who, after seeing the test: ${describeGoal(goal, names)}.`}
      </span>
    </div>
  );
}
