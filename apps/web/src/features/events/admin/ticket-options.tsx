/*
 * Ticket options beside the tiers in an event's Tickets tab (PRD 147,
 * part B2a): a group discount, a booking fee on each paid ticket, the
 * questions buyers answer (once per order or for each attendee), whether
 * holders can send a ticket on or cancel their own, and the discount codes
 * made for the event in Admin → Store → Discounts. Saved with the tiers.
 */
import {
  type AdminEventTickets,
  formatPrice,
  type TicketQuestionKind,
  type TicketQuestionPer,
  type TicketSettings,
  type TicketSettingsInput,
  ticketFeeOf,
  ticketLimits,
  ticketQuestionKindLabels,
  ticketQuestionKinds,
  ticketQuestionPerLabels,
  ticketQuestionPers,
  ticketSettingsInputSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CheckboxField,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { MoneyInput } from "../../store/admin/shared";

type QuestionDraft = {
  id: string;
  label: string;
  kind: TicketQuestionKind;
  per: TicketQuestionPer;
  required: boolean;
  /** One answer to choose from on each line. */
  options: string;
};

export type OptionsDraft = {
  group: boolean;
  groupMin: string;
  groupPercent: string;
  fee: boolean;
  feeFixed: number | null;
  feePercent: string;
  transfers: boolean;
  cancel: boolean;
  cancelHours: string;
  questions: QuestionDraft[];
};

export const optionsDraftOf = (settings: TicketSettings): OptionsDraft => ({
  group: !!settings.groupDiscount,
  groupMin: String(settings.groupDiscount?.minTickets ?? 5),
  groupPercent: String(settings.groupDiscount?.percentOff ?? 10),
  fee: !!settings.bookingFee,
  feeFixed: settings.bookingFee?.fixed ?? 0,
  feePercent: settings.bookingFee?.percent
    ? String(settings.bookingFee.percent)
    : "",
  transfers: settings.transfers,
  cancel: !!settings.cancellation,
  cancelHours: String(settings.cancellation?.hoursBefore ?? 48),
  questions: settings.questions.map((question) => ({
    ...question,
    options: question.options.join("\n"),
  })),
});

const wholeOf = (text: string) => {
  const value = Number(text);
  return text.trim() && Number.isInteger(value) ? value : null;
};

/** The options as the server takes them, or what's wrong first. */
export function optionsInputOf(
  draft: OptionsDraft,
): { settings: TicketSettingsInput } | { problem: string } {
  const groupMin = wholeOf(draft.groupMin);
  const groupPercent = wholeOf(draft.groupPercent);
  if (draft.group && (groupMin === null || groupPercent === null))
    return { problem: "The group discount takes whole numbers" };
  const percent = draft.feePercent.trim() ? Number(draft.feePercent) : 0;
  if (draft.fee && (draft.feeFixed === null || Number.isNaN(percent)))
    return { problem: "Check the booking fee's amount and percentage" };
  const hours = wholeOf(draft.cancelHours);
  if (draft.cancel && (hours === null || hours < 0))
    return { problem: "Cancelling ends a whole number of hours before" };
  const questions = draft.questions.map((question) => ({
    id: question.id,
    label: question.label,
    kind: question.kind,
    per: question.per,
    required: question.required,
    options:
      question.kind === "choice"
        ? question.options
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
        : [],
  }));
  const settings = {
    groupDiscount: draft.group
      ? { minTickets: groupMin ?? 0, percentOff: groupPercent ?? 0 }
      : null,
    bookingFee: draft.fee
      ? {
          fixed: draft.feeFixed ?? 0,
          percent: Number.isNaN(percent) ? 0 : percent,
        }
      : null,
    transfers: draft.transfers,
    cancellation: draft.cancel ? { hoursBefore: hours ?? 0 } : null,
    questions,
  };
  const checked = ticketSettingsInputSchema.safeParse(settings);
  if (checked.success) return { settings };
  const issue = checked.error.issues[0];
  const at = issue?.path[0] === "questions" ? issue.path[1] : undefined;
  const which =
    typeof at === "number"
      ? `${questions[at]?.label.trim() || `Question ${at + 1}`}: `
      : "";
  return { problem: `${which}${issue?.message ?? "Check the options"}` };
}

function Section({
  title,
  description,
  on,
  onChange,
  readOnly,
  children,
}: {
  title: string;
  description: string;
  on: boolean;
  onChange: (on: boolean) => void;
  readOnly: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid gap-3 border-(--fr-card-border) border-t pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-start gap-3">
        <Switch
          id={id}
          checked={on}
          disabled={readOnly}
          onCheckedChange={onChange}
        />
        <label htmlFor={id} className="grid gap-0.5">
          <span className="font-[550] text-foreground">{title}</span>
          <span className="text-[11px] text-muted-foreground">
            {description}
          </span>
        </label>
      </div>
      {on && children && <div className="grid gap-3 pl-11">{children}</div>}
    </div>
  );
}

function QuestionCard({
  question,
  index,
  readOnly,
  onChange,
  onRemove,
}: {
  question: QuestionDraft;
  index: number;
  readOnly: boolean;
  onChange: (patch: Partial<QuestionDraft>) => void;
  onRemove: () => void;
}) {
  const id = useId();
  return (
    <li className="grid gap-3 rounded-[10px] border border-(--fr-card-border) p-3">
      <div className="flex items-end gap-2">
        <Field
          label={`Question ${index + 1}`}
          htmlFor={`${id}-label`}
          className="min-w-0 flex-1"
        >
          <Input
            id={`${id}-label`}
            value={question.label}
            maxLength={ticketLimits.question}
            placeholder="Any dietary needs?"
            disabled={readOnly}
            onChange={(change) => onChange({ label: change.target.value })}
          />
        </Field>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${question.label.trim() || `question ${index + 1}`}`}
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <Field label="Answered with" htmlFor={`${id}-kind`}>
          <Select
            value={question.kind}
            disabled={readOnly}
            onValueChange={(kind) =>
              onChange({ kind: kind as TicketQuestionKind })
            }
          >
            <SelectTrigger id={`${id}-kind`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ticketQuestionKinds.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {ticketQuestionKindLabels[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Asked of" htmlFor={`${id}-per`}>
          <Select
            value={question.per}
            disabled={readOnly}
            onValueChange={(per) => onChange({ per: per as TicketQuestionPer })}
          >
            <SelectTrigger id={`${id}-per`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ticketQuestionPers.map((per) => (
                <SelectItem key={per} value={per}>
                  {ticketQuestionPerLabels[per]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {question.kind === "choice" && (
        <Field
          label="Answers to choose from"
          htmlFor={`${id}-options`}
          hint="One on each line."
        >
          <Textarea
            id={`${id}-options`}
            rows={3}
            value={question.options}
            disabled={readOnly}
            placeholder={"Vegetarian\nVegan\nNone"}
            onChange={(change) => onChange({ options: change.target.value })}
          />
        </Field>
      )}
      <CheckboxField
        label="They have to answer it"
        description={
          question.per === "ticket"
            ? "For a ticket left unnamed at checkout, its holder answers on the ticket's page."
            : undefined
        }
        checked={question.required}
        disabled={readOnly}
        onCheckedChange={(checked) => onChange({ required: checked === true })}
      />
    </li>
  );
}

function offWords(code: AdminEventTickets["codes"][number], currency: string) {
  const off =
    code.kind === "percent"
      ? `${code.value}% off`
      : `${formatPrice(code.value, currency)} off`;
  return code.tiers.length
    ? `${off} ${code.tiers.join(", ")}`
    : `${off} any ticket`;
}

export function TicketOptions({
  data,
  draft,
  samplePrice,
  readOnly,
  onChange,
}: {
  data: AdminEventTickets;
  draft: OptionsDraft;
  /** A paid tier's price, to show what the fee comes to. */
  samplePrice: number;
  readOnly: boolean;
  onChange: (patch: Partial<OptionsDraft>) => void;
}) {
  const id = useId();
  const [feeProblem, setFeeProblem] = useState<string | null>(null);
  const money = (amount: number) => formatPrice(amount, data.currency);
  const percent = Number(draft.feePercent) || 0;
  const sampleFee = ticketFeeOf(samplePrice, {
    fixed: draft.feeFixed ?? 0,
    percent,
  });
  const setQuestion = (key: string, patch: Partial<QuestionDraft>) =>
    onChange({
      questions: draft.questions.map((question) =>
        question.id === key ? { ...question, ...patch } : question,
      ),
    });
  return (
    <div className="grid gap-4">
      <Section
        title="Group discount"
        description="A percentage off every ticket in an order of this many or more. A discount code doesn't add to it: the order gets whichever takes more off."
        on={draft.group}
        readOnly={readOnly}
        onChange={(group) => onChange({ group })}
      >
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field label="From this many tickets" htmlFor={`${id}-gmin`}>
            <Input
              id={`${id}-gmin`}
              inputMode="numeric"
              value={draft.groupMin}
              disabled={readOnly}
              onChange={(change) =>
                onChange({ groupMin: change.target.value.replace(/\D/g, "") })
              }
            />
          </Field>
          <Field label="Percent off" htmlFor={`${id}-gpct`}>
            <Input
              id={`${id}-gpct`}
              inputMode="numeric"
              value={draft.groupPercent}
              disabled={readOnly}
              onChange={(change) =>
                onChange({
                  groupPercent: change.target.value.replace(/\D/g, ""),
                })
              }
            />
          </Field>
        </div>
      </Section>
      <Section
        title="Booking fee"
        description="Buyers pay it on each paid ticket, on top of its price, worked out before any discount. Free tickets carry none, and it isn't refunded when a ticket is cancelled."
        on={draft.fee}
        readOnly={readOnly}
        onChange={(fee) => onChange({ fee })}
      >
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field
            label="Amount"
            htmlFor={`${id}-ffix`}
            optional
            error={feeProblem}
          >
            <MoneyInput
              id={`${id}-ffix`}
              currency={data.currency}
              value={draft.feeFixed}
              disabled={readOnly}
              onChange={(feeFixed) => onChange({ feeFixed })}
              onValidity={setFeeProblem}
            />
          </Field>
          <Field
            label="Percent of the price"
            htmlFor={`${id}-fpct`}
            optional
            hint={`Up to ${ticketLimits.feePercent}%, like 2.5.`}
          >
            <Input
              id={`${id}-fpct`}
              inputMode="decimal"
              value={draft.feePercent}
              disabled={readOnly}
              onChange={(change) =>
                onChange({
                  feePercent: change.target.value.replace(/[^\d.]/g, ""),
                })
              }
            />
          </Field>
        </div>
        {sampleFee > 0 && (
          <p className="text-(--fr-text-muted)" data-testid="fee-example">
            A {money(samplePrice)} ticket costs {money(samplePrice + sampleFee)}{" "}
            ({money(sampleFee)} booking fee).
          </p>
        )}
      </Section>
      <div className="grid gap-3 border-(--fr-card-border) border-t pt-4">
        <div className="grid gap-0.5">
          <span className="font-[550] text-foreground">Questions</span>
          <span className="text-[11px] text-muted-foreground">
            Asked at checkout, once of the buyer or of each attendee. The
            answers show in the event's People tab and on each ticket.
          </span>
        </div>
        {draft.questions.length > 0 && (
          <ul className="grid gap-3">
            {draft.questions.map((question, index) => (
              <QuestionCard
                key={question.id}
                question={question}
                index={index}
                readOnly={readOnly}
                onChange={(patch) => setQuestion(question.id, patch)}
                onRemove={() =>
                  onChange({
                    questions: draft.questions.filter(
                      (each) => each.id !== question.id,
                    ),
                  })
                }
              />
            ))}
          </ul>
        )}
        {!readOnly && (
          <div>
            <Button
              type="button"
              variant="secondary"
              disabled={draft.questions.length >= ticketLimits.questions}
              onClick={() =>
                onChange({
                  questions: [
                    ...draft.questions,
                    {
                      id: `q_${crypto.randomUUID().slice(0, 8)}`,
                      label: "",
                      kind: "text",
                      per: "ticket",
                      required: false,
                      options: "",
                    },
                  ],
                })
              }
            >
              <Plus />
              Add a question
            </Button>
          </div>
        )}
      </div>
      <Section
        title="Holders can send a ticket to someone else"
        description="From its page, until the event starts. The new holder gets it by email with a new link and QR code; the old ones stop working."
        on={draft.transfers}
        readOnly={readOnly}
        onChange={(transfers) => onChange({ transfers })}
      />
      <Section
        title="Holders can cancel their own tickets"
        description="From the ticket's page, up to a cut-off. A paid ticket is refunded its price to the card, without the booking fee."
        on={draft.cancel}
        readOnly={readOnly}
        onChange={(cancel) => onChange({ cancel })}
      >
        <Field
          label="Until this many hours before it starts"
          htmlFor={`${id}-hours`}
          hint="0: until it starts. 48: two days before."
          className="max-w-60"
        >
          <Input
            id={`${id}-hours`}
            inputMode="numeric"
            value={draft.cancelHours}
            disabled={readOnly}
            onChange={(change) =>
              onChange({ cancelHours: change.target.value.replace(/\D/g, "") })
            }
          />
        </Field>
      </Section>
      <div className="grid gap-3 border-(--fr-card-border) border-t pt-4">
        <div className="grid gap-0.5">
          <span className="font-[550] text-foreground">Discount codes</span>
          <span className="text-[11px] text-muted-foreground">
            Made in Admin → Store → Discounts: set "Works on" to this event, and
            pick the tickets it takes money off.{" "}
            <Link to="/admin/store/discounts" className="underline">
              Make a code
            </Link>
          </span>
        </div>
        {data.codes.length ? (
          <ul className="grid gap-1.5" aria-label="This event's codes">
            {data.codes.map((code) => (
              <li
                key={code.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <span className="font-mono font-[550] text-foreground">
                  {code.code}
                </span>
                <span className="min-w-0 flex-1 text-(--fr-text-muted)">
                  {offWords(code, data.currency)}
                </span>
                <span className="text-(--fr-text-muted) tabular-nums">
                  {code.used}
                  {code.maxRedemptions !== null
                    ? ` of ${code.maxRedemptions}`
                    : ""}{" "}
                  used
                </span>
                <Badge variant={code.active ? "success" : "outline"}>
                  {code.active ? "On" : "Off"}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-(--fr-text-muted)">No codes for this event yet.</p>
        )}
      </div>
    </div>
  );
}
