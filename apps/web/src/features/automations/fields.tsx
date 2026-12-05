/*
 * An automation's parts as the editor shows them (PRD 123, part A): the
 * trigger, the conditions and the steps, each a card of plain fields in a
 * list, not a canvas. The editor holds the draft; these only change it.
 */
import {
  type FlowCondition,
  type FlowConditionType,
  type FlowOptions,
  type FlowStep,
  type FlowStepStats,
  type FlowStepType,
  type FlowTrigger,
  type FlowTriggerType,
  flowConditionLabels,
  flowLimits,
  flowStepLabels,
  flowTriggerLabels,
  flowTriggerTypes,
  formatAmount,
  type PaidPlanId,
  paidPlanIds,
  waitText,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  Field,
  Input,
  SettingsCard,
  Textarea,
} from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Plus, Send, Trash2, X } from "lucide-react";
import { type ComponentProps, type ReactNode, useId, useState } from "react";
import { planName, plural } from "./shared";

export type Issue = (path: (string | number)[]) => string | null;

/* Small pieces ------------------------------------------------------- */

/**
 * A whole number that's only passed on while it's in range, so clearing
 * the box to type another doesn't jump to the minimum.
 */
function NumberInput({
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

function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={`w-full min-w-0 max-w-full ${className ?? ""}`}
      {...props}
    />
  );
}

const paidPlans = (options: FlowOptions) =>
  paidPlanIds.map((id) => ({ id, name: planName(id, options) }));

/* The trigger -------------------------------------------------------- */

const triggerHints: Partial<Record<FlowTriggerType, string>> = {
  signed_up: "When they make an account.",
  subscribed: "When they confirm their newsletter subscription.",
  bought: "When a store order of theirs is paid.",
  plan_started: "When their organisation moves onto a paid plan.",
  plan_cancelled: "When their organisation's subscription ends.",
  event_attended:
    "When a community event they said they're going to has ended.",
  inactive: "No visit and no sign-in from them for this many days.",
};

function newTrigger(type: FlowTriggerType, before: FlowTrigger): FlowTrigger {
  switch (type) {
    case "bought":
      return { type, product: null };
    case "plan_started":
    case "plan_cancelled":
      return {
        type,
        plan:
          before.type === "plan_started" || before.type === "plan_cancelled"
            ? before.plan
            : null,
      };
    case "course_enrolled":
    case "course_finished":
      return {
        type,
        courseId:
          before.type === "course_enrolled" || before.type === "course_finished"
            ? before.courseId
            : null,
      };
    case "tag_added":
      return { type, tag: "" };
    case "inactive":
      return { type, days: 30 };
    default:
      return { type };
  }
}

export function TriggerCard({
  trigger,
  repeat,
  options,
  tagList,
  issue,
  onTrigger,
  onRepeat,
}: {
  trigger: FlowTrigger;
  repeat: boolean;
  options: FlowOptions;
  tagList: string;
  issue: Issue;
  onTrigger: (trigger: FlowTrigger) => void;
  onRepeat: (repeat: boolean) => void;
}) {
  const ids = { type: useId(), detail: useId() };
  return (
    <SettingsCard
      title="Trigger"
      description="What starts it for someone. Only things that happen after it's turned on count."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Starts when someone"
          htmlFor={ids.type}
          hint={triggerHints[trigger.type]}
        >
          <Select
            id={ids.type}
            value={trigger.type}
            onChange={(event) =>
              onTrigger(
                newTrigger(event.target.value as FlowTriggerType, trigger),
              )
            }
          >
            {flowTriggerTypes.map((type) => (
              <option key={type} value={type}>
                {flowTriggerLabels[type]}
              </option>
            ))}
          </Select>
        </Field>
        {trigger.type === "bought" && (
          <Field label="Product" htmlFor={ids.detail}>
            <Select
              id={ids.detail}
              value={trigger.product ?? ""}
              onChange={(event) =>
                onTrigger({ ...trigger, product: event.target.value || null })
              }
            >
              <option value="">Any product</option>
              {options.products.map((product) => (
                <option key={product.slug} value={product.slug}>
                  {product.title}
                </option>
              ))}
              {trigger.product &&
                !options.products.some(
                  (product) => product.slug === trigger.product,
                ) && <option value={trigger.product}>{trigger.product}</option>}
            </Select>
          </Field>
        )}
        {(trigger.type === "plan_started" ||
          trigger.type === "plan_cancelled") && (
          <Field label="Plan" htmlFor={ids.detail}>
            <Select
              id={ids.detail}
              value={trigger.plan ?? ""}
              onChange={(event) =>
                onTrigger({
                  ...trigger,
                  plan: (event.target.value || null) as PaidPlanId | null,
                })
              }
            >
              <option value="">Any paid plan</option>
              {paidPlans(options).map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {(trigger.type === "course_enrolled" ||
          trigger.type === "course_finished") && (
          <Field label="Course" htmlFor={ids.detail}>
            <Select
              id={ids.detail}
              value={trigger.courseId ?? ""}
              onChange={(event) =>
                onTrigger({ ...trigger, courseId: event.target.value || null })
              }
            >
              <option value="">Any course</option>
              {options.courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
              {trigger.courseId &&
                !options.courses.some(
                  (course) => course.id === trigger.courseId,
                ) && (
                  <option value={trigger.courseId}>A course that's gone</option>
                )}
            </Select>
          </Field>
        )}
        {trigger.type === "tag_added" && (
          <Field
            label="Tag"
            htmlFor={ids.detail}
            hint="Lower-case letters, numbers and dashes, like paid-customer."
            error={issue(["trigger", "tag"])}
          >
            <Input
              id={ids.detail}
              list={tagList}
              value={trigger.tag}
              maxLength={flowLimits.tagMax}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) =>
                onTrigger({ ...trigger, tag: event.target.value })
              }
            />
          </Field>
        )}
        {trigger.type === "inactive" && (
          <Field
            label="Days"
            htmlFor={ids.detail}
            hint={`${flowLimits.inactiveDays.min} to ${flowLimits.inactiveDays.max}.`}
            error={issue(["trigger", "days"])}
          >
            <NumberInput
              id={ids.detail}
              value={trigger.days}
              min={flowLimits.inactiveDays.min}
              max={flowLimits.inactiveDays.max}
              onValue={(days) => onTrigger({ ...trigger, days })}
            />
          </Field>
        )}
      </div>
      <CheckboxField
        label="Let someone go through it again each time it's set off"
        description="Otherwise each person goes through it once, however often it's set off."
        checked={repeat}
        onCheckedChange={(checked) => onRepeat(checked === true)}
      />
    </SettingsCard>
  );
}

/* Conditions --------------------------------------------------------- */

const conditionTypes = Object.keys(flowConditionLabels) as FlowConditionType[];

function newCondition(
  type: FlowConditionType,
  before?: FlowCondition,
): FlowCondition {
  const tag =
    before && (before.type === "has_tag" || before.type === "lacks_tag")
      ? before.tag
      : "";
  switch (type) {
    case "plan":
      return { type, plans: [] };
    case "has_tag":
    case "lacks_tag":
      return { type, tag };
    case "course_unfinished":
      return { type, courseId: null };
    default:
      return { type };
  }
}

function ConditionRow({
  condition,
  index,
  options,
  tagList,
  issue,
  onChange,
  onRemove,
}: {
  condition: FlowCondition;
  index: number;
  options: FlowOptions;
  tagList: string;
  issue: Issue;
  onChange: (condition: FlowCondition) => void;
  onRemove?: () => void;
}) {
  const ids = { type: useId(), detail: useId() };
  const n = index + 1;
  return (
    <li
      aria-label={`Condition ${n}`}
      className="grid gap-3 rounded-lg border border-(--fr-card-border) p-3"
    >
      <div className="flex items-end gap-2">
        <Field
          label={`Condition ${n}`}
          htmlFor={ids.type}
          className="min-w-0 flex-1"
        >
          <Select
            id={ids.type}
            value={condition.type}
            onChange={(event) =>
              onChange(
                newCondition(
                  event.target.value as FlowConditionType,
                  condition,
                ),
              )
            }
          >
            {conditionTypes.map((type) => (
              <option key={type} value={type}>
                {flowConditionLabels[type]}
              </option>
            ))}
          </Select>
        </Field>
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove condition ${n}`}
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
                  onChange({
                    ...condition,
                    plans: checked
                      ? [...condition.plans, plan.id]
                      : condition.plans.filter((id) => id !== plan.id),
                  })
                }
              />
            ))}
          </div>
          {issue(["conditions", index, "plans"]) && (
            <p role="alert" className="text-[11px] text-destructive">
              {issue(["conditions", index, "plans"])}
            </p>
          )}
        </fieldset>
      )}
      {(condition.type === "has_tag" || condition.type === "lacks_tag") && (
        <Field
          label="Tag"
          htmlFor={ids.detail}
          error={issue(["conditions", index, "tag"])}
        >
          <Input
            id={ids.detail}
            list={tagList}
            value={condition.tag}
            maxLength={flowLimits.tagMax}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              onChange({ ...condition, tag: event.target.value })
            }
          />
        </Field>
      )}
      {condition.type === "course_unfinished" && (
        <Field label="Course" htmlFor={ids.detail}>
          <Select
            id={ids.detail}
            value={condition.courseId ?? ""}
            onChange={(event) =>
              onChange({ ...condition, courseId: event.target.value || null })
            }
          >
            <option value="">The course that set it off</option>
            {options.courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </li>
  );
}

export function ConditionsCard({
  conditions,
  options,
  tagList,
  readOnly,
  issue,
  onChange,
}: {
  conditions: FlowCondition[];
  options: FlowOptions;
  tagList: string;
  readOnly: boolean;
  issue: Issue;
  onChange: (conditions: FlowCondition[]) => void;
}) {
  const full = conditions.length >= flowLimits.conditions;
  return (
    <SettingsCard
      title="Conditions"
      description="Conditions are checked when someone starts and before each step. Anyone who stops matching leaves."
    >
      {conditions.length === 0 ? (
        <p className="text-(--fr-text-muted)">
          No conditions: everyone who sets it off goes through.
        </p>
      ) : (
        <ul aria-label="Conditions" className="grid gap-2">
          {conditions.map((condition, index) => (
            <ConditionRow
              // Conditions have no ids; their place is who they are.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={index}
              condition={condition}
              index={index}
              options={options}
              tagList={tagList}
              issue={issue}
              onChange={(next) =>
                onChange(
                  conditions.map((each, at) => (at === index ? next : each)),
                )
              }
              onRemove={
                readOnly
                  ? undefined
                  : () => onChange(conditions.filter((_, at) => at !== index))
              }
            />
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={full}
            onClick={() => onChange([...conditions, newCondition("plan")])}
          >
            <Plus /> Add a condition
          </Button>
          <span className="text-(--fr-text-muted)">
            {full
              ? `That's the most: ${flowLimits.conditions}.`
              : `Up to ${flowLimits.conditions}, all of which must match.`}
          </span>
        </div>
      )}
    </SettingsCard>
  );
}

/* Steps -------------------------------------------------------------- */

export const stepTypes = Object.keys(flowStepLabels) as FlowStepType[];

/** A new step's id: its kind and its place, like `email-3`, never reused. */
/**
 * "email-k3f9": random rather than counted, so a new step never takes the id
 * of one removed earlier, whose history (and earnings) is kept under it.
 */
export function newStepId(type: FlowStepType, steps: FlowStep[]) {
  const taken = new Set(steps.map((step) => step.id));
  for (;;) {
    const id = `${type}-${Math.random().toString(36).slice(2, 6).padEnd(4, "0")}`;
    if (!taken.has(id)) return id;
  }
}

export function newStep(type: FlowStepType, steps: FlowStep[]): FlowStep {
  const id = newStepId(type, steps);
  switch (type) {
    case "wait":
      return { id, type, amount: 1, unit: "days" };
    case "email":
      return { id, type, subject: "", preheader: "", body: "" };
    case "tag":
      return { id, type, action: "add", tag: "" };
    case "access":
      return { id, type, action: "give", plan: "pro", months: 1 };
    case "notify":
      return { id, type, subject: "", body: "" };
  }
}

export type StepTest = {
  /** Why this step's email can't be tested now, or null when it can. */
  blocked: (stepId: string) => string | null;
  pendingId: string | null;
  sent: { stepId: string; to: string } | null;
  run: (stepId: string) => void;
};

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1">
      <dt className="text-(--fr-text-muted)">{label}</dt>
      <dd className="text-foreground tabular-nums">{children}</dd>
    </div>
  );
}

function StepStats({
  flowId,
  step,
  stats,
}: {
  flowId: string;
  step: FlowStep;
  stats: FlowStepStats;
}) {
  return (
    <dl
      aria-label="Numbers"
      className="flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-(--fr-input)/60 px-2.5 py-2 text-[12px]"
    >
      <div>
        <dt className="sr-only">In this step now</dt>
        <dd>
          <Link
            to="/admin/automations/people/$flowId"
            params={{ flowId }}
            search={{ step: step.id, status: "active" }}
            hash="people"
            resetScroll={false}
            className="font-[550] text-foreground underline underline-offset-2"
          >
            Here now: {stats.here.toLocaleString()}
          </Link>
        </dd>
      </div>
      <Stat label="Done">{stats.done.toLocaleString()}</Stat>
      <Stat label="Skipped">{stats.skipped.toLocaleString()}</Stat>
      <Stat label="Failed">
        <span className={stats.failed ? "text-destructive" : undefined}>
          {stats.failed.toLocaleString()}
        </span>
      </Stat>
      {step.type === "email" && (
        <>
          <Stat label="Sent">{stats.sent.toLocaleString()}</Stat>
          <Stat label="Unsubscribes">
            {stats.unsubscribes.toLocaleString()}
          </Stat>
          <div
            className="flex items-baseline gap-1"
            title={`Payments from people within ${flowLimits.earnedDays} days of getting this email, after tax, before refunds`}
          >
            <dt className="text-(--fr-text-muted)">Earned</dt>
            {stats.earned.length ? (
              stats.earned.map((money) => (
                <dd
                  key={money.currency}
                  className="text-foreground tabular-nums"
                >
                  {formatAmount(money.amount, money.currency)}
                </dd>
              ))
            ) : (
              <dd className="text-foreground">nothing yet</dd>
            )}
          </div>
          <Stat label="Buyers">{stats.buyers.toLocaleString()}</Stat>
        </>
      )}
    </dl>
  );
}

function StepFields({
  step,
  index,
  options,
  tagList,
  issue,
  test,
  readOnly,
  onChange,
}: {
  step: FlowStep;
  index: number;
  options: FlowOptions;
  tagList: string;
  issue: Issue;
  test: StepTest;
  readOnly: boolean;
  onChange: (step: FlowStep) => void;
}) {
  const ids = { a: useId(), b: useId(), c: useId() };
  const at = (key: string) => issue(["steps", index, key]);
  switch (step.type) {
    case "wait":
      return (
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-end gap-2">
            <Field
              label="Wait for"
              htmlFor={ids.a}
              className="w-28"
              error={at("amount")}
            >
              <NumberInput
                id={ids.a}
                value={step.amount}
                min={1}
                max={
                  step.unit === "days"
                    ? flowLimits.waitDays
                    : flowLimits.waitDays * 24
                }
                onValue={(amount) => onChange({ ...step, amount })}
              />
            </Field>
            <Select
              aria-label="Hours or days"
              className="w-auto! min-w-24"
              value={step.unit}
              onChange={(event) => {
                const unit = event.target.value as "hours" | "days";
                onChange({
                  ...step,
                  unit,
                  amount:
                    unit === "days"
                      ? Math.min(step.amount, flowLimits.waitDays)
                      : step.amount,
                });
              }}
            >
              <option value="hours">hours</option>
              <option value="days">days</option>
            </Select>
          </div>
          <p className="text-(--fr-text-muted)">
            The next step goes {waitText(step)} after this one. Up to{" "}
            {flowLimits.waitDays} days.
          </p>
        </div>
      );
    case "email": {
      const blocked = test.blocked(step.id);
      return (
        <div className="grid gap-3">
          <Field
            label="Subject"
            htmlFor={ids.a}
            error={at("subject")}
            hint={`${step.subject.length}/${flowLimits.subjectMax}`}
          >
            <Input
              id={ids.a}
              value={step.subject}
              maxLength={flowLimits.subjectMax}
              onChange={(event) =>
                onChange({ ...step, subject: event.target.value })
              }
            />
          </Field>
          <Field
            label="Preview line"
            htmlFor={ids.b}
            optional
            error={at("preheader")}
            hint="The words inboxes show after the subject."
          >
            <Input
              id={ids.b}
              value={step.preheader}
              maxLength={flowLimits.preheaderMax}
              onChange={(event) =>
                onChange({ ...step, preheader: event.target.value })
              }
            />
          </Field>
          <Field
            label="Words"
            htmlFor={ids.c}
            error={at("body")}
            hint={
              <>
                Markdown. <code>{"{{first_name}}"}</code> is their first name,
                or “there” when we don't know it.
              </>
            }
          >
            <Textarea
              id={ids.c}
              rows={8}
              value={step.body}
              maxLength={flowLimits.bodyMax}
              onChange={(event) =>
                onChange({ ...step, body: event.target.value })
              }
            />
          </Field>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={blocked !== null}
                loading={test.pendingId === step.id}
                onClick={() => test.run(step.id)}
              >
                <Send /> Send me a test
              </Button>
              <span className="min-w-0 text-(--fr-text-muted)">
                {test.sent?.stepId === step.id
                  ? `Sent to ${test.sent.to}.`
                  : (blocked ??
                    "Sends the saved email to you, marked as a test.")}
              </span>
            </div>
          )}
        </div>
      );
    }
    case "tag":
      return (
        <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Field label="Do" htmlFor={ids.a}>
            <Select
              id={ids.a}
              value={step.action}
              onChange={(event) =>
                onChange({
                  ...step,
                  action: event.target.value as "add" | "remove",
                })
              }
            >
              <option value="add">Add the tag</option>
              <option value="remove">Remove the tag</option>
            </Select>
          </Field>
          <Field label="Tag" htmlFor={ids.b} error={at("tag")}>
            <Input
              id={ids.b}
              list={tagList}
              value={step.tag}
              maxLength={flowLimits.tagMax}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) =>
                onChange({ ...step, tag: event.target.value })
              }
            />
          </Field>
        </div>
      );
    case "access":
      return (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Do" htmlFor={ids.a}>
              <Select
                id={ids.a}
                value={step.action}
                onChange={(event) =>
                  onChange({
                    ...step,
                    action: event.target.value as "give" | "take",
                  })
                }
              >
                <option value="give">Give access</option>
                <option value="take">Take access</option>
              </Select>
            </Field>
            <Field label="Plan" htmlFor={ids.b}>
              <Select
                id={ids.b}
                value={step.plan}
                onChange={(event) =>
                  onChange({
                    ...step,
                    plan: event.target.value as PaidPlanId,
                  })
                }
              >
                {paidPlans(options).map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </Select>
            </Field>
            {step.action === "give" && (
              <Field
                label="Months"
                htmlFor={ids.c}
                hint={`1 to ${flowLimits.accessMonths}.`}
                error={at("months")}
              >
                <NumberInput
                  id={ids.c}
                  value={step.months}
                  min={1}
                  max={flowLimits.accessMonths}
                  onValue={(months) => onChange({ ...step, months })}
                />
              </Field>
            )}
          </div>
          <p className="text-(--fr-text-muted) leading-[1.5]">
            {step.action === "give"
              ? `Adds ${plural(step.months, "month")} of ${planName(step.plan, options)} to their organisation as a prepaid term.`
              : `Ends the ${planName(step.plan, options)} terms automations gave their organisation. Terms they paid for stay.`}
          </p>
        </div>
      );
    case "notify":
      return (
        <div className="grid gap-3">
          <Field
            label="Subject"
            htmlFor={ids.a}
            error={at("subject")}
            hint={`${step.subject.length}/${flowLimits.subjectMax}`}
          >
            <Input
              id={ids.a}
              value={step.subject}
              maxLength={flowLimits.subjectMax}
              onChange={(event) =>
                onChange({ ...step, subject: event.target.value })
              }
            />
          </Field>
          <Field
            label="Note"
            htmlFor={ids.b}
            optional
            error={at("body")}
            hint="Every admin gets it, with who it's about and which automation."
          >
            <Textarea
              id={ids.b}
              rows={3}
              value={step.body}
              maxLength={flowLimits.noticeMax}
              onChange={(event) =>
                onChange({ ...step, body: event.target.value })
              }
            />
          </Field>
        </div>
      );
  }
}

function StepCard({
  flowId,
  step,
  index,
  count,
  stats,
  options,
  tagList,
  issue,
  test,
  readOnly,
  onChange,
  onMove,
  onRemove,
}: {
  flowId: string;
  step: FlowStep;
  index: number;
  count: number;
  stats: FlowStepStats | undefined;
  options: FlowOptions;
  tagList: string;
  issue: Issue;
  test: StepTest;
  readOnly: boolean;
  onChange: (step: FlowStep) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const n = index + 1;
  const label = flowStepLabels[step.type];
  return (
    <li
      aria-label={`Step ${n}: ${label}`}
      className="grid gap-3 rounded-xl border border-(--fr-card-border) bg-card p-3.25 shadow-card"
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-(--fr-input) font-[550] text-[11px] text-foreground tabular-nums"
        >
          {n}
        </span>
        <h3 className="min-w-0 flex-1 truncate font-[550] text-foreground">
          <span className="sr-only">Step {n}: </span>
          {label}
        </h3>
        {!readOnly && (
          <div className="flex shrink-0 items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move step ${n} up`}
              disabled={index === 0}
              onClick={() => onMove(-1)}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move step ${n} down`}
              disabled={index === count - 1}
              onClick={() => onMove(1)}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove step ${n}`}
              onClick={onRemove}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
      <StepFields
        step={step}
        index={index}
        options={options}
        tagList={tagList}
        issue={issue}
        test={test}
        readOnly={readOnly}
        onChange={onChange}
      />
      {stats && <StepStats flowId={flowId} step={step} stats={stats} />}
    </li>
  );
}

export function StepsCard({
  flowId,
  steps,
  stats,
  options,
  tagList,
  readOnly,
  issue,
  test,
  onChange,
}: {
  flowId: string;
  steps: FlowStep[];
  stats: FlowStepStats[];
  options: FlowOptions;
  tagList: string;
  readOnly: boolean;
  issue: Issue;
  test: StepTest;
  onChange: (steps: FlowStep[]) => void;
}) {
  const full = steps.length >= flowLimits.steps;
  const move = (index: number, by: -1 | 1) => {
    const next = [...steps];
    const [step] = next.splice(index, 1);
    if (step) next.splice(index + by, 0, step);
    onChange(next);
  };
  return (
    <section aria-labelledby="steps-title" className="grid gap-2.5">
      <div className="grid gap-1">
        <h2 id="steps-title" className="font-[550] text-[13px] text-foreground">
          Steps
        </h2>
        <p className="text-muted-foreground leading-[1.6]">
          They run one after another, from the top. Each shows how many people
          are on it now and what it did.
        </p>
      </div>
      {steps.length === 0 ? (
        <p className="rounded-xl border border-(--fr-card-border) border-dashed px-4 py-6 text-center text-(--fr-text-muted)">
          No steps yet. Add a wait, an email, a tag, access or a note to the
          admins.
        </p>
      ) : (
        <ol aria-label="Steps" className="grid gap-2.5">
          {steps.map((step, index) => (
            <StepCard
              key={step.id}
              flowId={flowId}
              step={step}
              index={index}
              count={steps.length}
              stats={stats.find((each) => each.stepId === step.id)}
              options={options}
              tagList={tagList}
              issue={issue}
              test={test}
              readOnly={readOnly}
              onChange={(next) =>
                onChange(steps.map((each, at) => (at === index ? next : each)))
              }
              onMove={(by) => move(index, by)}
              onRemove={() => onChange(steps.filter((_, at) => at !== index))}
            />
          ))}
        </ol>
      )}
      {!readOnly && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-foreground">
            Add a step
            {full && (
              <span className="ml-1.5 text-(--fr-text-muted)">
                (that's the most: {flowLimits.steps})
              </span>
            )}
          </legend>
          <div className="flex flex-wrap gap-2">
            {stepTypes.map((type) => (
              <Button
                key={type}
                type="button"
                size="sm"
                variant="secondary"
                disabled={full}
                onClick={() => onChange([...steps, newStep(type, steps)])}
              >
                <Plus /> {flowStepLabels[type]}
              </Button>
            ))}
          </div>
        </fieldset>
      )}
    </section>
  );
}
