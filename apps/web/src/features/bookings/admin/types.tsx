/*
 * Admin → Bookings → Types (PRD 153, part A): the sessions people book,
 * in the order /book lists them. Each has a title, a length, a price (none
 * is free), the meeting link sent once it's booked, the time kept clear
 * after it, how much notice it needs, how far ahead it opens and how close
 * to the start the booker can still move or cancel it. A paid one is sold
 * through the store's checkout. A type with bookings to come can be
 * hidden, not deleted. Part B: the reminders emailed before each session
 * (up to three), and whether the host gets them too.
 */
import {
  type AdminBookingType,
  type BookingTypeInput,
  bookingLengthWords,
  bookingLimits,
  bookingReminderChoices,
  bookingReminderWords,
  bookingTypeInputSchema,
  formatPrice,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  PrefixedInput,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, ExternalLink, Plus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { MoneyInput } from "../../store/admin/shared";
import {
  adminBookingTypesKey,
  adminBookingTypesOptions,
  createBookingType,
  deleteBookingType,
  saveBookingType,
} from "../queries";

type Draft = {
  title: string;
  slug: string;
  description: string;
  minutes: string;
  price: number;
  meetingUrl: string;
  bufferMinutes: string;
  noticeHours: string;
  horizonDays: string;
  cutoffHours: string;
  active: boolean;
  reminders: number[];
  remindHost: boolean;
};

const blank: Draft = {
  title: "",
  slug: "",
  description: "",
  minutes: "30",
  price: 0,
  meetingUrl: "",
  bufferMinutes: "0",
  noticeHours: "4",
  horizonDays: "30",
  cutoffHours: "24",
  active: true,
  // A day before and an hour before, for a new type.
  reminders: [24 * 60, 60],
  remindHost: false,
};

const draftOf = (type: AdminBookingType): Draft => ({
  title: type.title,
  slug: type.slug,
  description: type.description,
  minutes: String(type.minutes),
  price: type.price,
  meetingUrl: type.meetingUrl,
  bufferMinutes: String(type.bufferMinutes),
  noticeHours: String(Math.round(type.noticeMinutes / 60)),
  horizonDays: String(type.horizonDays),
  cutoffHours: String(type.cutoffHours),
  active: type.status === "active",
  reminders: type.reminders,
  remindHost: type.remindHost,
});

/** A typed whole number, or NaN for the schema to refuse. */
const whole = (text: string) =>
  /^\s*\d+\s*$/.test(text) ? Number(text) : Number.NaN;

const inputOf = (draft: Draft): BookingTypeInput => ({
  title: draft.title,
  slug: draft.slug.trim(),
  description: draft.description,
  minutes: whole(draft.minutes),
  price: draft.price,
  meetingUrl: draft.meetingUrl.trim(),
  bufferMinutes: whole(draft.bufferMinutes),
  noticeMinutes: whole(draft.noticeHours) * 60,
  horizonDays: whole(draft.horizonDays),
  cutoffHours: whole(draft.cutoffHours),
  status: draft.active ? "active" : "hidden",
  reminders: draft.reminders,
  remindHost: draft.remindHost,
});

/**
 * The reminders to pick from, furthest first: the usual ones, and any
 * other a type was given (through the API).
 */
const reminderChoicesFor = (chosen: readonly number[]) =>
  [...new Set([...bookingReminderChoices, ...chosen])].sort((a, b) => b - a);

function Reminders({
  draft,
  disabled,
  error,
  onChange,
}: {
  draft: Draft;
  disabled: boolean;
  error: string | null;
  onChange: (reminders: number[], remindHost: boolean) => void;
}) {
  const id = useId();
  const full = draft.reminders.length >= bookingLimits.reminders;
  const toggle = (minutes: number, on: boolean) =>
    onChange(
      on
        ? [...draft.reminders, minutes]
        : draft.reminders.filter((each) => each !== minutes),
      draft.remindHost,
    );
  return (
    <fieldset className="grid gap-2" aria-describedby={`${id}-hint`}>
      <legend className="mb-1 font-[550] text-[12px] text-foreground">
        Reminders
      </legend>
      <p id={`${id}-hint`} className="text-[12px] text-muted-foreground">
        Emailed to whoever booked, before the session, with its time and link.
        Up to three; none sends none. A booking made after a reminder's time
        doesn't get that one.
      </p>
      <div className="grid grid-cols-4 gap-x-3 gap-y-2 max-sm:grid-cols-2">
        {reminderChoicesFor(draft.reminders).map((minutes) => {
          const checked = draft.reminders.includes(minutes);
          const choiceId = `${id}-${minutes}`;
          return (
            <span key={minutes} className="flex items-center gap-2">
              <Checkbox
                id={choiceId}
                checked={checked}
                disabled={disabled || (!checked && full)}
                onCheckedChange={(on) => toggle(minutes, on === true)}
              />
              <label htmlFor={choiceId} className="cursor-pointer text-[13px]">
                {bookingReminderWords(minutes)} before
              </label>
            </span>
          );
        })}
      </div>
      <span className="flex items-start gap-2 pt-1">
        <Checkbox
          id={`${id}-host`}
          className="mt-px"
          checked={draft.remindHost}
          disabled={disabled || draft.reminders.length === 0}
          onCheckedChange={(on) => onChange(draft.reminders, on === true)}
        />
        <label
          htmlFor={`${id}-host`}
          className="grid cursor-pointer gap-0.5 text-[13px]"
        >
          Remind me too
          <span className="text-[12px] text-muted-foreground">
            At the same times, to the Email to address in Hours.
          </span>
        </label>
      </span>
      {error && (
        <p role="alert" className="text-[12px] text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function TypeDialog({
  type,
  currency,
  checkout,
  readOnly,
  onClose,
}: {
  /** The type being changed; none for a new one. */
  type: AdminBookingType | null;
  currency: string;
  checkout: boolean;
  readOnly: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() =>
    type ? draftOf(type) : blank,
  );
  const [priceProblem, setPriceProblem] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const ids = {
    title: useId(),
    slug: useId(),
    description: useId(),
    minutes: useId(),
    price: useId(),
    meetingUrl: useId(),
    buffer: useId(),
    notice: useId(),
    horizon: useId(),
    cutoff: useId(),
    active: useId(),
  };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const parsed = bookingTypeInputSchema.safeParse(inputOf(draft));
  const issue = (field: string) =>
    tried && !parsed.success
      ? (parsed.error.issues.find((each) => each.path[0] === field)?.message ??
        null)
      : null;
  const done = (message: string) => {
    void client.invalidateQueries({ queryKey: adminBookingTypesKey });
    toast.success(message);
    onClose();
  };
  const save = useMutation({
    mutationFn: (input: BookingTypeInput) =>
      type ? saveBookingType(type.id, input) : createBookingType(input),
    onSuccess: () =>
      done(type ? "Saved. The booking page shows it now." : "Added."),
    onError: (failure) => toast.error(`Not saved: ${failure.message}`),
  });
  const remove = useMutation({
    mutationFn: () => deleteBookingType(type as AdminBookingType),
    onSuccess: () => done("Deleted."),
    onError: (failure) => toast.error(`Not deleted: ${failure.message}`),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!parsed.success || priceProblem || readOnly) return;
    save.mutate(inputOf(draft));
  };
  const off = readOnly || save.isPending || remove.isPending;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>{type ? type.title : "New booking type"}</DialogTitle>
        <DialogDescription>
          {type
            ? "Changes show on its booking page straight away. Bookings already made keep their time and price."
            : "A session people can book, such as a 30-minute intro call."}
        </DialogDescription>
        <form
          onSubmit={submit}
          noValidate
          className="grid max-h-[65dvh] gap-4 overflow-y-auto pr-1"
        >
          <Field label="Title" htmlFor={ids.title} error={issue("title")}>
            <Input
              id={ids.title}
              value={draft.title}
              maxLength={bookingLimits.title}
              disabled={off}
              placeholder="Intro call"
              onChange={(event) => set("title", event.target.value)}
            />
          </Field>
          <Field
            label="Address"
            htmlFor={ids.slug}
            optional
            hint="Empty to make one from the title."
            error={issue("slug")}
          >
            <PrefixedInput
              id={ids.slug}
              prefix="/book/"
              value={draft.slug}
              disabled={off}
              autoCapitalize="off"
              spellCheck={false}
              onChange={(event) => set("slug", event.target.value)}
            />
          </Field>
          <Field
            label="Description"
            htmlFor={ids.description}
            optional
            error={issue("description")}
          >
            <Textarea
              id={ids.description}
              rows={3}
              value={draft.description}
              maxLength={bookingLimits.description}
              disabled={off}
              onChange={(event) => set("description", event.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <Field
              label="Length in minutes"
              htmlFor={ids.minutes}
              error={issue("minutes")}
            >
              <Input
                id={ids.minutes}
                inputMode="numeric"
                value={draft.minutes}
                disabled={off}
                onChange={(event) => set("minutes", event.target.value)}
              />
            </Field>
            <Field
              label="Price"
              htmlFor={ids.price}
              hint={
                draft.price > 0
                  ? checkout
                    ? "Paid through your store's checkout."
                    : "Set up Stripe in Admin → Setup before this can be booked."
                  : "0 is free: booked at once, no checkout."
              }
              error={priceProblem ?? issue("price")}
            >
              <MoneyInput
                id={ids.price}
                value={draft.price}
                currency={currency}
                disabled={off}
                onChange={(value) => set("price", value ?? 0)}
                onValidity={setPriceProblem}
              />
            </Field>
          </div>
          <Field
            label="Meeting link"
            htmlFor={ids.meetingUrl}
            optional
            hint="Your video call's link. It's sent once a session is booked, and shown on the booking's page."
            error={issue("meetingUrl")}
          >
            <Input
              id={ids.meetingUrl}
              type="url"
              inputMode="url"
              value={draft.meetingUrl}
              placeholder="https://meet.example.com/you"
              disabled={off}
              onChange={(event) => set("meetingUrl", event.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <Field
              label="Buffer after, in minutes"
              htmlFor={ids.buffer}
              hint="Kept clear before the next booking."
              error={issue("bufferMinutes")}
            >
              <Input
                id={ids.buffer}
                inputMode="numeric"
                value={draft.bufferMinutes}
                disabled={off}
                onChange={(event) => set("bufferMinutes", event.target.value)}
              />
            </Field>
            <Field
              label="Notice, in hours"
              htmlFor={ids.notice}
              hint="How soon from now it can start."
              error={issue("noticeMinutes")}
            >
              <Input
                id={ids.notice}
                inputMode="numeric"
                value={draft.noticeHours}
                disabled={off}
                onChange={(event) => set("noticeHours", event.target.value)}
              />
            </Field>
            <Field
              label="Open ahead, in days"
              htmlFor={ids.horizon}
              hint="How far ahead it can be booked."
              error={issue("horizonDays")}
            >
              <Input
                id={ids.horizon}
                inputMode="numeric"
                value={draft.horizonDays}
                disabled={off}
                onChange={(event) => set("horizonDays", event.target.value)}
              />
            </Field>
            <Field
              label="Changes until, in hours before"
              htmlFor={ids.cutoff}
              hint="After that, the booker can't move or cancel it."
              error={issue("cutoffHours")}
            >
              <Input
                id={ids.cutoff}
                inputMode="numeric"
                value={draft.cutoffHours}
                disabled={off}
                onChange={(event) => set("cutoffHours", event.target.value)}
              />
            </Field>
          </div>
          <Reminders
            draft={draft}
            disabled={off}
            error={issue("reminders")}
            onChange={(reminders, remindHost) =>
              setDraft((current) => ({ ...current, reminders, remindHost }))
            }
          />
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={ids.active} className="grid gap-0.5">
              <span className="text-foreground">On the booking page</span>
              <span className="text-[12px] text-muted-foreground">
                {draft.active
                  ? "People can book it."
                  : "Hidden: no new bookings. Ones already made stay."}
              </span>
            </label>
            <Switch
              id={ids.active}
              checked={draft.active}
              disabled={off}
              onCheckedChange={(on) => set("active", on)}
            />
          </div>
          <DialogFooter className="items-center justify-between">
            {type && !readOnly ? (
              type.upcoming > 0 ? (
                <span className="text-[12px] text-muted-foreground">
                  {type.upcoming} booking{type.upcoming === 1 ? "" : "s"} to
                  come: hide it instead of deleting it.
                </span>
              ) : (
                <ConfirmAction
                  title={`Delete ${type.title}?`}
                  description="Its booking page stops working. Past bookings keep their details."
                  confirmLabel="Delete"
                  disabled={off}
                  onConfirm={() => remove.mutate()}
                >
                  Delete
                </ConfirmAction>
              )
            ) : (
              <span />
            )}
            <span className="flex gap-2.5">
              <Button type="button" variant="ghost" onClick={onClose}>
                {readOnly ? "Close" : "Cancel"}
              </Button>
              {!readOnly && (
                <Button type="submit" loading={save.isPending} disabled={off}>
                  {type ? "Save" : "Add"}
                </Button>
              )}
            </span>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BookingTypes({ readOnly }: { readOnly: boolean }) {
  const query = useQuery(adminBookingTypesOptions);
  const [open, setOpen] = useState<AdminBookingType | "new" | null>(null);
  const data = query.data;
  if (query.isError)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  if (!data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return (
    <div className="mx-auto grid w-full max-w-180 gap-4 px-5 pt-6 pb-20 max-sm:px-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted-foreground">
          The sessions on{" "}
          <a href="/book" className="text-tint hover:underline">
            your booking page
          </a>
          , in this order.
        </p>
        {!readOnly && data.types.length < bookingLimits.types && (
          <Button onClick={() => setOpen("new")}>
            <Plus />
            New type
          </Button>
        )}
      </div>
      {data.types.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-xl border border-(--fr-card-border) border-dashed px-5 py-12 text-center">
          <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
            <CalendarClock className="size-4 text-(--fr-component)" />
          </span>
          <h2 className="font-[550] text-[14px] text-foreground">
            No booking types yet
          </h2>
          <p className="max-w-[420px] text-muted-foreground leading-[1.6]">
            Add one, such as a free 30-minute intro call or a paid hour's
            session, then set your hours. People book from /book.
          </p>
        </div>
      ) : (
        <ul className="grid divide-y divide-border rounded-xl border border-(--fr-card-border) bg-card shadow-card">
          {data.types.map((type) => (
            <li
              key={type.id}
              className="flex items-center gap-3 px-3.5 py-3 max-sm:flex-wrap"
            >
              <button
                type="button"
                className="grid min-w-0 flex-1 gap-0.5 text-left outline-none hover:underline focus-visible:underline"
                onClick={() => setOpen(type)}
              >
                <span className="truncate font-[550] text-foreground">
                  {type.title}
                </span>
                <span className="truncate text-(--fr-text-muted) text-[11px]">
                  {bookingLengthWords(type.minutes)} ·{" "}
                  {type.price > 0
                    ? formatPrice(type.price, data.currency)
                    : "Free"}{" "}
                  · /book/{type.slug}
                </span>
              </button>
              {type.upcoming > 0 && (
                <span className="text-(--fr-text-muted) text-[11px] tabular-nums">
                  {type.upcoming} to come
                </span>
              )}
              {type.status === "hidden" ? (
                <Badge variant="neutral">Hidden</Badge>
              ) : type.price > 0 && !data.checkout ? (
                <Badge variant="warning">Needs Stripe</Badge>
              ) : (
                <Badge variant="success">On</Badge>
              )}
              {type.status === "active" && (
                <Button variant="ghost" size="icon" asChild>
                  <a
                    href={`/book/${encodeURIComponent(type.slug)}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${type.title}'s booking page`}
                  >
                    <ExternalLink />
                  </a>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <TypeDialog
          key={open === "new" ? "new" : open.id}
          type={open === "new" ? null : open}
          currency={data.currency}
          checkout={data.checkout}
          readOnly={readOnly}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
