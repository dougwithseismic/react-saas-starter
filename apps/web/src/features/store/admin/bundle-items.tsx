/*
 * A bundle's items in its editor (Admin → Store → a product, PRD 93, part
 * D1): search products and courses to add, set how many of each, fix a
 * variant or let the buyer pick, take items out, and see what the items
 * cost bought separately as you go. A bundle never holds a bundle (the
 * search leaves them out, and the server refuses one); the server checks
 * everything again on save. One plan can go in too (part D2): months of
 * it, prepaid, or its subscription, started at checkout.
 */
import {
  type AdminBundleItem,
  type BundleCandidates,
  bundleSaving,
  formatPrice,
  type PaidPlanId,
  paidPlanIds,
  planItemTitle,
  plans,
  storeLimits,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { bundleCandidatesOptions } from "../queries";
import { Cover } from "./products";

/** The buyer picks the variant: the select's value for no fixed one. */
const anyVariant = "any";

/** The term select's value for a plan that starts its subscription. */
const subscribes = "subscription";

/**
 * Live: a product's status other than active, a course's other than
 * published. A plan is always there to give.
 */
const offSale = (item: AdminBundleItem) =>
  item.kind === "plan"
    ? false
    : item.kind === "course"
      ? item.status !== "published"
      : item.status !== "active";

/** A bundle that starts its plan's subscription can't hold anything posted. */
export const postedWithSubscription = (items: AdminBundleItem[]) =>
  items.some((item) => item.kind === "plan" && (item.months ?? null) === null)
    ? items.filter(
        (item) => item.kind === "product" && item.productKind === "physical",
      )
    : [];

/**
 * What the items cost bought separately, as the editor stands: each
 * product's fixed variant, else its cheapest on sale, times how many. A
 * course adds nothing (it isn't sold on its own).
 */
export function draftSeparately(items: AdminBundleItem[]) {
  let total = 0;
  for (const item of items) {
    if (item.kind !== "product") continue;
    const pool = item.variantId
      ? item.variants.filter((variant) => variant.id === item.variantId)
      : item.variants.filter((variant) => variant.available);
    const prices = pool
      .map((variant) => variant.price)
      .filter((price): price is number => price !== null);
    const one = prices.length ? Math.min(...prices) : item.price;
    if (one !== null) total += one * item.quantity;
  }
  return total;
}

const fromProduct = (
  product: BundleCandidates["products"][number],
): AdminBundleItem => ({
  id: `new_${crypto.randomUUID()}`,
  kind: "product",
  productId: product.id,
  variantId: null,
  courseId: null,
  quantity: 1,
  title: product.title,
  variantTitle: "",
  productKind: product.kind,
  status: product.status,
  image: product.image,
  price: product.price,
  choice: product.variants.length > 1,
  variants: product.variants,
});

const fromCourse = (
  course: BundleCandidates["courses"][number],
): AdminBundleItem => ({
  id: `new_${crypto.randomUUID()}`,
  kind: "course",
  productId: null,
  variantId: null,
  courseId: course.id,
  quantity: 1,
  title: course.title,
  variantTitle: "",
  productKind: null,
  status: course.status,
  image: course.image,
  price: null,
  choice: false,
  variants: [],
});

/** A plan item, as the editor adds it: a month of the plan to start. */
const fromPlan = (
  plan: PaidPlanId,
  months: number | null,
): AdminBundleItem => ({
  id: `new_${crypto.randomUUID()}`,
  kind: "plan",
  productId: null,
  variantId: null,
  courseId: null,
  quantity: 1,
  title: planItemTitle(plan, months),
  variantTitle: "",
  productKind: null,
  status: "active",
  image: null,
  price: null,
  choice: false,
  variants: [],
  plan,
  months,
});

/** A plan item's plan, term and months. */
function PlanFields({
  item,
  disabled,
  onChange,
}: {
  item: AdminBundleItem;
  disabled: boolean;
  onChange: (change: Partial<AdminBundleItem>) => void;
}) {
  const monthsId = useId();
  const plan = item.plan ?? "pro";
  const months = item.months ?? null;
  const set = (next: { plan?: PaidPlanId; months?: number | null }) => {
    const given = {
      plan: next.plan ?? plan,
      months: next.months === undefined ? months : next.months,
    };
    onChange({ ...given, title: planItemTitle(given.plan, given.months) });
  };
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_7rem]">
      <Field label="Plan">
        <Select
          value={plan}
          disabled={disabled}
          onValueChange={(value) => set({ plan: value as PaidPlanId })}
        >
          <SelectTrigger aria-label="Plan in the bundle">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {paidPlanIds.map((id) => (
              <SelectItem key={id} value={id}>
                {plans[id].name} ({plans[id].price})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Term">
        <Select
          value={months === null ? subscribes : "months"}
          disabled={disabled}
          onValueChange={(value) =>
            set({ months: value === subscribes ? null : 1 })
          }
        >
          <SelectTrigger aria-label="Plan term">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="months">Months, prepaid</SelectItem>
            <SelectItem value={subscribes}>Starts the subscription</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {months === null ? (
        <span className="max-sm:hidden" />
      ) : (
        <Field label="Months" htmlFor={monthsId}>
          <Input
            id={monthsId}
            type="number"
            inputMode="numeric"
            min={1}
            max={storeLimits.planMonths}
            value={months}
            disabled={disabled}
            aria-label="Months of the plan"
            onChange={(event) => {
              const value = Math.round(Number(event.target.value));
              set({
                months: Math.min(
                  storeLimits.planMonths,
                  Math.max(1, Number.isFinite(value) ? value : 1),
                ),
              });
            }}
          />
        </Field>
      )}
    </div>
  );
}

function ItemRow({
  item,
  currency,
  disabled,
  onChange,
  onRemove,
}: {
  item: AdminBundleItem;
  currency: string;
  disabled: boolean;
  onChange: (change: Partial<AdminBundleItem>) => void;
  onRemove: () => void;
}) {
  const quantityId = useId();
  const what =
    item.kind === "plan"
      ? (item.months ?? null) === null
        ? "Plan · billed with the bundle, then renews"
        : "Plan · prepaid, then it ends"
      : item.kind === "course"
        ? "Course"
        : item.productKind === "digital"
          ? "Download"
          : "Ships";
  const one =
    item.kind === "product"
      ? draftSeparately([{ ...item, quantity: 1 }])
      : null;
  return (
    <li className="grid gap-2.5 border-(--fr-card-border) border-b pb-3 last:border-b-0 last:pb-0">
      <div className="flex min-w-0 items-center gap-3">
        <Cover src={item.image} className="size-10" />
        <span className="grid min-w-0 flex-1">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-[550] text-foreground">
              {item.title}
            </span>
            {offSale(item) && (
              <Badge variant="outline">
                {item.status === "deleted" ? "Deleted" : "Not live"}
              </Badge>
            )}
          </span>
          <span className="truncate text-(--fr-text-muted)">
            {what}
            {one !== null && one > 0 ? ` · ${formatPrice(one, currency)}` : ""}
          </span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={`Take ${item.title} out of the bundle`}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>
      {item.kind === "product" && (
        <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
          {item.variants.length > 1 ? (
            <Field label="Variant">
              <Select
                value={item.variantId ?? anyVariant}
                disabled={disabled}
                onValueChange={(value) => {
                  const fixed = item.variants.find(
                    (variant) => variant.id === value,
                  );
                  onChange({
                    variantId: fixed?.id ?? null,
                    variantTitle: fixed?.title ?? "",
                    choice: !fixed,
                  });
                }}
              >
                <SelectTrigger aria-label={`${item.title}: variant`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={anyVariant}>The buyer picks</SelectItem>
                  {item.variants.map((variant) => (
                    <SelectItem key={variant.id} value={variant.id}>
                      {variant.title || "Default"}
                      {variant.available ? "" : " (off sale)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : (
            <span className="max-sm:hidden" />
          )}
          <Field label="Quantity" htmlFor={quantityId}>
            <Input
              id={quantityId}
              type="number"
              inputMode="numeric"
              min={1}
              max={storeLimits.bundleQuantity}
              value={item.quantity}
              disabled={disabled}
              aria-label={`${item.title}: quantity`}
              onChange={(event) => {
                const value = Math.round(Number(event.target.value));
                onChange({
                  quantity: Math.min(
                    storeLimits.bundleQuantity,
                    Math.max(1, Number.isFinite(value) ? value : 1),
                  ),
                });
              }}
            />
          </Field>
        </div>
      )}
      {item.kind === "plan" && (
        <PlanFields item={item} disabled={disabled} onChange={onChange} />
      )}
    </li>
  );
}

/** Search products and courses to add. */
function AddItems({
  items,
  exclude,
  disabled,
  onAdd,
}: {
  items: AdminBundleItem[];
  exclude: string;
  disabled: boolean;
  onAdd: (item: AdminBundleItem) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [term, setTerm] = useState("");
  // The search runs once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const found = useQuery({
    ...bundleCandidatesOptions(term, exclude),
    enabled: !disabled && term.length > 0,
  });
  const full = items.length >= storeLimits.bundleItems;
  const has = (productId: string | null, courseId: string | null) =>
    items.some(
      (item) =>
        (productId && item.productId === productId && !item.variantId) ||
        (courseId && item.courseId === courseId),
    );
  const products = (found.data?.products ?? []).filter(
    (product) => !has(product.id, null),
  );
  const courses = (found.data?.courses ?? []).filter(
    (course) => !has(null, course.id),
  );
  const add = (item: AdminBundleItem) => {
    onAdd(item);
    setTyped("");
    setTerm("");
  };
  const hasPlan = items.some((item) => item.kind === "plan");
  return (
    <div className="grid gap-2">
      <Field
        label="Add an item"
        htmlFor={id}
        hint={
          full
            ? `A bundle holds ${storeLimits.bundleItems} items at most.`
            : "Search products by name or SKU, and courses by name. Bundles can't go in a bundle."
        }
      >
        <Input
          id={id}
          type="search"
          value={typed}
          disabled={disabled || full}
          placeholder="Search products and courses"
          autoComplete="off"
          onChange={(event) => setTyped(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || full || hasPlan}
          onClick={() => add(fromPlan("pro", 1))}
        >
          <Plus />
          Add a plan
        </Button>
        <span className="text-muted-foreground">
          {hasPlan
            ? "A bundle gives one plan."
            : "Months of a plan, prepaid, or its subscription, started at checkout."}
        </span>
      </div>
      {term && found.data && (
        <ul aria-label="Products and courses to add" className="grid gap-1.5">
          {products.length === 0 && courses.length === 0 && (
            <li className="text-muted-foreground">Nothing matches “{term}”.</li>
          )}
          {products.slice(0, 8).map((product) => (
            <li key={product.id} className="flex min-w-0 items-center gap-3">
              <Cover src={product.image} />
              <span className="min-w-0 flex-1 truncate text-foreground">
                {product.title}
                <span className="text-(--fr-text-muted)">
                  {" "}
                  · {product.kind === "digital" ? "Download" : "Product"}
                  {product.status === "draft" ? " · Draft" : ""}
                </span>
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={full}
                aria-label={`Add ${product.title}`}
                onClick={() => add(fromProduct(product))}
              >
                <Plus />
                Add
              </Button>
            </li>
          ))}
          {courses.slice(0, 5).map((course) => (
            <li key={course.id} className="flex min-w-0 items-center gap-3">
              <Cover src={course.image} />
              <span className="min-w-0 flex-1 truncate text-foreground">
                {course.title}
                <span className="text-(--fr-text-muted)">
                  {" "}
                  · Course
                  {course.status === "published" ? "" : " · Not published"}
                </span>
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={full}
                aria-label={`Add ${course.title}`}
                onClick={() => add(fromCourse(course))}
              >
                <Plus />
                Add
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BundleItemsEditor({
  items,
  onChange,
  exclude,
  price,
  currency,
  disabled,
  error,
}: {
  items: AdminBundleItem[];
  onChange: (items: AdminBundleItem[]) => void;
  /** The bundle itself, never one of its own items. */
  exclude: string;
  /** The bundle's own price. */
  price: number | null;
  currency: string;
  disabled: boolean;
  error: string | null;
}) {
  const separately = draftSeparately(items);
  const saving = bundleSaving(price, separately);
  const posted = postedWithSubscription(items);
  return (
    <div className="grid gap-4">
      {items.length === 0 ? (
        <p className="text-muted-foreground">
          Nothing in it yet. Add products, downloads, courses and a plan below.
        </p>
      ) : (
        <ul aria-label="Items in the bundle" className="grid gap-3">
          {items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              currency={currency}
              disabled={disabled}
              onChange={(change) =>
                onChange(
                  items.map((each) =>
                    each.id === item.id ? { ...each, ...change } : each,
                  ),
                )
              }
              onRemove={() =>
                onChange(items.filter((each) => each.id !== item.id))
              }
            />
          ))}
        </ul>
      )}
      {posted.length > 0 && (
        <p role="alert" className="text-[12px] text-destructive">
          {posted.map((item) => item.title).join(", ")}{" "}
          {posted.length === 1 ? "is" : "are"} posted: a bundle that starts a
          subscription can't hold anything to post. Give months of the plan
          instead, or take {posted.length === 1 ? "it" : "them"} out.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[12px] text-destructive">
          {error}
        </p>
      )}
      <AddItems
        items={items}
        exclude={exclude}
        disabled={disabled}
        onAdd={(item) => onChange([...items, item])}
      />
      <div
        className="grid gap-0.5 rounded-(--fr-radius) bg-(--fr-input) px-3 py-2.5"
        aria-live="polite"
      >
        <span className="text-foreground">
          If bought separately:{" "}
          <span className="font-[550] tabular-nums">
            {formatPrice(separately, currency)}
          </span>
        </span>
        <span className="text-muted-foreground">
          {saving !== null && price !== null
            ? `Buyers see it struck through by the bundle's price: they save ${formatPrice(saving - price, currency)}.`
            : "Worked out from the items' prices today. Buyers see it only when it's more than the bundle's price."}
        </span>
      </div>
    </div>
  );
}
