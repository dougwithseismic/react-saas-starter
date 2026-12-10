/*
 * Admin → Store → Categories (PRD 93, part A): the shop's categories in
 * order, top level and one level under, each with its page at /shop/….
 * Move them up and down; open one to edit it and arrange its products.
 */
import {
  type AdminCategory,
  adminCategoryListSchema,
  adminCategorySchema,
  type CategoryInput,
  categoryInputSchema,
  categoryPath,
  type ProductStatus,
  productStatusLabels,
  type StoreSort,
  storeLimits,
  storeSortLabels,
  storeSorts,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useBlocker, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  FolderTree,
  Plus,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { ClickableRow, EmptyRow, ListToolbar } from "../../admin/list";
import { slugify } from "../../admin/pages";
import { PageDesign } from "../../designs/design-card";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import { categoryTree, ProductSearch } from "../pick-field";
import {
  adminCategoriesOptions,
  adminProductsOptions,
  refreshStore,
} from "../queries";
import { categoryDesignKind } from "./design-kinds";
import { Cover } from "./products";
import {
  finalSlug,
  GroupField,
  ImageField,
  SampleBadge,
  SamplesNotice,
  StorePagesAlert,
  StoreTabs,
  typedSlug,
  useReadOnly,
} from "./shared";

const blank: Required<Omit<CategoryInput, "productIds" | "baseUpdatedAt">> & {
  productIds: string[];
} = {
  title: "",
  slug: "",
  description: "",
  image: "",
  parentId: null,
  status: "active",
  sort: "manual",
  seoTitle: "",
  seoDescription: "",
  productIds: [],
};
type Draft = typeof blank;

const fromCategory = (category: AdminCategory): Draft => ({
  title: category.title,
  slug: category.slug,
  description: category.description,
  image: category.image,
  parentId: category.parentId,
  status: category.status,
  sort: category.sort,
  seoTitle: category.seoTitle,
  seoDescription: category.seoDescription,
  productIds: category.productIds,
});

const top = "__top";

/** A category's products, in its order, with buttons to rearrange them. */
function CategoryProducts({
  categoryId,
  ids,
  onChange,
}: {
  categoryId: string | null;
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  // What's in it now, all at once in its order; products added since come
  // from the search.
  const saved = useQuery({
    ...adminProductsOptions({ category: categoryId ?? undefined }),
    enabled: !!categoryId,
  });
  const [added, setAdded] = useState<
    Record<
      string,
      { title: string; cover: string | null; status: ProductStatus }
    >
  >({});
  const known = useMemo(() => {
    const map = new Map<
      string,
      { title: string; cover: string | null; status: ProductStatus }
    >(
      (saved.data?.items ?? []).map((row) => [
        row.id,
        { title: row.title, cover: row.cover, status: row.status },
      ]),
    );
    for (const [id, row] of Object.entries(added)) map.set(id, row);
    return map;
  }, [saved.data, added]);
  const [said, setSaid] = useState("");
  const move = (from: number, to: number) => {
    const next = [...ids];
    const [id] = next.splice(from, 1);
    if (id) next.splice(to, 0, id);
    onChange(next);
    setSaid(`Moved to position ${to + 1}`);
  };
  return (
    <div className="grid gap-2">
      {ids.length === 0 ? (
        <p className="text-muted-foreground">
          No products yet. Add them here or from a product's page.
        </p>
      ) : (
        <ol className="grid max-h-64 gap-1 overflow-y-auto rounded-lg border border-(--fr-card-border) p-1">
          {ids.map((id, index) => {
            const row = known.get(id);
            const name =
              row?.title ?? (saved.isPending ? "Loading…" : "A product");
            return (
              <li
                key={id}
                className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted"
              >
                <span className="w-5 text-right text-(--fr-text-muted) tabular-nums">
                  {index + 1}
                </span>
                <Cover src={row?.cover ?? null} className="size-6!" />
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {name}
                </span>
                {row && row.status !== "active" && (
                  <span className="text-(--fr-text-muted) text-[11px]">
                    {productStatusLabels[row.status]}
                  </span>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Move ${name} up`}
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Move ${name} down`}
                  disabled={index === ids.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Take ${name} out`}
                  onClick={() => {
                    onChange(ids.filter((each) => each !== id));
                    setSaid(`Took ${name} out`);
                  }}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
      {ids.length < storeLimits.source && (
        <span>
          <ProductSearch
            exclude={ids}
            onPick={(product) => {
              setAdded((current) => ({
                ...current,
                [product.id]: {
                  title: product.title,
                  cover: product.cover,
                  status: product.status,
                },
              }));
              onChange([...ids, product.id]);
              setSaid(`Added ${product.title}`);
            }}
            trigger={
              <Button variant="secondary" size="sm">
                <Plus />
                Add a product
              </Button>
            }
          />
        </span>
      )}
    </div>
  );
}

function CategoryDialog({
  category,
  open,
  all,
  onClose,
  readOnly,
}: {
  /** Null for a new one. */
  category: AdminCategory | null;
  open: boolean;
  all: AdminCategory[];
  onClose: () => void;
  readOnly: boolean;
}) {
  const ids = {
    title: useId(),
    slug: useId(),
    parent: useId(),
    sort: useId(),
    description: useId(),
    seoTitle: useId(),
    seoDescription: useId(),
  };
  const [draft, setDraft] = useState<Draft>(() =>
    category ? fromCategory(category) : blank,
  );
  // What the draft started from, to tell whether closing would lose edits.
  const [initial, setInitial] = useState(draft);
  const dirty = !readOnly && JSON.stringify(draft) !== JSON.stringify(initial);
  // Closing with unsaved edits asks first, where focus was when it asked.
  const [askingToClose, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  const askedFrom = useRef<HTMLElement | null>(null);
  const close = () => {
    if (asking) keepEditing();
    else if (dirty && !save.isPending) {
      askedFrom.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setAsking(true);
    } else onClose();
  };
  const keepEditing = () => {
    if (leaving.status === "blocked") leaving.reset();
    setAsking(false);
    const back = askedFrom.current;
    requestAnimationFrame(() => back?.isConnected && back.focus());
  };
  const [slugEdited, setSlugEdited] = useState(!!category);
  const [attempted, setAttempted] = useState(false);
  // The copy the draft was made from: a save from an older one is refused.
  const [base, setBase] = useState(category?.updatedAt);
  const [stale, setStale] = useState(false);
  const [problem, setProblem] = useState<{
    field: string;
    message: string;
  } | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setProblem(null);
  };
  const input = {
    ...draft,
    title: draft.title.trim(),
    slug: finalSlug(draft.slug),
  };
  const parsed = categoryInputSchema.safeParse(input);
  const issue = (field: string) =>
    problem?.field === field
      ? problem.message
      : attempted && !parsed.success
        ? (parsed.error.issues.find((each) => each.path[0] === field)
            ?.message ?? null)
        : null;
  const hasChildren =
    !!category && all.some((each) => each.parentId === category.id);
  const parents = all.filter(
    (each) => !each.parentId && each.id !== category?.id,
  );
  const save = useMutation({
    mutationFn: () =>
      category
        ? post(
            `/api/admin/store/categories/${encodeURIComponent(category.id)}`,
            adminCategorySchema,
            { ...input, baseUpdatedAt: base },
            "PUT",
          )
        : post("/api/admin/store/categories", adminCategorySchema, input),
    onSuccess: (saved) => {
      refreshStore();
      toast.success(category ? "Saved" : `Added “${saved.title}”`);
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "CONFLICT")
        setStale(true);
      else if (error instanceof ApiError && error.status === 409)
        setProblem({ field: "slug", message: error.message });
      else if (error instanceof ApiError && error.status === 400)
        setProblem({
          field: /parent|top-level|under/i.test(error.message)
            ? "parentId"
            : "form",
          message: error.message,
        });
      else toast.error(error.message);
    },
  });
  // Leaving the page with unsaved edits (its Page design's Edit design or
  // All designs) asks the same; closing the dialog stays on the page.
  const leaving = useBlocker({
    shouldBlockFn: ({ current, next }) => next.pathname !== current.pathname,
    disabled: !dirty || save.isPending,
    withResolver: true,
  });
  const asking = askingToClose || leaving.status === "blocked";
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  // Their copy replaces the draft, edits and all.
  const reload = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({ ...adminCategoriesOptions, staleTime: 0 }),
    onSuccess: (list) => {
      const fresh = list.categories.find((each) => each.id === category?.id);
      if (!fresh) {
        toast.error("This category was deleted.");
        onClose();
        return;
      }
      setDraft(fromCategory(fresh));
      setInitial(fromCategory(fresh));
      setBase(fresh.updatedAt);
      setStale(false);
      setProblem(null);
      setAttempted(false);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="w-[min(640px,calc(100%-32px))]">
        <form
          noValidate
          className="grid max-h-[80dvh] gap-4 overflow-y-auto px-0.5"
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (parsed.success) save.mutate();
          }}
        >
          <div className="grid gap-1 pr-8">
            <DialogTitle>
              {category ? `Edit “${category.title}”` : "New category"}
            </DialogTitle>
            <DialogDescription>
              Its page at /shop/… lists its products, laid out by the category
              page in the editor.
            </DialogDescription>
          </div>
          <fieldset disabled={readOnly} className="contents">
            <legend className="sr-only">Category</legend>
            {stale && (
              <Alert
                tone="danger"
                title="Not saved"
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={reload.isPending}
                    onClick={() => reload.mutate()}
                  >
                    Reload
                  </Button>
                }
              >
                Someone else saved this category. Reload to see their changes.
                Reloading replaces your unsaved changes.
              </Alert>
            )}
            {problem?.field === "form" && (
              <p role="alert" className="text-[12px] text-destructive">
                {problem.message}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title" htmlFor={ids.title} error={issue("title")}>
                <Input
                  id={ids.title}
                  autoFocus
                  value={draft.title}
                  maxLength={storeLimits.title}
                  aria-invalid={!!issue("title") || undefined}
                  onChange={(event) => {
                    set("title", event.target.value);
                    if (!slugEdited) set("slug", slugify(event.target.value));
                  }}
                />
              </Field>
              <Field label="Address" htmlFor={ids.slug} error={issue("slug")}>
                <PrefixedInput
                  id={ids.slug}
                  prefix="/shop/"
                  value={draft.slug}
                  maxLength={storeLimits.slug}
                  spellCheck={false}
                  aria-invalid={!!issue("slug") || undefined}
                  onChange={(event) => {
                    set("slug", typedSlug(event.target.value));
                    setSlugEdited(true);
                  }}
                  onBlur={() => set("slug", finalSlug(draft.slug))}
                />
              </Field>
              <Field
                label="Under"
                htmlFor={ids.parent}
                hint={
                  hasChildren
                    ? "It has categories under it, so it stays at the top."
                    : undefined
                }
                error={issue("parentId")}
              >
                <Select
                  value={draft.parentId ?? top}
                  disabled={hasChildren}
                  onValueChange={(value) =>
                    set("parentId", value === top ? null : value)
                  }
                >
                  <SelectTrigger id={ids.parent}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={top}>Nothing (top level)</SelectItem>
                    {parents.map((parent) => (
                      <SelectItem key={parent.id} value={parent.id}>
                        {parent.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <GroupField label="Status">
                <Segmented
                  type="single"
                  aria-label="Status"
                  value={draft.status}
                  onValueChange={(value) =>
                    value && set("status", value as Draft["status"])
                  }
                >
                  <SegmentedItem value="active">Active</SegmentedItem>
                  <SegmentedItem value="draft">Draft</SegmentedItem>
                </Segmented>
              </GroupField>
            </div>
            <Field
              label="Description"
              htmlFor={ids.description}
              optional
              hint="Shown at the top of its page."
            >
              <MarkdownEditor
                id={ids.description}
                kind="category-description"
                label="Description"
                self={category ? categoryPath(category.slug) : undefined}
                value={draft.description}
                limit={storeLimits.description}
                readOnly={readOnly}
                minHeight={120}
                onChange={(markdown) => set("description", markdown)}
              />
            </Field>
            <ImageField
              label="Image"
              hint="Shown on its card in Category list blocks."
              value={draft.image}
              onChange={(value) => set("image", value)}
            />
            <Field label="Products are sorted" htmlFor={ids.sort}>
              <Select
                value={draft.sort}
                onValueChange={(value) => set("sort", value as StoreSort)}
              >
                <SelectTrigger id={ids.sort} className="max-w-60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {storeSorts.map((sort) => (
                    <SelectItem key={sort} value={sort}>
                      {sort === "manual"
                        ? "In the order below"
                        : storeSortLabels[sort]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <GroupField label="Products">
              <CategoryProducts
                categoryId={category?.id ?? null}
                ids={draft.productIds}
                onChange={(next) => set("productIds", next)}
              />
            </GroupField>
            {/* Saved on its own (PRD 156, part A2), not with the form. */}
            <GroupField label="Page design">
              <PageDesign
                kind={categoryDesignKind}
                item={category}
                extra={undefined}
              />
            </GroupField>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Title in search"
                htmlFor={ids.seoTitle}
                optional
                hint={`${draft.seoTitle.length} / ${storeLimits.seoTitle}`}
              >
                <Input
                  id={ids.seoTitle}
                  value={draft.seoTitle}
                  maxLength={storeLimits.seoTitle}
                  placeholder={draft.title}
                  onChange={(event) => set("seoTitle", event.target.value)}
                />
              </Field>
              <Field
                label="Description in search"
                htmlFor={ids.seoDescription}
                optional
                hint={`${draft.seoDescription.length} / ${storeLimits.seoDescription}`}
              >
                <Input
                  id={ids.seoDescription}
                  value={draft.seoDescription}
                  maxLength={storeLimits.seoDescription}
                  onChange={(event) =>
                    set("seoDescription", event.target.value)
                  }
                />
              </Field>
            </div>
          </fieldset>
          <DialogFooter>
            {asking ? (
              <div
                role="alert"
                className="flex w-full flex-wrap items-center gap-2 rounded-md bg-(--fr-input) px-3 py-2"
              >
                <TriangleAlert
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-warning"
                />
                <p className="min-w-0 flex-1 text-foreground">
                  You have unsaved changes. Close without saving them?
                </p>
                <Button
                  ref={keep}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={keepEditing}
                >
                  Keep editing
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  onClick={
                    leaving.status === "blocked" ? leaving.proceed : onClose
                  }
                >
                  Close without saving
                </Button>
              </div>
            ) : (
              <>
                <Button variant="secondary" type="button" onClick={close}>
                  {readOnly ? "Close" : "Cancel"}
                </Button>
                {!readOnly && (
                  <Button type="submit" loading={save.isPending}>
                    {category ? "Save" : "Add category"}
                  </Button>
                )}
              </>
            )}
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
        <FolderTree className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Group products into categories
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        Each category gets a page at /shop/… listing its products, and can hold
        categories of its own one level down. Visitors browse them with the
        Category list block.
      </p>
      {!readOnly && (
        <Button onClick={onNew}>
          <Plus />
          New category
        </Button>
      )}
    </div>
  );
}

export default function AdminStoreCategoriesPage() {
  const readOnly = useReadOnly();
  const query = useQuery(adminCategoriesOptions);
  // The category open in the editor is in the address (?category=…), so
  // a link from elsewhere (the media library's Used on) opens it.
  const search = useSearch({ from: "/admin/store/categories" });
  const navigate = useNavigate({ from: "/admin/store/categories" });
  const [deleting, setDeleting] = useState<AdminCategory | null>(null);
  const all = query.data?.categories ?? [];
  const tree = categoryTree(all);
  const editing =
    search.category === "new"
      ? "new"
      : (all.find((each) => each.id === search.category) ?? null);
  const setEditing = (category: AdminCategory | "new" | null) =>
    void navigate({
      search: {
        category: category === "new" ? "new" : (category?.id ?? undefined),
      },
      replace: category === null,
    });
  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      post(
        "/api/admin/store/category-order",
        adminCategoryListSchema,
        { ids },
        "PUT",
      ),
    onSuccess: () => refreshStore(),
    onError: (error) => toast.error(error.message),
  });
  const destroy = useMutation({
    mutationFn: (id: string) =>
      remove(`/api/admin/store/categories/${encodeURIComponent(id)}`),
    onSuccess: () => {
      refreshStore();
      toast.success("Category deleted");
    },
    onError: (error) => toast.error(error.message),
  });
  /**
   * Swaps a category with the one before or after it among its siblings,
   * sending that level's whole new order.
   */
  const move = (category: AdminCategory, by: -1 | 1) => {
    const siblings = tree.filter((each) => each.parentId === category.parentId);
    const at = siblings.findIndex((each) => each.id === category.id);
    const other = siblings[at + by];
    if (!other) return;
    reorder.mutate(
      siblings.map((each) =>
        each.id === category.id
          ? other.id
          : each.id === other.id
            ? category.id
            : each.id,
      ),
    );
  };
  const siblingsOf = (category: AdminCategory) =>
    tree.filter((each) => each.parentId === category.parentId);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Store"
        total={all.length || undefined}
        titleOnPhones={false}
      >
        <StoreTabs current="/admin/store/categories" />
        {!readOnly && (
          <Button onClick={() => setEditing("new")} aria-label="New category">
            <Plus />
            <span className="max-sm:hidden">New category</span>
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
        ) : query.isPending ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : all.length === 0 ? (
          <EmptyState onNew={() => setEditing("new")} readOnly={readOnly} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                <TableHead className="max-md:hidden">Address</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Products</TableHead>
                <TableHead className="w-28">
                  <span className="sr-only">Order and actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tree.length === 0 ? (
                <EmptyRow columns={5}>No categories.</EmptyRow>
              ) : (
                tree.map((category) => {
                  const siblings = siblingsOf(category);
                  const at = siblings.findIndex(
                    (each) => each.id === category.id,
                  );
                  return (
                    <ClickableRow
                      key={category.id}
                      onActivate={() => setEditing(category)}
                    >
                      <TableCell className="max-w-0 w-[45%]">
                        <span
                          className={`flex min-w-0 items-center gap-2.5 ${category.parentId ? "pl-6" : ""}`}
                        >
                          <Cover src={category.image || null} />
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="truncate font-[550] text-foreground">
                              {category.title}
                            </span>
                            {category.sample && <SampleBadge />}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground max-md:hidden">
                        {categoryPath(category.slug)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            category.status === "active" ? "success" : "neutral"
                          }
                        >
                          {category.status === "active" ? "Active" : "Draft"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {category.productIds.length}
                      </TableCell>
                      <TableCell>
                        {!readOnly && (
                          <span className="flex justify-end gap-0.5">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Move ${category.title} up`}
                              disabled={at === 0 || reorder.isPending}
                              onClick={() => move(category, -1)}
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Move ${category.title} down`}
                              disabled={
                                at === siblings.length - 1 || reorder.isPending
                              }
                              onClick={() => move(category, 1)}
                            >
                              <ArrowDown />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Delete ${category.title}`}
                              onClick={() => setDeleting(category)}
                            >
                              <Trash2 />
                            </Button>
                          </span>
                        )}
                      </TableCell>
                    </ClickableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
      </div>
      {editing && (
        <CategoryDialog
          key={editing === "new" ? "new" : editing.id}
          open
          category={editing === "new" ? null : editing}
          all={all}
          readOnly={readOnly}
          onClose={() => setEditing(null)}
        />
      )}
      <AlertDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Its page at {deleting ? categoryPath(deleting.slug) : ""} stops
            working. Its products stay in the store
            {deleting && all.some((each) => each.parentId === deleting.id)
              ? ", and the categories under it move to the top level"
              : ""}
            . This can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                deleting &&
                destroy.mutate(deleting.id, {
                  onSettled: () => setDeleting(null),
                })
              }
            >
              Delete category
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
