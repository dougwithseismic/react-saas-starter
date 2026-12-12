/*
 * Admin → Store → Products (PRD 93, part A): every product with its cover,
 * status, price range, variants and stock, searched and filtered by status
 * in the URL. A product that can't go on sale yet says what it needs.
 */
import {
  type AdminProductRow,
  adminProductSchema,
  type ProductStatus,
  productStatuses,
  productStatusLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  PrefixedInput,
  Segmented,
  SegmentedItem,
  toast,
  EmptyState as UiEmptyState,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ImageOff, Plus, ShoppingBag } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { ListToolbar } from "../../admin/list";
import { slugify } from "../../admin/pages";
import { adminProductsOptions, refreshStore } from "../queries";
import {
  finalSlug,
  priceText,
  SampleBadge,
  SamplesNotice,
  StorePagesAlert,
  StoreTabs,
  typedSlug,
  useCurrency,
  useReadOnly,
} from "./shared";

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  return (
    <Badge
      variant={
        status === "active"
          ? "success"
          : status === "archived"
            ? "outline"
            : "neutral"
      }
    >
      {productStatusLabels[status]}
    </Badge>
  );
}

/** A product's first image, small, or a blank square. */
export function Cover({
  src,
  className,
}: {
  src: string | null;
  className?: string;
}) {
  return (
    <span
      className={`grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-(--fr-card-border) bg-muted ${className ?? ""}`}
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="size-full object-cover"
          loading="lazy"
        />
      ) : (
        <ImageOff className="size-3.5 text-(--fr-text-muted)" aria-hidden />
      )}
    </span>
  );
}

/** A new product: a title and an address. The rest is edited after. */
export function NewProductDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const ids = { title: useId(), slug: useId() };
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<{
    field: "title" | "slug";
    message: string;
  } | null>(null);
  const create = useMutation({
    mutationFn: () =>
      post("/api/admin/store/products", adminProductSchema, {
        title: title.trim(),
        slug: finalSlug(slug),
      }),
    onSuccess: (product) => {
      refreshStore();
      onOpenChange(false);
      void navigate({
        to: "/admin/store/products/$productId",
        params: { productId: product.id },
      });
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status === 409)
        setError({ field: "slug", message: failure.message });
      else if (failure instanceof ApiError && failure.status === 400)
        setError({
          field: /address/i.test(failure.message) ? "slug" : "title",
          message: failure.message,
        });
      else toast.error(failure.message);
    },
  });
  const reset = (next: boolean) => {
    if (!next) {
      setTitle("");
      setSlug("");
      setSlugEdited(false);
      setError(null);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim())
              return setError({ field: "title", message: "Enter a title" });
            if (!finalSlug(slug))
              return setError({ field: "slug", message: "Enter an address" });
            create.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New product</DialogTitle>
            <DialogDescription>
              It starts as a draft, so nobody sees it until you make it active.
              Add images, prices and options next.
            </DialogDescription>
          </div>
          <Field
            label="Title"
            htmlFor={ids.title}
            error={error?.field === "title" ? error.message : null}
          >
            <Input
              id={ids.title}
              autoFocus
              maxLength={200}
              value={title}
              aria-invalid={error?.field === "title" || undefined}
              onChange={(event) => {
                setTitle(event.target.value);
                if (!slugEdited) setSlug(slugify(event.target.value));
                setError(null);
              }}
            />
          </Field>
          <Field
            label="Address"
            htmlFor={ids.slug}
            error={error?.field === "slug" ? error.message : null}
          >
            <PrefixedInput
              id={ids.slug}
              prefix="/products/"
              maxLength={100}
              value={slug}
              spellCheck={false}
              aria-invalid={error?.field === "slug" || undefined}
              onBlur={() => setSlug(finalSlug(slug))}
              onChange={(event) => {
                setSlug(typedSlug(event.target.value));
                setSlugEdited(true);
                setError(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => reset(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create product
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EmptyState({
  onNew,
  readOnly,
}: {
  onNew: () => void;
  readOnly: boolean;
}) {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <ShoppingBag className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Sell products on your site
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        Add a product with its images, prices and options such as size or
        colour. Each one gets its own page at /products/…, laid out once in the
        editor, and shows in Product grid blocks anywhere on the site.
      </p>
      {!readOnly && (
        <Button onClick={onNew}>
          <Plus />
          New product
        </Button>
      )}
    </div>
  );
}

function Issues({ row }: { row: AdminProductRow }) {
  if (!row.issues.length || row.status === "active") return null;
  const list =
    row.issues.length === 1
      ? row.issues[0]
      : `${row.issues.slice(0, -1).join(", ")} and ${row.issues.at(-1)}`;
  return (
    <span className="block truncate text-(--fr-warning) text-[11px]">
      Needs {list}
    </span>
  );
}

const units = (count: number) => (count === 1 ? "1 unit" : `${count} units`);
const productCol = createDataTableColumnHelper<AdminProductRow>();

export default function AdminStoreProductsPage() {
  const search = useSearch({ from: "/admin/store" });
  const navigate = useNavigate({ from: "/admin/store" });
  const readOnly = useReadOnly();
  const currency = useCurrency();
  const [creating, setCreating] = useState(false);
  const [queryInput, setQueryInput] = useState(search.q ?? "");
  const page = search.page ?? 1;

  useEffect(() => {
    setQueryInput(search.q ?? "");
  }, [search.q]);

  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === (search.q ?? "")) return;
    if (!trimmed) {
      void navigate({
        search: (prev) => ({ ...prev, q: undefined, page: undefined }),
      });
      return;
    }
    const timer = setTimeout(() => {
      void navigate({
        search: (prev) => ({ ...prev, q: trimmed, page: undefined }),
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [queryInput, search.q, navigate]);

  const query = useQuery(
    adminProductsOptions({ q: search.q, status: search.status, page }),
  );
  const data = query.data;
  const filtered = !!(search.q || search.status);
  const empty = data && data.counts.all === 0 && !search.q;

  const columns = useMemo(
    () => [
      productCol.accessor("title", {
        header: "Product",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="flex min-w-0 max-w-96 items-center gap-2.5">
              <Cover src={item.cover} />
              <span className="grid min-w-0">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <Link
                    to="/admin/store/products/$productId"
                    params={{ productId: item.id }}
                    onClick={(event) => event.stopPropagation()}
                    className="truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                  >
                    {item.title}
                  </Link>
                  {item.sample && <SampleBadge />}
                </span>
                <Issues row={item} />
              </span>
            </span>
          );
        },
      }),
      productCol.accessor("status", {
        header: "Status",
        cell: (info) => <ProductStatusBadge status={info.getValue()} />,
      }),
      productCol.accessor((row) => row.minPrice ?? -1, {
        id: "price",
        header: "Price",
        cell: ({ row }) => (
          <span className="block whitespace-nowrap text-right tabular-nums">
            {priceText(row.original.minPrice, row.original.maxPrice, currency)}
          </span>
        ),
      }),
      productCol.accessor("variants", {
        header: "Variants",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue() > 1 ? info.getValue() : "—"}
          </span>
        ),
      }),
      productCol.accessor((row) => row.stock ?? -1, {
        id: "stock",
        header: "Stock",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="block whitespace-nowrap text-right tabular-nums">
              {item.stock === null ? (
                <span className="text-(--fr-text-muted)">Not tracked</span>
              ) : item.stock === 0 ? (
                <span className="text-(--fr-warning)">Out of stock</span>
              ) : (
                units(item.stock)
              )}
            </span>
          );
        },
      }),
    ],
    [currency],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Store" total={data?.counts.all} titleOnPhones={false}>
        <StoreTabs current="/admin/store" />
        {!readOnly && (
          <Button
            data-find="new.product"
            onClick={() => setCreating(true)}
            aria-label="New product"
          >
            <Plus />
            <span className="max-sm:hidden">New product</span>
          </Button>
        )}
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
        <div className="grid gap-4">
          <div className="grid gap-3 empty:hidden">
            <StorePagesAlert />
            <SamplesNotice />
          </div>
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : empty ? (
            <EmptyState onNew={() => setCreating(true)} readOnly={readOnly} />
          ) : (
            <DataTable
              data={data?.items ?? []}
              columns={columns}
              getRowId={(row) => row.id}
              ariaLabel="Products"
              searchPlaceholder="Search products…"
              searchLabel="Search products"
              searchValue={queryInput}
              onSearchChange={setQueryInput}
              loading={query.isPending || query.isFetching}
              manualPagination={
                data
                  ? {
                      page,
                      total: data.total,
                      pageSize: data.pageSize,
                      onPageChange: (next) =>
                        void navigate({
                          search: (prev) => ({
                            ...prev,
                            page: next > 1 ? next : undefined,
                          }),
                        }),
                    }
                  : undefined
              }
              toolbar={
                data ? (
                  <Segmented
                    type="single"
                    aria-label="Show"
                    className="w-auto min-w-max"
                    value={search.status ?? "all"}
                    onValueChange={(value) =>
                      value &&
                      void navigate({
                        search: (prev) => ({
                          ...prev,
                          status:
                            value === "all"
                              ? undefined
                              : (value as ProductStatus),
                          page: undefined,
                        }),
                      })
                    }
                  >
                    <SegmentedItem value="all" className="px-2.5">
                      All{" "}
                      <span className="tabular-nums opacity-70">
                        {data.counts.all}
                      </span>
                    </SegmentedItem>
                    {productStatuses.map((status) => (
                      <SegmentedItem
                        key={status}
                        value={status}
                        className="px-2.5"
                      >
                        {productStatusLabels[status]}{" "}
                        <span className="tabular-nums opacity-70">
                          {data.counts[status]}
                        </span>
                      </SegmentedItem>
                    ))}
                  </Segmented>
                ) : null
              }
              onRowClick={(row) =>
                void navigate({
                  to: "/admin/store/products/$productId",
                  params: { productId: row.id },
                })
              }
              emptyState={
                <UiEmptyState
                  icon={<ShoppingBag className="size-5" />}
                  title={
                    filtered ? "No product matches." : "No products here yet."
                  }
                />
              }
            />
          )}
        </div>
      </div>
      <NewProductDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
