/*
 * Admin → Bookings → Packages (PRD 153, part B2): packages of sessions of
 * one booking type, such as "5 × 60-minute coaching" at a package price,
 * sold on /book through the store's checkout. Each has a name, its type,
 * how many sessions, a price, how many days its sessions last from the
 * purchase (or for good) and whether it's on sale. A package opens to its
 * buyers (its id in the URL): each one's sessions used and left, until
 * when, and its order, with a session to add or take off (audited). A
 * bought package can be switched off, not deleted. The read-only demo
 * sees it all, buyers as initials and emails masked (the server does
 * that), with every control off and saying why.
 */
import {
  type AdminBookingCredit,
  type AdminBookingPackage,
  type BookingCreditState,
  type BookingPackageInput,
  bookingCreditsLeftWords,
  bookingDayWords,
  bookingLimits,
  bookingPackageExpiryWords,
  bookingPackageInputSchema,
  bookingPackageWords,
  formatPrice,
  readOnlyMessage,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ConfirmAction,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Minus, Package, Pencil, Plus } from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { MoneyInput } from "../../store/admin/shared";
import {
  adjustBookingCredit,
  adminBookingPackageOptions,
  adminBookingPackagesKey,
  adminBookingPackagesOptions,
  adminBookingTypesOptions,
  createBookingPackage,
  deleteBookingPackage,
  saveBookingPackage,
} from "../queries";

type Draft = {
  title: string;
  typeId: string;
  sessions: string;
  price: number;
  expiryDays: string;
  active: boolean;
};

const blank: Draft = {
  title: "",
  typeId: "",
  sessions: "5",
  price: 0,
  expiryDays: "",
  active: true,
};

const draftOf = (pkg: AdminBookingPackage): Draft => ({
  title: pkg.title,
  typeId: pkg.typeId,
  sessions: String(pkg.sessions),
  price: pkg.price,
  expiryDays: pkg.expiryDays === null ? "" : String(pkg.expiryDays),
  active: pkg.status === "active",
});

/** A typed whole number, or NaN for the schema to refuse. */
const whole = (text: string) =>
  /^\s*\d+\s*$/.test(text) ? Number(text) : Number.NaN;

const inputOf = (draft: Draft): BookingPackageInput => ({
  title: draft.title,
  typeId: draft.typeId,
  sessions: whole(draft.sessions),
  price: draft.price,
  expiryDays: draft.expiryDays.trim() === "" ? null : whole(draft.expiryDays),
  status: draft.active ? "active" : "hidden",
});

const stateLabels: Record<BookingCreditState, string> = {
  paying: "Paying",
  active: "Active",
  used: "All booked",
  expired: "Ran out",
  refunded: "Refunded",
};
const stateVariants = {
  paying: "warning",
  active: "success",
  used: "neutral",
  expired: "neutral",
  refunded: "neutral",
} as const;

function PackageDialog({
  pkg,
  currency,
  checkout,
  readOnly,
  onClose,
}: {
  /** The package being changed; none for a new one. */
  pkg: AdminBookingPackage | null;
  currency: string;
  checkout: boolean;
  readOnly: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const types = useQuery(adminBookingTypesOptions);
  const [draft, setDraft] = useState<Draft>(() => (pkg ? draftOf(pkg) : blank));
  const [priceProblem, setPriceProblem] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const ids = {
    title: useId(),
    type: useId(),
    sessions: useId(),
    price: useId(),
    expiry: useId(),
    active: useId(),
  };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const parsed = bookingPackageInputSchema.safeParse(inputOf(draft));
  const issue = (field: string) =>
    tried && !parsed.success
      ? (parsed.error.issues.find((each) => each.path[0] === field)?.message ??
        null)
      : null;
  const done = (message: string) => {
    void client.invalidateQueries({ queryKey: adminBookingPackagesKey });
    toast.success(message);
    onClose();
  };
  const save = useMutation({
    mutationFn: (input: BookingPackageInput) =>
      pkg ? saveBookingPackage(pkg.id, input) : createBookingPackage(input),
    onSuccess: () =>
      done(pkg ? "Saved. /book shows it now." : "Added. /book shows it now."),
    onError: (failure) => toast.error(`Not saved: ${failure.message}`),
  });
  const remove = useMutation({
    mutationFn: () => deleteBookingPackage(pkg as AdminBookingPackage),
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
  const offTitle = readOnly ? readOnlyMessage : undefined;
  const typeRows = types.data?.types ?? [];
  const chosen = typeRows.find((type) => type.id === draft.typeId);
  const sessions = whole(draft.sessions);
  // Once bought, its sessions stay of the type they were bought as.
  const typeLocked = !!pkg && pkg.buyers > 0;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>{pkg ? pkg.title : "New package"}</DialogTitle>
        <DialogDescription>
          {pkg
            ? "Changes are what's sold from now on. Buyers keep the sessions, and the time to use them, they bought."
            : "Sessions of one type sold together, such as five coaching calls at a package price. Buyers book each one with no checkout."}
        </DialogDescription>
        <form
          onSubmit={submit}
          noValidate
          className="grid max-h-[65dvh] gap-4 overflow-y-auto pr-1"
        >
          <Field label="Name" htmlFor={ids.title} error={issue("title")}>
            <Input
              id={ids.title}
              value={draft.title}
              maxLength={bookingLimits.title}
              disabled={off}
              title={offTitle}
              placeholder="Five coaching calls"
              onChange={(event) => set("title", event.target.value)}
            />
          </Field>
          <Field
            label="Session"
            htmlFor={ids.type}
            hint={
              typeLocked
                ? "It's been bought, so its session stays. Add a new package for another."
                : "The booking type each session is."
            }
            error={issue("typeId")}
          >
            <Select
              value={draft.typeId}
              disabled={off || typeLocked}
              onValueChange={(value) => set("typeId", value)}
            >
              <SelectTrigger id={ids.type} title={offTitle}>
                <SelectValue placeholder="Choose a booking type" />
              </SelectTrigger>
              <SelectContent>
                {typeRows.map((type) => (
                  // A free session needs no package: shown, so it's not
                  // missed, but not chosen.
                  <SelectItem
                    key={type.id}
                    value={type.id}
                    disabled={type.price === 0}
                  >
                    {type.title}
                    {type.price === 0
                      ? " (free, so no package)"
                      : type.status === "hidden"
                        ? " (hidden)"
                        : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <Field
              label="Sessions"
              htmlFor={ids.sessions}
              hint={
                chosen && Number.isInteger(sessions) && sessions > 0
                  ? bookingPackageWords(sessions, chosen.minutes)
                  : `Up to ${bookingLimits.packageSessions}.`
              }
              error={issue("sessions")}
            >
              <Input
                id={ids.sessions}
                inputMode="numeric"
                value={draft.sessions}
                disabled={off}
                title={offTitle}
                onChange={(event) => set("sessions", event.target.value)}
              />
            </Field>
            <Field
              label="Price"
              htmlFor={ids.price}
              hint={
                checkout
                  ? "For all of them, paid once through your store's checkout."
                  : "Set up Stripe in Admin → Setup before this can be bought."
              }
              error={priceProblem ?? issue("price")}
            >
              <MoneyInput
                id={ids.price}
                value={draft.price}
                currency={currency}
                disabled={off}
                title={offTitle}
                onChange={(value) => set("price", value ?? 0)}
                onValidity={setPriceProblem}
              />
            </Field>
          </div>
          <Field
            label="Lasts, in days from purchase"
            htmlFor={ids.expiry}
            optional
            hint="Empty: its sessions don't run out. A session booked before then still happens."
            error={issue("expiryDays")}
          >
            <Input
              id={ids.expiry}
              inputMode="numeric"
              value={draft.expiryDays}
              disabled={off}
              title={offTitle}
              placeholder="90"
              onChange={(event) => set("expiryDays", event.target.value)}
            />
          </Field>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={ids.active} className="grid gap-0.5">
              <span className="text-foreground">On sale</span>
              <span className="text-[12px] text-muted-foreground">
                {draft.active
                  ? "People can buy it on /book while its session is on."
                  : "Off: nobody new can buy it. Buyers keep their sessions."}
              </span>
            </label>
            <Switch
              id={ids.active}
              checked={draft.active}
              disabled={off}
              title={offTitle}
              onCheckedChange={(on) => set("active", on)}
            />
          </div>
          <DialogFooter className="items-center justify-between">
            {pkg && !readOnly ? (
              pkg.buyers > 0 ? (
                <span className="text-[12px] text-muted-foreground">
                  Bought {pkg.buyers} time{pkg.buyers === 1 ? "" : "s"}: switch
                  it off instead of deleting it.
                </span>
              ) : (
                <ConfirmAction
                  title={`Delete ${pkg.title}?`}
                  description="It comes off /book. Nobody has bought it."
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
              <Button
                type="submit"
                loading={save.isPending}
                disabled={off}
                title={offTitle}
              >
                {pkg ? "Save" : "Add"}
              </Button>
            </span>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A session added to a buyer's package, or taken off. */
function AdjustButtons({
  packageId,
  buyer,
  readOnly,
}: {
  packageId: string;
  buyer: AdminBookingCredit;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const adjust = useMutation({
    mutationFn: (change: 1 | -1) => adjustBookingCredit(buyer.id, change),
    onSuccess: (data, change) => {
      client.setQueryData(adminBookingPackageOptions(packageId).queryKey, data);
      void client.invalidateQueries({ queryKey: adminBookingPackagesKey });
      toast.success(
        change > 0
          ? `Added a session for ${buyer.name}.`
          : `Took a session off ${buyer.name}'s package.`,
      );
    },
    onError: (failure) => toast.error(`Not changed: ${failure.message}`),
  });
  const active = buyer.state === "active" || buyer.state === "used";
  const why = readOnly
    ? readOnlyMessage
    : !active
      ? buyer.state === "refunded"
        ? "Its order was refunded, so its sessions were cancelled"
        : buyer.state === "expired"
          ? "Its sessions ran out"
          : "It isn't paid yet"
      : undefined;
  return (
    <span className="flex justify-end gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Take a session off ${buyer.name}'s package`}
        title={
          why ??
          (buyer.left < 1 ? "No sessions left to take off" : "Take one off")
        }
        disabled={readOnly || !active || buyer.left < 1 || adjust.isPending}
        onClick={() => adjust.mutate(-1)}
      >
        <Minus />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Add a session to ${buyer.name}'s package`}
        title={why ?? "Add one"}
        disabled={readOnly || !active || adjust.isPending}
        onClick={() => adjust.mutate(1)}
      >
        <Plus />
      </Button>
    </span>
  );
}

const buyerCol = createDataTableColumnHelper<AdminBookingCredit>();

function PackageBuyers({
  packageId,
  readOnly,
}: {
  packageId: string;
  readOnly: boolean;
}) {
  const query = useQuery(adminBookingPackageOptions(packageId));
  const data = query.data;

  const columns = useMemo(
    () => [
      buyerCol.accessor("name", {
        header: "Buyer",
        cell: ({ row }) => {
          const buyer = row.original;
          return (
            <span className="grid min-w-0 max-w-72 gap-0.5">
              <span className="truncate font-[550] text-foreground">
                {buyer.name}
              </span>
              <span className="truncate text-(--fr-text-muted) text-[11px]">
                {buyer.email}
                {buyer.orderNumber !== null && ` · Order #${buyer.orderNumber}`}
              </span>
            </span>
          );
        },
      }),
      buyerCol.accessor("left", {
        header: "Sessions",
        cell: ({ row }) => {
          const buyer = row.original;
          return (
            <span className="grid gap-0.5 tabular-nums">
              <span className="text-foreground">
                {buyer.left} of {buyer.sessions + buyer.added} left
              </span>
              <span className="text-(--fr-text-muted) text-[11px]">
                {buyer.used} booked
                {buyer.added !== 0 &&
                  ` · ${buyer.added > 0 ? `${buyer.added} added` : `${-buyer.added} taken off`}`}
                {buyer.voided > 0 && ` · ${buyer.voided} refunded`}
              </span>
            </span>
          );
        },
      }),
      buyerCol.accessor("expiresAt", {
        header: "Until",
        cell: (info) => {
          const expiresAt = info.getValue();
          return (
            <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
              {expiresAt
                ? bookingDayWords(
                    expiresAt,
                    Intl.DateTimeFormat().resolvedOptions().timeZone,
                    true,
                  )
                : "No end"}
            </span>
          );
        },
      }),
      buyerCol.accessor("state", {
        header: "Status",
        cell: (info) => (
          <Badge variant={stateVariants[info.getValue()]}>
            {stateLabels[info.getValue()]}
          </Badge>
        ),
      }),
      buyerCol.display({
        id: "actions",
        enableSorting: false,
        header: () => (
          <span className="sr-only">Add or take off a session</span>
        ),
        cell: ({ row }) => (
          <AdjustButtons
            packageId={packageId}
            buyer={row.original}
            readOnly={readOnly}
          />
        ),
      }),
    ],
    [packageId, readOnly],
  );

  if (query.isError)
    return (
      <div className="grid gap-3 p-5">
        <BackLink />
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  if (!data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const pkg = data.package;
  return (
    <div className="grid gap-4 p-5 max-sm:p-3">
      <div className="grid gap-1">
        <BackLink />
        <h2 className="font-[550] text-[15px] text-foreground">{pkg.title}</h2>
        <p className="text-(--fr-text-muted) text-[12px]">
          {bookingPackageWords(pkg.sessions, pkg.minutes)} of {pkg.typeTitle} ·{" "}
          {formatPrice(pkg.price, data.currency)} ·{" "}
          {bookingPackageExpiryWords(pkg.expiryDays)} · bought {pkg.buyers} time
          {pkg.buyers === 1 ? "" : "s"},{" "}
          {bookingCreditsLeftWords(pkg.creditsLeft)}
        </p>
      </div>
      <DataTable
        data={data.buyers}
        columns={columns}
        getRowId={(buyer) => buyer.id}
        ariaLabel={`${pkg.title} buyers`}
        pageSize={10}
        hideFooterWhenSinglePage
        searchPlaceholder="Search buyers…"
        searchLabel="Search buyers"
        globalFilterFn={(row, q) =>
          row.name.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q)
        }
        emptyState={
          <EmptyState
            icon={<Package className="size-5" />}
            title="Nobody has bought it yet."
            description="Buyers show here once they've paid."
          />
        }
      />
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/admin/bookings"
      search={{ tab: "packages" }}
      className="inline-flex items-center gap-1 justify-self-start text-[12px] text-tint hover:underline"
    >
      <ArrowLeft className="size-3.5" aria-hidden="true" />
      All packages
    </Link>
  );
}

export function BookingPackages({
  readOnly,
  packageId,
}: {
  readOnly: boolean;
  /** The package whose buyers are open, from the URL. */
  packageId?: string;
}) {
  const navigate = useNavigate({ from: "/admin/bookings" });
  const query = useQuery(adminBookingPackagesOptions);
  const [open, setOpen] = useState<AdminBookingPackage | "new" | null>(null);
  const data = query.data;
  if (packageId)
    return <PackageBuyers packageId={packageId} readOnly={readOnly} />;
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
  const full = data.packages.length >= bookingLimits.packages;
  return (
    <div className="mx-auto grid w-full max-w-180 gap-4 px-5 pt-6 pb-20 max-sm:px-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted-foreground">
          Sessions sold together on{" "}
          <a href="/book" className="text-tint hover:underline">
            your booking page
          </a>
          . Buyers book each one with no checkout.
        </p>
        <Button
          onClick={() => setOpen("new")}
          disabled={readOnly || full}
          title={
            readOnly
              ? readOnlyMessage
              : full
                ? `You can have ${bookingLimits.packages} packages at most`
                : undefined
          }
        >
          <Plus />
          New package
        </Button>
      </div>
      {data.packages.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-xl border border-(--fr-card-border) border-dashed px-5 py-12 text-center">
          <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
            <Package className="size-4 text-(--fr-component)" />
          </span>
          <h2 className="font-[550] text-[14px] text-foreground">
            No packages yet
          </h2>
          <p className="max-w-[420px] text-muted-foreground leading-[1.6]">
            Sell several sessions of one type at once, such as five coaching
            calls for the price of four. Buyers pay once, then book each session
            from what they have left.
          </p>
        </div>
      ) : (
        <ul className="grid divide-y divide-border rounded-xl border border-(--fr-card-border) bg-card shadow-card">
          {data.packages.map((pkg) => (
            <li
              key={pkg.id}
              className="flex items-center gap-3 px-3.5 py-3 max-sm:flex-wrap"
            >
              <button
                type="button"
                className="grid min-w-0 flex-1 gap-0.5 text-left outline-none hover:underline focus-visible:underline"
                onClick={() =>
                  void navigate({
                    search: { tab: "packages", package: pkg.id },
                  })
                }
              >
                <span className="truncate font-[550] text-foreground">
                  {pkg.title}
                </span>
                <span className="truncate text-(--fr-text-muted) text-[11px]">
                  {bookingPackageWords(pkg.sessions, pkg.minutes)} of{" "}
                  {pkg.typeTitle} · {formatPrice(pkg.price, data.currency)} ·{" "}
                  {bookingPackageExpiryWords(pkg.expiryDays)}
                </span>
              </button>
              <span className="text-(--fr-text-muted) text-[11px] tabular-nums">
                {pkg.buyers} bought · {pkg.creditsLeft} left
              </span>
              {pkg.status === "hidden" ? (
                <Badge variant="neutral">Off</Badge>
              ) : !data.checkout ? (
                <Badge variant="warning">Needs Stripe</Badge>
              ) : (
                <Badge variant="success">On sale</Badge>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Change ${pkg.title}`}
                onClick={() => setOpen(pkg)}
              >
                <Pencil />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <PackageDialog
          key={open === "new" ? "new" : open.id}
          pkg={open === "new" ? null : open}
          currency={data.currency}
          checkout={data.checkout}
          readOnly={readOnly}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
