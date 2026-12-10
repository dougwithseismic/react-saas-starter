/*
 * The store's picks in a block's Style panel (PRD 93, part A): one product,
 * several in order (a hand-picked grid), or a category. Products are
 * searched as admins see them, drafts included, with their status, since a
 * draft shows nowhere until it's active.
 */
import {
  type AdminCategory,
  type AdminProductRow,
  productStatusLabels,
} from "@repo/contracts";
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PropertyRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
  adminCategoriesOptions,
  adminProductOptions,
  adminProductsOptions,
} from "./queries";

const none = "__none";

/** Categories as a list names them: "Clothing → T-shirts". */
export function categoryLabel(
  category: Pick<AdminCategory, "title" | "parentId">,
  all: Pick<AdminCategory, "id" | "title">[],
) {
  const parent = category.parentId
    ? all.find((each) => each.id === category.parentId)
    : undefined;
  return parent ? `${parent.title} → ${category.title}` : category.title;
}

/** Categories with each parent before the ones under it. */
export function categoryTree<T extends Pick<AdminCategory, "id" | "parentId">>(
  all: T[],
): T[] {
  const top = all.filter((category) => !category.parentId);
  return top.flatMap((parent) => [
    parent,
    ...all.filter((category) => category.parentId === parent.id),
  ]);
}

function useDebounced(value: string, wait = 200) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return settled;
}

/** A search over every product, in a popover. */
export function ProductSearch({
  trigger,
  exclude = [],
  onPick,
}: {
  trigger: ReactNode;
  exclude?: string[];
  onPick: (product: AdminProductRow) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const list = useQuery({
    ...adminProductsOptions({ q: q || undefined }),
    enabled: open,
  });
  const items = (list.data?.items ?? []).filter(
    (product) => !exclude.includes(product.id),
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" className="w-72 overflow-hidden p-0">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Search products"
            aria-label="Search products"
            className="text-[13px]!"
            value={text}
            onValueChange={setText}
          />
          <CommandList className="max-h-[min(320px,50vh)]">
            <CommandEmpty>
              {list.isPending
                ? "Loading…"
                : q
                  ? "No product matches."
                  : "No products yet. Add them in Admin → Store."}
            </CommandEmpty>
            {items.map((product) => (
              <CommandItem
                key={product.id}
                value={product.id}
                onSelect={() => {
                  onPick(product);
                  setOpen(false);
                  setText("");
                }}
              >
                <span className="min-w-0 flex-1 truncate">{product.title}</span>
                {product.status !== "active" && (
                  <span className="shrink-0 text-(--fr-text-muted) text-[11px]">
                    {productStatusLabels[product.status]}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const triggerClass =
  "flex h-7.5 w-full min-w-0 items-center gap-1.5 rounded-md bg-input pr-2 pl-[7px] text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

function ProductPick({
  label,
  value,
  empty = "Choose a product",
  onChange,
}: {
  label: string;
  value: string | undefined;
  empty?: string;
  onChange: (value: string | undefined) => void;
}) {
  const product = useQuery({
    ...adminProductOptions(value ?? ""),
    enabled: Boolean(value),
    retry: false,
  });
  const name = !value
    ? empty
    : product.data
      ? product.data.title
      : product.isPending
        ? "Loading…"
        : "Deleted product";
  return (
    <PropertyRow label={label}>
      <ProductSearch
        onPick={(picked) => onChange(picked.id)}
        trigger={
          <button
            type="button"
            aria-label={`${label}: ${name}`}
            className={triggerClass}
          >
            <span
              className={`min-w-0 flex-1 truncate ${product.data ? "" : "text-(--fr-input-placeholder)"}`}
            >
              {name}
            </span>
            {product.data && product.data.status !== "active" && (
              <span className="shrink-0 text-[11px]">
                {productStatusLabels[product.data.status]}
              </span>
            )}
            <ChevronDown className="size-2 shrink-0 text-muted-foreground" />
          </button>
        }
      />
      {value && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => onChange(undefined)}
        >
          <X />
        </Button>
      )}
    </PropertyRow>
  );
}

function ProductsPick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const products = useQueries({
    queries: value.map((id) => ({ ...adminProductOptions(id), retry: false })),
  });
  const move = (from: number, to: number) => {
    const next = [...value];
    const [item] = next.splice(from, 1);
    if (item === undefined) return;
    next.splice(to, 0, item);
    onChange(next);
  };
  return (
    <div className="grid gap-1 py-1.25 pl-2.5">
      <span className="text-label">{label}</span>
      {value.length === 0 && (
        <p className="text-(--fr-text-muted) text-[11px]">
          None yet. Add the products to show, in order.
        </p>
      )}
      <ol className="grid gap-0.5">
        {value.map((id, index) => {
          const product = products[index]?.data;
          const title = product
            ? product.title
            : products[index]?.isPending
              ? "Loading…"
              : "Deleted product";
          return (
            <li key={id} className="flex min-h-7 items-center gap-1">
              <span className="min-w-0 flex-1 truncate">
                {title}
                {product && product.status !== "active" && (
                  <span className="text-(--fr-text-muted) text-[11px]">
                    {" "}
                    · {productStatusLabels[product.status]}
                  </span>
                )}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Move ${title} up`}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Move ${title} down`}
                disabled={index === value.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${title}`}
                onClick={() => onChange(value.filter((each) => each !== id))}
              >
                <X />
              </Button>
            </li>
          );
        })}
      </ol>
      {value.length < 48 && (
        <ProductSearch
          exclude={value}
          onPick={(picked) => onChange([...value, picked.id])}
          trigger={
            <Button size="sm" variant="secondary" className="mt-1">
              <Plus />
              Add product
            </Button>
          }
        />
      )}
    </div>
  );
}

function CategoryPick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const list = useQuery(adminCategoriesOptions);
  const all = list.data?.categories ?? [];
  const known = !value || all.some((category) => category.id === value);
  return (
    <PropertyRow label={label}>
      <Select
        value={value ?? none}
        onValueChange={(next) => onChange(next === none ? undefined : next)}
        disabled={list.isPending}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder="Choose a category" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={none}>
            {all.length ? "Choose a category" : "No categories yet"}
          </SelectItem>
          {!known && value && (
            <SelectItem value={value}>Deleted category</SelectItem>
          )}
          {categoryTree(all).map((category) => (
            <SelectItem key={category.id} value={category.id}>
              {categoryLabel(category, all)}
              {category.status === "draft" ? " (draft)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </PropertyRow>
  );
}

export type StorePick = "product" | "products" | "category";

export function StorePickField({
  pick,
  label,
  empty,
  value,
  onChange,
}: {
  pick: StorePick;
  label: string;
  /** What an empty product pick means, when not "Choose a product". */
  empty?: string;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  if (pick === "products")
    return (
      <ProductsPick
        label={label}
        value={Array.isArray(value) ? value.map(String) : []}
        onChange={onChange}
      />
    );
  const text = typeof value === "string" && value ? value : undefined;
  return pick === "product" ? (
    <ProductPick label={label} value={text} empty={empty} onChange={onChange} />
  ) : (
    <CategoryPick label={label} value={text} onChange={onChange} />
  );
}
