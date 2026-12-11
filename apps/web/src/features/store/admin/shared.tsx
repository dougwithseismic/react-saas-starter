/*
 * What Admin → Store's pages share (PRD 93, part A): the tabs between
 * products, categories and settings, the note that adds the two system
 * pages a shop needs, the template's sample products (PRD 98), and the
 * field an amount of money is typed in.
 */
import {
  currencySymbol,
  formatPrice,
  isReadOnly,
  moneyInput,
  moneyProblem,
  parseMoney,
  type StoreSamplesRemoved,
  storeArt,
  storeOverviewSchema,
  storeSamplesRemovedSchema,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  cn,
  Field,
  Input,
  PrefixedInput,
  tabTriggerClass,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Images, X } from "lucide-react";
import {
  type ComponentProps,
  type FocusEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { post, remove } from "../../../lib/api";
import { sessionOptions } from "../../auth/queries";
import { MediaPicker } from "../../media/picker";
import { refreshStore, storeOverviewOptions } from "../queries";

const tabs = [
  { to: "/admin/store", label: "Products" },
  { to: "/admin/store/orders", label: "Orders" },
  { to: "/admin/store/licenses", label: "Licenses" },
  { to: "/admin/store/categories", label: "Categories" },
  { to: "/admin/store/designs", label: "Designs" },
  { to: "/admin/store/discounts", label: "Discounts" },
  { to: "/admin/store/feeds", label: "Feeds" },
  { to: "/admin/store/settings", label: "Settings" },
] as const;
export type StoreTab = (typeof tabs)[number]["to"];

/**
 * Products, Orders, Licenses, Categories, Designs, Discounts, Feeds and
 * Settings, as links (each has its own address). On a phone they wrap onto
 * a second row rather than widening the page or hiding past its edge.
 */
export function StoreTabs({ current }: { current: StoreTab }) {
  return (
    <nav
      aria-label="Store"
      className="flex min-w-0 flex-wrap items-center gap-0.5 [&>a]:shrink-0"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          aria-current={tab.to === current ? "page" : undefined}
          activeOptions={{ exact: true, includeSearch: false }}
          className={tabTriggerClass}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Whether the person signed in can only look (the viewer role). */
export function useReadOnly() {
  const session = useQuery(sessionOptions);
  return isReadOnly(session.data?.user.role);
}

/** The shop's currency, GBP until the overview arrives. */
export function useCurrency() {
  const overview = useQuery(storeOverviewOptions);
  return overview.data?.settings.currency ?? "GBP";
}

/** A price range as a list shows it: "£12.00", "£12.00–£18.00" or "No price". */
export function priceText(
  min: number | null,
  max: number | null,
  currency: string,
) {
  if (min === null) return "No price";
  if (max === null || max === min) return formatPrice(min, currency);
  return `${formatPrice(min, currency)}–${formatPrice(max, currency)}`;
}

/**
 * A sample from the site template that nobody has edited (PRD 98): Remove
 * sample products deletes it. Editing it makes it the admin's, and the
 * badge goes.
 */
export function SampleBadge() {
  return (
    <Badge
      variant="outline"
      className="shrink-0"
      title="A sample from the site template. Edit it to keep it."
    >
      Sample
    </Badge>
  );
}

const counted = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
/** "12 products and 5 categories", leaving out a count of none. */
function sampleSummary({
  products,
  categories,
}: {
  products: number;
  categories: number;
}) {
  return [
    products && counted(products, "product", "products"),
    categories && counted(categories, "category", "categories"),
  ]
    .filter(Boolean)
    .join(" and ");
}

function removedMessage(result: StoreSamplesRemoved) {
  const kept = result.kept.products + result.kept.categories;
  const removed = sampleSummary(result.removed);
  return `${removed ? `Removed ${removed}` : "Nothing to remove"}${
    kept
      ? `. Kept ${counted(kept, "sample", "samples")} with your changes in them.`
      : ""
  }`;
}

/**
 * While the template's samples remain unedited, says so, and offers to
 * remove them all, asking first with the count. Viewers see the note
 * without the button; the server allows only admins anyway.
 */
export function SamplesNotice() {
  const overview = useQuery(storeOverviewOptions);
  const readOnly = useReadOnly();
  const [confirming, setConfirming] = useState(false);
  const removal = useMutation({
    mutationFn: () =>
      remove("/api/admin/store/samples", storeSamplesRemovedSchema),
    onSuccess: (result) => {
      refreshStore();
      toast.success(removedMessage(result));
    },
    onError: (error) => toast.error(error.message),
  });
  const samples = overview.data?.samples;
  if (!samples || samples.products + samples.categories === 0) return null;
  const summary = sampleSummary(samples);
  return (
    <>
      <Alert
        tone="info"
        title="Your store has sample products"
        action={
          !readOnly && (
            <Button
              size="sm"
              variant="secondary"
              loading={removal.isPending}
              onClick={() => setConfirming(true)}
            >
              Remove sample products
            </Button>
          )
        }
      >
        {summary} from the site template{" "}
        {samples.products + samples.categories === 1 ? "is" : "are"} marked
        Sample, to show how the shop looks. Edit one and it’s yours: removing
        the samples keeps it.
      </Alert>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>
            Remove{" "}
            {samples.products
              ? counted(samples.products, "sample product", "sample products")
              : counted(
                  samples.categories,
                  "sample category",
                  "sample categories",
                )}
            ?
          </AlertDialogTitle>
          <AlertDialogDescription>
            This deletes the {summary} marked Sample, and their pages stop
            working. Samples you’ve edited stay, as your own. This can’t be
            undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => removal.mutate()}>
              Remove sample products
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * What keeps store addresses from showing: the product or category page
 * missing or unpublished, and pages made at store addresses before the
 * store reserved them.
 */
export function StorePagesAlert() {
  return (
    <>
      <SystemPagesAlert />
      <ShadowingPagesAlert />
    </>
  );
}

/**
 * Pages made at /shop, /shop/… or /products/… before the store reserved
 * those addresses still show there, in front of the store. Each links to
 * its settings, to move it if the store should have the address.
 */
function ShadowingPagesAlert() {
  const overview = useQuery(storeOverviewOptions);
  const shadowing = overview.data?.shadowingPages ?? [];
  if (!shadowing.length) return null;
  return (
    <Alert
      tone="warning"
      title={
        shadowing.length === 1
          ? `A page is at ${shadowing[0]?.path}, so the store doesn't show there`
          : `${shadowing.length} pages are at store addresses, so the store doesn't show there`
      }
    >
      <p>
        They were made before the store used these addresses, and keep them. To
        show the store instead, give each a new address in its settings.
      </p>
      <ul className="mt-1 grid gap-0.5">
        {shadowing.map((page) => (
          <li key={page.id}>
            <Link to="/admin/pages/$pageId/edit" params={{ pageId: page.id }}>
              {page.title}
            </Link>{" "}
            at {page.path}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

/**
 * Adds the product and category pages when either is missing, and says
 * when one isn't published yet: without them products have no page.
 */
function SystemPagesAlert() {
  const overview = useQuery(storeOverviewOptions);
  const readOnly = useReadOnly();
  const add = useMutation({
    mutationFn: () => post("/api/admin/store/pages", storeOverviewSchema),
    onSuccess: () => {
      refreshStore();
      toast.success("Added the product and category pages");
    },
    onError: (error) => toast.error(error.message),
  });
  const pages = overview.data?.pages ?? [];
  if (!pages.length) return null;
  const missing = pages.filter((page) => !page.id);
  const unpublished = pages.filter((page) => page.id && !page.published);
  if (missing.length)
    return (
      <Alert
        tone="warning"
        title={
          missing.length === pages.length
            ? "Your site has no product or category page yet"
            : `Your site has no ${missing[0]?.kind} page yet`
        }
        action={
          !readOnly && (
            <Button
              size="sm"
              loading={add.isPending}
              onClick={() => add.mutate()}
            >
              Add {missing.length === 1 ? "it" : "them"}
            </Button>
          )
        }
      >
        Every product and category is shown through a page you design once in
        the editor. Until it's there, product addresses answer “not found”.
      </Alert>
    );
  if (unpublished.length)
    return (
      <Alert
        tone="info"
        title="Publish the store's pages to show products"
        action={unpublished.map((page) =>
          page.id ? (
            <Button key={page.kind} size="sm" variant="secondary" asChild>
              <Link to="/admin/pages/$pageId/edit" params={{ pageId: page.id }}>
                Open the {page.kind} page
              </Link>
            </Button>
          ) : null,
        )}
      >
        Design how every {unpublished.map((page) => page.kind).join(" and ")}{" "}
        looks in the editor, then publish. Until then visitors get “not found”.
      </Alert>
    );
  return null;
}

/**
 * An amount typed as the shop shows it ("12.50"), kept in minor units
 * (1250). What isn't an amount stays in the field, marked, and the last
 * amount that was stays the value; `onValidity` hears what's wrong with it
 * (moneyProblem), or null, so the form can say so and hold back a save.
 */
export function MoneyInput({
  value,
  currency,
  onChange,
  onValidity,
  onBlur,
  ...input
}: Omit<ComponentProps<"input">, "value" | "onChange" | "prefix"> & {
  value: number | null;
  currency: string;
  onChange: (value: number | null) => void;
  onValidity?: (problem: string | null) => void;
}) {
  const [text, setText] = useState(() => moneyInput(value, currency));
  const parsed = parseMoney(text, currency);
  const invalid = parsed === undefined;
  const problem = invalid ? moneyProblem(text, currency) : null;
  // A change from outside (a bulk set, a discard) shows; typing doesn't
  // reformat what's being typed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only outside changes
  useEffect(() => {
    if (parseMoney(text, currency) !== value)
      setText(moneyInput(value, currency));
  }, [value, currency]);
  const validity = useRef(onValidity);
  validity.current = onValidity;
  useEffect(() => {
    validity.current?.(problem);
  }, [problem]);
  useEffect(() => () => validity.current?.(null), []);
  return (
    <PrefixedInput
      prefix={currencySymbol(currency)}
      inputMode="decimal"
      autoComplete="off"
      value={text}
      aria-invalid={invalid || undefined}
      onChange={(event) => {
        setText(event.target.value);
        const next = parseMoney(event.target.value, currency);
        if (next !== undefined && next !== value) onChange(next);
      }}
      onBlur={(event: FocusEvent<HTMLInputElement>) => {
        if (!invalid) setText(moneyInput(parsed ?? null, currency));
        onBlur?.(event);
      }}
      {...input}
    />
  );
}

/**
 * An address as it's typed: lowercase letters, numbers and single hyphens,
 * with a hyphen allowed at the end until the field is left.
 */
export const typedSlug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-/, "")
    .slice(0, 100);
/** The address as saved: no hyphen at either end. */
export const finalSlug = (value: string) => value.replace(/^-+|-+$/g, "");

/** An image's address, typed or chosen from the media library. */
export function ImageField({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  return (
    <Field
      label={label}
      htmlFor={id}
      optional
      hint={hint}
      labelAction={
        !disabled && (
          <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
            <Images />
            Choose from library
          </Button>
        )
      }
    >
      <span className="flex items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md border border-(--fr-card-border) bg-muted">
          {value.trim() && (
            <img src={value} alt="" className="size-full object-cover" />
          )}
        </span>
        <Input
          id={id}
          value={value}
          disabled={disabled}
          placeholder="https://… or /image.webp"
          onChange={(event) => onChange(event.target.value)}
        />
        {value && !disabled && (
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => onChange("")}
          >
            <X />
          </Button>
        )}
      </span>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(asset) => onChange(asset.url)}
        bundled={storeArt}
        onPickBundled={(image) => onChange(image.src)}
      />
    </Field>
  );
}

/**
 * Words typed as chips: Enter or a comma adds one, Backspace in the empty
 * field takes the last away, and the same word twice (in any case) is only
 * kept once. With `onRename`, a chip's text is a button
 * that edits it in place (Enter or leaving keeps it, Escape doesn't).
 * `onChange` returning false keeps what was typed, for a list that can't
 * take it.
 */
export function TagInput({
  id,
  values,
  onChange,
  onRename,
  label,
  placeholder,
  max,
  maxLength = 40,
  disabled,
  invalid,
}: {
  id?: string;
  values: string[];
  onChange: (values: string[]) => unknown;
  /** Renames a chip in place; false refuses the new text. */
  onRename?: (from: string, to: string) => unknown;
  /** Names what the chips are, for their remove buttons: "value", "tag". */
  label: string;
  placeholder?: string;
  max: number;
  maxLength?: number;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ from: string; text: string } | null>(
    null,
  );
  const renaming = useRef<HTMLInputElement>(null);
  const editingFrom = editing?.from;
  useEffect(() => {
    if (editingFrom !== undefined) renaming.current?.select();
  }, [editingFrom]);
  const add = (raw: string) => {
    const words = raw
      .split(",")
      .map((word) => word.trim().slice(0, maxLength))
      .filter(Boolean);
    if (!words.length) return;
    const next = [...values];
    for (const word of words)
      if (
        next.length < max &&
        !next.some((each) => each.toLowerCase() === word.toLowerCase())
      )
        next.push(word);
    if (next.length !== values.length && onChange(next) === false) return;
    setText("");
  };
  const rename = () => {
    if (!editing) return;
    const to = editing.text.trim().slice(0, maxLength);
    if (to && to !== editing.from) {
      if (
        values.some(
          (each) =>
            each !== editing.from && each.toLowerCase() === to.toLowerCase(),
        )
      ) {
        toast.error(`There's already a ${label} called “${to}”.`);
        return;
      }
      if (onRename?.(editing.from, to) === false) return;
    }
    setEditing(null);
  };
  const full = values.length >= max;
  return (
    <div
      className={cn(
        "flex min-h-7.5 flex-wrap items-center gap-1 rounded-md bg-input px-1 py-0.75 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring",
        invalid && "ring-1 ring-destructive",
      )}
    >
      {values.map((value) =>
        editing?.from === value ? (
          <input
            key={value}
            ref={renaming}
            value={editing.text}
            maxLength={maxLength}
            aria-label={`Rename ${label} ${value}`}
            className="h-5.5 w-28 rounded-sm bg-button px-1.5 text-foreground outline-none ring-1 ring-ring"
            onChange={(event) =>
              setEditing({ from: value, text: event.target.value })
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                rename();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setEditing(null);
              }
            }}
            onBlur={rename}
          />
        ) : (
          <span
            key={value}
            className="inline-flex h-5.5 max-w-full items-center gap-0.5 rounded-sm bg-button pr-0.5 pl-1.5 text-foreground"
          >
            {onRename && !disabled ? (
              <button
                type="button"
                aria-label={`Rename ${label} ${value}`}
                title="Rename"
                className="truncate rounded-sm hover:underline"
                onClick={() => setEditing({ from: value, text: value })}
              >
                {value}
              </button>
            ) : (
              <span className="truncate">{value}</span>
            )}
            {!disabled && (
              <button
                type="button"
                aria-label={`Remove ${label} ${value}`}
                className="grid size-4.5 place-items-center rounded-sm text-(--fr-text-muted) hover:bg-muted hover:text-foreground"
                onClick={() =>
                  onChange(values.filter((each) => each !== value))
                }
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        ),
      )}
      {!disabled && (
        <input
          id={id}
          value={text}
          disabled={full}
          maxLength={maxLength * 4}
          aria-invalid={invalid || undefined}
          placeholder={full ? `At most ${max}` : placeholder}
          className="h-5.5 min-w-24 flex-1 bg-transparent px-1 text-(--fr-input-text) outline-none placeholder:text-(--fr-text-muted)"
          onChange={(event) => {
            if (event.target.value.includes(",")) add(event.target.value);
            else setText(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add(text);
            } else if (event.key === "Backspace" && !text && values.length)
              onChange(values.slice(0, -1));
          }}
          onBlur={() => add(text)}
        />
      )}
    </div>
  );
}

/**
 * A label for a group of controls (checkboxes, a segmented choice) as
 * Field draws one for a single control. Field without htmlFor wraps its
 * children in a label, which would name only the first of them.
 */
export function GroupField({
  label,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className={cn("grid min-w-0 gap-2", className)}>
      <legend className="mb-2 text-foreground">{label}</legend>
      {children}
      {hint && (
        <span className="text-[11px] text-muted-foreground leading-[1.5]">
          {hint}
        </span>
      )}
    </fieldset>
  );
}

/**
 * Which money fields hold something that isn't an amount, by name, with
 * what each says about it (moneyProblem).
 */
export function useValidity() {
  const [invalid, setInvalid] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const report = useCallback(
    (name: string) => (problem: string | null) =>
      setInvalid((current) => {
        if ((current.get(name) ?? null) === problem) return current;
        const next = new Map(current);
        if (problem === null) next.delete(name);
        else next.set(name, problem);
        return next;
      }),
    [],
  );
  return [invalid, report] as const;
}
