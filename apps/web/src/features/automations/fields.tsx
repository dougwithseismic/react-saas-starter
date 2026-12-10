/*
 * An automation's parts as the editor shows them (PRD 123): the trigger,
 * the conditions and the steps, each a card of plain fields in a list, not
 * a canvas. A branch (part B) is a step with its condition and two short
 * lists inside it. The editor holds the draft; these only change it.
 */
import {
  agentJobLimits,
  type FlowBranchCondition,
  type FlowBranchConditionType,
  type FlowBranchPath,
  type FlowBranchStep,
  type FlowCondition,
  type FlowConditionType,
  type FlowLeafStep,
  type FlowOptions,
  type FlowPlace,
  type FlowStep,
  type FlowStepStats,
  type FlowStepType,
  type FlowTrigger,
  type FlowTriggerType,
  flowAllSteps,
  flowBranchPaths,
  flowConditionLabels,
  flowLimits,
  flowPlaces,
  flowStepLabels,
  flowTriggerLabels,
  flowTriggerTypes,
  formatAmount,
  type PaidPlanId,
  type PlanId,
  paidPlanIds,
  planIds,
  recoveryLimits,
  templateForFlowEmail,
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
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  LayoutTemplate,
  PencilRuler,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { SaveTemplateDialog, UseTemplateDialog } from "../email/templates";
import { MarkdownEditor } from "../markdown/markdown-editor";
import {
  ConditionFields,
  type EmailChoice,
  type IssueAt,
  NumberInput,
  newCondition,
  Select,
} from "./conditions";
import { planName, plural, stepName } from "./shared";

export type Issue = (path: (string | number)[]) => string | null;

const paidPlans = (options: FlowOptions) =>
  paidPlanIds.map((id) => ({ id, name: planName(id, options) }));

/* The trigger -------------------------------------------------------- */

/** Any plan, or one, free included: a change of plan's ends. */
function PlanSelect({
  id,
  value,
  options,
  onValue,
}: {
  id: string;
  value: PlanId | null;
  options: FlowOptions;
  onValue: (plan: PlanId | null) => void;
}) {
  return (
    <Select
      id={id}
      value={value ?? ""}
      onChange={(event) =>
        onValue((event.target.value || null) as PlanId | null)
      }
    >
      <option value="">Any plan</option>
      {planIds.map((plan) => (
        <option key={plan} value={plan}>
          {planName(plan, options)}
        </option>
      ))}
    </Select>
  );
}

const triggerHints: Partial<Record<FlowTriggerType, string>> = {
  signed_up: "When they make an account.",
  subscribed: "When they confirm their newsletter subscription.",
  bought: "When a store order of theirs is paid.",
  plan_started: "When their organisation moves onto a paid plan.",
  plan_cancelled: "When their organisation's subscription ends.",
  plan_changed:
    "When their organisation moves from one plan to another, free included.",
  payment_failed:
    "When Stripe can't take a payment from their organisation, retries included. Someone already in it isn't started again.",
  event_attended:
    "When a community event they said they're going to has ended. At an event that sells tickets, when they're let in at the door.",
  ticket_bought:
    "When a ticket of theirs becomes valid: paid, free, approved or sold at the door. Each ticket starts its holder.",
  ticket_checked_in: "When their ticket is let in at the door.",
  inactive: "No visit and no sign-in from them for this many days.",
  checkout_abandoned:
    "When their store checkout ends unpaid, if they ticked the box for offers at checkout or get your newsletter. Once a week at most, and anyone who buys leaves it.",
};

function newTrigger(type: FlowTriggerType, before: FlowTrigger): FlowTrigger {
  switch (type) {
    case "bought":
    case "checkout_abandoned":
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
    case "plan_changed":
      return { type, from: null, to: null };
    case "tag_added":
      return { type, tag: "" };
    case "inactive":
      return { type, days: 30 };
    case "ticket_bought":
    case "ticket_checked_in":
      return {
        type,
        eventId:
          before.type === "ticket_bought" || before.type === "ticket_checked_in"
            ? before.eventId
            : null,
      };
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
  const ids = { type: useId(), detail: useId(), to: useId() };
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
        {(trigger.type === "bought" ||
          trigger.type === "checkout_abandoned") && (
          <Field
            label={trigger.type === "bought" ? "Product" : "With this product"}
            htmlFor={ids.detail}
          >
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
        {trigger.type === "plan_changed" && (
          <>
            <Field label="From" htmlFor={ids.detail}>
              <PlanSelect
                id={ids.detail}
                value={trigger.from}
                options={options}
                onValue={(from) => onTrigger({ ...trigger, from })}
              />
            </Field>
            <Field label="To" htmlFor={ids.to}>
              <PlanSelect
                id={ids.to}
                value={trigger.to}
                options={options}
                onValue={(to) => onTrigger({ ...trigger, to })}
              />
            </Field>
          </>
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
        {(trigger.type === "ticket_bought" ||
          trigger.type === "ticket_checked_in") && (
          <Field label="Event" htmlFor={ids.detail}>
            <Select
              id={ids.detail}
              value={trigger.eventId ?? ""}
              onChange={(event) =>
                onTrigger({ ...trigger, eventId: event.target.value || null })
              }
            >
              <option value="">Any event</option>
              {options.events.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.title}
                </option>
              ))}
              {trigger.eventId &&
                !options.events.some((each) => each.id === trigger.eventId) && (
                  <option value={trigger.eventId}>An event that's gone</option>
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

/** What an automation's conditions can check; a branch can also ask "opened". */
const branchConditionTypes = Object.keys(
  flowConditionLabels,
) as FlowBranchConditionType[];
const conditionTypes = branchConditionTypes.filter(
  (type): type is FlowConditionType => type !== "opened",
);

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
            <li
              // Conditions have no ids; their place is who they are.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={index}
              aria-label={`Condition ${index + 1}`}
              className="rounded-lg border border-(--fr-card-border) p-3"
            >
              <ConditionFields<FlowCondition>
                condition={condition}
                label={`Condition ${index + 1}`}
                types={conditionTypes}
                options={options}
                tagList={tagList}
                issue={(key) => issue(["conditions", index, key])}
                readOnly={readOnly}
                onChange={(next) =>
                  onChange(
                    conditions.map((each, at) => (at === index ? next : each)),
                  )
                }
                onRemove={() =>
                  onChange(conditions.filter((_, at) => at !== index))
                }
              />
            </li>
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
            onClick={() =>
              onChange([...conditions, newCondition<FlowCondition>("plan")])
            }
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
/** What a branch's paths hold: anything but another branch. */
const leafTypes = stepTypes.filter(
  (type): type is FlowLeafStep["type"] => type !== "branch",
);

/**
 * "email-k3f9": random rather than counted, so a new step never takes the id
 * of one removed earlier, whose history (and earnings) is kept under it.
 * Unique across the whole automation, branches' paths included.
 */
export function newStepId(type: FlowStepType, steps: FlowStep[]) {
  const taken = new Set(flowAllSteps(steps).map((step) => step.id));
  for (;;) {
    const id = `${type}-${Math.random().toString(36).slice(2, 6).padEnd(4, "0")}`;
    if (!taken.has(id)) return id;
  }
}

export function newStep<T extends FlowStepType>(
  type: T,
  steps: FlowStep[],
): Extract<FlowStep, { type: T }> {
  const id = newStepId(type, steps);
  const step: FlowStep = (() => {
    switch (type as FlowStepType) {
      case "wait":
        return { id, type: "wait", amount: 1, unit: "days" };
      case "email":
        return { id, type: "email", subject: "", preheader: "", body: "" };
      case "tag":
        return { id, type: "tag", action: "add", tag: "" };
      case "access":
        return { id, type: "access", action: "give", plan: "pro", months: 1 };
      case "notify":
        return { id, type: "notify", subject: "", body: "" };
      case "agent":
        return { id, type: "agent", instructions: "" };
      case "branch":
        return {
          id,
          type: "branch",
          condition: { type: "has_tag", tag: "" },
          yes: [],
          no: [],
        };
    }
  })();
  return step as Extract<FlowStep, { type: T }>;
}

export type StepTest = {
  /** Why this step's email can't be tested now, or null when it can. */
  blocked: (stepId: string) => string | null;
  /**
   * Opens an email in the page editor (PRD 146); why it can't open now
   * (changes here not saved yet), or null.
   */
  edit: {
    open: (stepId: string) => void;
    blocked: (stepId: string) => string | null;
  };
  pendingId: string | null;
  sent: { stepId: string; to: string } | null;
  run: (stepId: string) => void;
};

/** What every step card needs from the editor. */
type StepContext = {
  flowId: string;
  /** The whole draft, for new ids, limits and the emails before a branch. */
  steps: FlowStep[];
  places: Map<string, FlowPlace>;
  stats: FlowStepStats[];
  options: FlowOptions;
  tagList: string;
  issue: Issue;
  test: StepTest;
  readOnly: boolean;
  /** Started by an abandoned checkout (PRD 151): its emails may make a code. */
  checkout: boolean;
};

/** "step 2's yes path, step 1", for a button's label. */
const lower = (name: string) => `${name[0]?.toLowerCase()}${name.slice(1)}`;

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
      {step.type === "branch" ? (
        <>
          <Stat label="Went yes">{stats.yes.toLocaleString()}</Stat>
          <Stat label="Went no">{stats.no.toLocaleString()}</Stat>
        </>
      ) : (
        <>
          <Stat label="Done">{stats.done.toLocaleString()}</Stat>
          <Stat label="Skipped">{stats.skipped.toLocaleString()}</Stat>
        </>
      )}
      <Stat label="Failed">
        <span className={stats.failed ? "text-destructive" : undefined}>
          {stats.failed.toLocaleString()}
        </span>
      </Stat>
      {step.type === "email" && (
        <>
          <Stat label="Sent">{stats.sent.toLocaleString()}</Stat>
          <div
            className="flex items-baseline gap-1"
            title="Their mail app loaded the email's pictures. Some open every email to protect privacy, so it's a hint."
          >
            <dt className="text-(--fr-text-muted)">Opened</dt>
            <dd className="text-foreground tabular-nums">
              {stats.opened.toLocaleString()}
            </dd>
          </div>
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

type EmailStep = Extract<FlowLeafStep, { type: "email" }>;

/**
 * An email step: its subject, preview line and words, written as they look
 * with the email's blocks (PRD 145 part B), started from a template or
 * saved as one, and a test to yourself.
 */
function EmailFields({
  step,
  ids,
  at,
  test,
  readOnly,
  checkout,
  onChange,
}: {
  step: EmailStep;
  ids: { a: string; b: string; c: string };
  at: IssueAt;
  test: StepTest;
  readOnly: boolean;
  checkout: boolean;
  onChange: (step: FlowLeafStep) => void;
}) {
  const percentId = useId();
  const blocked = test.blocked(step.id);
  const editBlocked = test.edit.blocked(step.id);
  const [templates, setTemplates] = useState<"use" | "save" | null>(null);
  const designed = !!step.design;
  const edit = (
    <Button
      type="button"
      size="sm"
      variant={designed ? "primary" : "secondary"}
      disabled={editBlocked !== null}
      title={editBlocked ?? undefined}
      onClick={() => test.edit.open(step.id)}
    >
      <PencilRuler /> {designed ? "Edit email" : "Build it with blocks"}
    </Button>
  );
  return (
    <div className="grid gap-3">
      {designed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-(--fr-card-border) px-3 py-2.5">
          <div className="min-w-0">
            <p className="font-[550] text-foreground">Built in the editor</p>
            <p className="text-(--fr-text-muted)">
              {editBlocked ??
                "Its blocks are what's sent. Open it to change them, its subject line or its preview text."}
            </p>
          </div>
          {edit}
        </div>
      ) : (
        !readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            {edit}
            {editBlocked && (
              <span className="text-(--fr-text-muted)">{editBlocked}</span>
            )}
          </div>
        )
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setTemplates("use")}
          >
            <LayoutTemplate /> Start from a template
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!step.body.trim() && !step.design}
            onClick={() => setTemplates("save")}
          >
            <BookmarkPlus /> Save as a template
          </Button>
        </div>
      )}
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
      {!designed && (
        <Field
          label="Words"
          htmlFor={ids.c}
          error={at("body")}
          hint={
            <>
              <code>{"{{first_name}}"}</code> is their first name, or “there”
              when we don't know it. Type / for a button, a card or two columns.
            </>
          }
        >
          <MarkdownEditor
            id={ids.c}
            kind="automation-email-body"
            label="Words"
            value={step.body}
            limit={flowLimits.bodyMax}
            minHeight={180}
            readOnly={readOnly}
            emailBlocks
            placeholder="Write the email, or type / for a button, a card or two columns"
            onChange={(body) => onChange({ ...step, body })}
          />
        </Field>
      )}
      {checkout ? (
        <>
          <p className="text-(--fr-text-muted)">
            It goes only to people who ticked the box for offers at checkout, or
            who get your newsletter. Its button opens their cart again, once,
            for {recoveryLimits.linkDays} days.
          </p>
          <CheckboxField
            label="Add a single-use code"
            description={`Made from your store's discounts as the email goes: it works once, until the link expires, and it's in the cart when they open it. Needs discount codes on in the store's settings.`}
            checked={!!step.discount}
            disabled={readOnly}
            onCheckedChange={(checked) =>
              onChange({
                ...step,
                discount:
                  checked === true
                    ? { percentOff: step.discount?.percentOff ?? 10 }
                    : null,
              })
            }
          />
          {step.discount && (
            <Field
              label="Percent off"
              htmlFor={percentId}
              className="w-36"
              error={at("discount")}
              hint={`${recoveryLimits.percentOff.min} to ${recoveryLimits.percentOff.max}.`}
            >
              <NumberInput
                id={percentId}
                value={step.discount.percentOff}
                min={recoveryLimits.percentOff.min}
                max={recoveryLimits.percentOff.max}
                onValue={(percentOff) =>
                  onChange({ ...step, discount: { percentOff } })
                }
              />
            </Field>
          )}
        </>
      ) : (
        <CheckboxField
          label="It markets something"
          description="A plan, an offer or anything to buy. It goes only to people who agreed to marketing email by subscribing to the newsletter; anyone else is passed over."
          checked={step.marketing === true}
          disabled={readOnly}
          onCheckedChange={(checked) =>
            onChange({ ...step, marketing: checked === true })
          }
        />
      )}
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
              : (blocked ?? "Sends the saved email to you, marked as a test.")}
          </span>
        </div>
      )}
      <UseTemplateDialog
        open={templates === "use"}
        onOpenChange={(open) => setTemplates(open ? "use" : null)}
        fits={(template) => {
          const fitted = templateForFlowEmail(template);
          return "problem" in fitted ? fitted.problem : null;
        }}
        onUse={(template) => {
          const fitted = templateForFlowEmail(template);
          if (!("problem" in fitted)) onChange({ ...step, ...fitted });
        }}
      />
      <SaveTemplateDialog
        open={templates === "save"}
        onOpenChange={(open) => setTemplates(open ? "save" : null)}
        suggestedName={step.subject || "Automation email"}
        content={{
          subject: step.subject,
          preheader: step.preheader,
          body: step.body,
          // Built with blocks, the blocks are the template.
          design: step.design ?? null,
        }}
      />
    </div>
  );
}

function LeafFields({
  step,
  options,
  tagList,
  at,
  test,
  readOnly,
  checkout,
  onChange,
}: {
  step: FlowLeafStep;
  options: FlowOptions;
  tagList: string;
  at: IssueAt;
  test: StepTest;
  readOnly: boolean;
  checkout: boolean;
  onChange: (step: FlowLeafStep) => void;
}) {
  const ids = { a: useId(), b: useId(), c: useId() };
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
    case "email":
      return (
        <EmailFields
          step={step}
          ids={ids}
          at={at}
          test={test}
          readOnly={readOnly}
          checkout={checkout}
          onChange={onChange}
        />
      );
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
    case "agent":
      return (
        <div className="grid gap-3">
          <Field
            label="Instructions for your agent"
            htmlFor={ids.a}
            error={at("instructions")}
            hint={`${step.instructions.length}/${agentJobLimits.instructionsMax}`}
          >
            <Textarea
              id={ids.a}
              rows={4}
              value={step.instructions}
              maxLength={agentJobLimits.instructionsMax}
              placeholder="Draft a welcome post for this member in the community, under Approval."
              onChange={(event) =>
                onChange({ ...step, instructions: event.target.value })
              }
            />
          </Field>
          <p className="text-(--fr-text-muted) leading-[1.5]">
            Leaves a job about this person in{" "}
            <Link
              to="/admin/agents/jobs"
              className="text-foreground underline underline-offset-2"
            >
              Agents → Jobs
            </Link>
            , and they move on at once. Your agent picks it up the next time it
            checks in. What it does goes through each tool's mode, so a write
            under Approval waits for you.
          </p>
        </div>
      );
  }
}

/** The email steps someone has passed before a branch, for "opened". */
function emailsBefore(ctx: StepContext, branchId: string): EmailChoice[] {
  const order = ctx.places.get(branchId)?.order ?? 0;
  return [...ctx.places.values()].flatMap((place) =>
    place.step.type === "email" && place.order < order
      ? [{ id: place.step.id, name: stepName(place) }]
      : [],
  );
}

const pathTitles: Record<FlowBranchPath, string> = {
  yes: "If yes",
  no: "Otherwise",
};
const emptyPath = "Nothing: they go straight on to the step after the branch.";

function BranchFields({
  step,
  issuePath,
  ctx,
  onChange,
}: {
  step: FlowBranchStep;
  issuePath: (string | number)[];
  ctx: StepContext;
  onChange: (step: FlowBranchStep) => void;
}) {
  const total = flowAllSteps(ctx.steps).length;
  return (
    <div className="grid gap-4">
      <ConditionFields<FlowBranchCondition>
        condition={step.condition}
        label="Condition"
        kindLabel="If"
        types={branchConditionTypes}
        options={ctx.options}
        emails={emailsBefore(ctx, step.id)}
        tagList={ctx.tagList}
        issue={(key) => ctx.issue([...issuePath, "condition", key])}
        readOnly={ctx.readOnly}
        onChange={(condition) => onChange({ ...step, condition })}
      />
      {flowBranchPaths.map((path) => {
        const list = step[path];
        const full =
          list.length >= flowLimits.pathSteps || total >= flowLimits.allSteps;
        const setList = (next: FlowLeafStep[]) =>
          onChange({ ...step, [path]: next });
        return (
          <section
            key={path}
            aria-label={`${ctx.places.get(step.id)?.name ?? "Branch"}: ${pathTitles[path]}`}
            className={`grid gap-2 border-l-2 pl-3 ${path === "yes" ? "border-(--fr-success)" : "border-(--fr-text-muted)"}`}
          >
            <h4 className="font-[550] text-foreground">{pathTitles[path]}</h4>
            {list.length === 0 ? (
              <p className="text-(--fr-text-muted)">{emptyPath}</p>
            ) : (
              <ol className="grid gap-2">
                {list.map((inner, at) => (
                  <StepCard
                    key={inner.id}
                    step={inner}
                    badge={String(at + 1)}
                    issuePath={[...issuePath, path, at]}
                    first={at === 0}
                    last={at === list.length - 1}
                    ctx={ctx}
                    onChange={(next) =>
                      setList(
                        list.map((each, index) =>
                          index === at ? (next as FlowLeafStep) : each,
                        ),
                      )
                    }
                    onMove={(by) => setList(moved(list, at, by))}
                    onRemove={() =>
                      setList(list.filter((_, index) => index !== at))
                    }
                  />
                ))}
              </ol>
            )}
            {!ctx.readOnly && (
              <AddStep
                label={`Add to “${pathTitles[path]}”`}
                types={leafTypes}
                full={full}
                most={
                  list.length >= flowLimits.pathSteps
                    ? flowLimits.pathSteps
                    : flowLimits.allSteps
                }
                onAdd={(type) => setList([...list, newStep(type, ctx.steps)])}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}

function moved<T>(list: T[], index: number, by: -1 | 1) {
  const next = [...list];
  const [item] = next.splice(index, 1);
  if (item !== undefined) next.splice(index + by, 0, item);
  return next;
}

function AddStep<T extends FlowStepType>({
  label,
  types,
  full,
  most,
  onAdd,
}: {
  label: string;
  types: readonly T[];
  full: boolean;
  most: number;
  onAdd: (type: T) => void;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-foreground">
        {label}
        {full && (
          <span className="ml-1.5 text-(--fr-text-muted)">
            (that's the most: {most})
          </span>
        )}
      </legend>
      <div className="flex flex-wrap gap-2">
        {types.map((type) => (
          <Button
            key={type}
            type="button"
            size="sm"
            variant="secondary"
            disabled={full}
            onClick={() => onAdd(type)}
          >
            <Plus /> {flowStepLabels[type]}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

function StepCard({
  step,
  badge,
  issuePath,
  first,
  last,
  ctx,
  onChange,
  onMove,
  onRemove,
}: {
  step: FlowStep;
  /** The number in its circle: its place in its list. */
  badge: string;
  issuePath: (string | number)[];
  first: boolean;
  last: boolean;
  ctx: StepContext;
  onChange: (step: FlowStep) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const name = ctx.places.get(step.id)?.name ?? `Step ${badge}`;
  const label = flowStepLabels[step.type];
  const stats = ctx.stats.find((each) => each.stepId === step.id);
  const nested = issuePath.length > 2;
  return (
    <li
      aria-label={`${name}: ${label}`}
      className={`grid gap-3 rounded-xl border border-(--fr-card-border) bg-card p-3.25 ${nested ? "" : "shadow-card"}`}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-(--fr-input) font-[550] text-[11px] text-foreground tabular-nums"
        >
          {badge}
        </span>
        <h3 className="min-w-0 flex-1 truncate font-[550] text-foreground">
          <span className="sr-only">{name}: </span>
          {label}
        </h3>
        {!ctx.readOnly && (
          <div className="flex shrink-0 items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${lower(name)} up`}
              disabled={first}
              onClick={() => onMove(-1)}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${lower(name)} down`}
              disabled={last}
              onClick={() => onMove(1)}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${lower(name)}`}
              onClick={onRemove}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
      {step.type === "branch" ? (
        <BranchFields
          step={step}
          issuePath={issuePath}
          ctx={ctx}
          onChange={onChange}
        />
      ) : (
        <LeafFields
          step={step}
          options={ctx.options}
          tagList={ctx.tagList}
          at={(key) => ctx.issue([...issuePath, key])}
          test={ctx.test}
          readOnly={ctx.readOnly}
          checkout={ctx.checkout}
          onChange={onChange}
        />
      )}
      {stats && <StepStats flowId={ctx.flowId} step={step} stats={stats} />}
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
  checkout = false,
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
  /** Started by an abandoned checkout (PRD 151). */
  checkout?: boolean;
  onChange: (steps: FlowStep[]) => void;
}) {
  const ctx: StepContext = {
    flowId,
    steps,
    places: flowPlaces(steps),
    stats,
    options,
    tagList,
    issue,
    test,
    readOnly,
    checkout,
  };
  const total = flowAllSteps(steps).length;
  const full = steps.length >= flowLimits.steps || total >= flowLimits.allSteps;
  return (
    <section aria-labelledby="steps-title" className="grid gap-2.5">
      <div className="grid gap-1">
        <h2 id="steps-title" className="font-[550] text-[13px] text-foreground">
          Steps
        </h2>
        <p className="text-muted-foreground leading-[1.6]">
          They run one after another, from the top. An “If, otherwise” step
          takes each person down one of its two paths, then on to the step after
          it. Each shows how many people are on it now and what it did.
        </p>
      </div>
      {steps.length === 0 ? (
        <p className="rounded-xl border border-(--fr-card-border) border-dashed px-4 py-6 text-center text-(--fr-text-muted)">
          No steps yet. Add a wait, an email, a tag, access, a note to the
          admins or an “If, otherwise”.
        </p>
      ) : (
        <ol aria-label="Steps" className="grid gap-2.5">
          {steps.map((step, index) => (
            <StepCard
              key={step.id}
              step={step}
              badge={String(index + 1)}
              issuePath={["steps", index]}
              first={index === 0}
              last={index === steps.length - 1}
              ctx={ctx}
              onChange={(next) =>
                onChange(steps.map((each, at) => (at === index ? next : each)))
              }
              onMove={(by) => onChange(moved(steps, index, by))}
              onRemove={() => onChange(steps.filter((_, at) => at !== index))}
            />
          ))}
        </ol>
      )}
      {!readOnly && (
        <AddStep
          label="Add a step"
          types={stepTypes}
          full={full}
          most={
            steps.length >= flowLimits.steps
              ? flowLimits.steps
              : flowLimits.allSteps
          }
          onAdd={(type) => onChange([...steps, newStep(type, steps)])}
        />
      )}
    </section>
  );
}
