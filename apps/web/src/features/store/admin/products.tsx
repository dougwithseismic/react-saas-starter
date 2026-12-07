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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ImageOff, Plus, ShoppingBag } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { ClickableRow, EmptyRow, ListToolbar, Pager } from "../../admin/list";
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

export default function AdminStoreProductsPage() {
  const search = useSearch({ from: "/admin/store" });
  const navigate = useNavigate({ from: "/admin/store" });
  const readOnly = useReadOnly();
  const currency = useCurrency();
  const [creating, setCreating] = useState(false);
  const page = search.page ?? 1;
  const query = useQuery(
    adminProductsOptions({ q: search.q, status: search.status, page }),
  );
  const data = query.data;
  const filtered = !!(search.q || search.status);
  const empty = data && data.counts.all === 0 && !search.q;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Store"
        total={data?.counts.all}
        search={search.q}
        searchLabel="Search products"
        onSearch={
          empty
            ? undefined
            : (q) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    q: q || undefined,
                    page: undefined,
                  }),
                })
        }
        titleOnPhones={false}
      >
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
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid gap-3 px-5 pt-4 empty:hidden">
          <StorePagesAlert />
          <SamplesNotice />
        </div>
        {query.isError ? (
          <div className="p-5">
            <QueryError error={query.error} retry={() => query.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : empty ? (
          <EmptyState onNew={() => setCreating(true)} readOnly={readOnly} />
        ) : (
          <>
            <div className="overflow-x-auto px-5 pt-4 pb-1">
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
                        value === "all" ? undefined : (value as ProductStatus),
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
                  <SegmentedItem key={status} value={status} className="px-2.5">
                    {productStatusLabels[status]}{" "}
                    <span className="tabular-nums opacity-70">
                      {data.counts[status]}
                    </span>
                  </SegmentedItem>
                ))}
              </Segmented>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right max-md:hidden">
                    Variants
                  </TableHead>
                  <TableHead className="text-right max-lg:hidden">
                    Stock
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.length === 0 ? (
                  <EmptyRow columns={5}>
                    {filtered ? "No product matches." : "No products here yet."}
                  </EmptyRow>
                ) : (
                  data.items.map((row) => (
                    <ClickableRow
                      key={row.id}
                      onActivate={() =>
                        void navigate({
                          to: "/admin/store/products/$productId",
                          params: { productId: row.id },
                        })
                      }
                    >
                      <TableCell className="max-w-0 w-[50%]">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Cover src={row.cover} />
                          <span className="grid min-w-0">
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                              <Link
                                to="/admin/store/products/$productId"
                                params={{ productId: row.id }}
                                className="truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                              >
                                {row.title}
                              </Link>
                              {row.sample && <SampleBadge />}
                            </span>
                            <Issues row={row} />
                          </span>
                        </span>
                      </TableCell>
                      <TableCell>
                        <ProductStatusBadge status={row.status} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {priceText(row.minPrice, row.maxPrice, currency)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums max-md:hidden">
                        {row.variants > 1 ? row.variants : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums max-lg:hidden">
                        {row.stock === null ? (
                          <span className="text-(--fr-text-muted)">
                            Not tracked
                          </span>
                        ) : row.stock === 0 ? (
                          <span className="text-(--fr-warning)">
                            Out of stock
                          </span>
                        ) : (
                          units(row.stock)
                        )}
                      </TableCell>
                    </ClickableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </>
        )}
      </div>
      {data && (
        <Pager
          page={page}
          pageSize={data.pageSize}
          total={data.total}
          onPage={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                page: next > 1 ? next : undefined,
              }),
            })
          }
        />
      )}
      <NewProductDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
