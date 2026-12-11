/*
 * Admin → Store → a product (PRD 93, part A): its title and address,
 * images, prices, options and the variants they make, stock, status,
 * categories and how it looks in search and when shared. A bundle (part
 * D1) has its items instead of options, stock and a file. Everything saves
 * at once; leaving with unsaved changes asks first, and ⌘S saves.
 */
import {
  type AdminBump,
  type AdminBundleItem,
  type AdminProduct,
  activationIssues,
  activationMessage,
  adminProductSchema,
  bumpPriceProblem,
  formatPrice,
  instalmentKinds,
  instalmentProblem,
  isAccountKind,
  isListedKind,
  issuesLicenseKeys,
  normaliseVariants,
  type ProductInput,
  type ProductMedia,
  type ProductStatus,
  pagePath,
  plainText,
  productInputSchema,
  type productKinds,
  productPath,
  productStatusLabels,
  storeLimits,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  CheckboxField,
  Field,
  Input,
  PrefixedInput,
  RadioCards,
  Segmented,
  SegmentedItem,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Link,
  useBlocker,
  useNavigate,
  useParams,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  ExternalLink,
  FileDown,
  FlaskConical,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { PageDesignCard } from "../../designs/design-card";
import { LicenseSettingCard } from "../../licenses/product-setting";
import { ShareButton } from "../../links/share";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import { MediaPicker } from "../../media/picker";
import { categoryTree } from "../pick-field";
import {
  adminCategoriesOptions,
  adminProductOptions,
  adminStockAlertsOptions,
  refreshStore,
} from "../queries";
import { BumpEditor } from "./bump";
import { BundleItemsEditor } from "./bundle-items";
import { productDesignKind } from "./design-kinds";
import { MediaEditor } from "./media";
import { ProductStatusBadge } from "./products";
import {
  finalSlug,
  GroupField,
  ImageField,
  MoneyInput,
  TagInput,
  typedSlug,
  useCurrency,
  useReadOnly,
  useValidity,
} from "./shared";
import {
  type OptionDraft,
  type OptionRename,
  OptionsEditor,
  optionKey,
  StockInput,
  type VariantDraft,
  VariantsTable,
} from "./variants";

type Draft = {
  title: string;
  slug: string;
  description: string;
  status: ProductStatus;
  kind: (typeof productKinds)[number];
  media: ProductMedia[];
  price: number | null;
  compareAtPrice: number | null;
  seoTitle: string;
  seoDescription: string;
  shareImage: string;
  tags: string[];
  options: OptionDraft[];
  variants: VariantDraft[];
  trackStock: boolean;
  sellWhenOut: boolean;
  categoryIds: string[];
  /** A digital product's file, from the media library (part C). */
  download: string;
  /** A bundle's items, as its editor shows them (part D1). */
  bundleItems: AdminBundleItem[];
  /** A bundle's fair upgrade price floor (part D2); null is off. */
  upgradeFloor: number | null;
  /** The order bump it offers at checkout (PRD 126, part A1). */
  bump: AdminBump | null;
  /**
   * Its payment plan (PRD 126); null is none. The price is null while the
   * field is empty.
   */
  instalments: { payments: number; price: number | null } | null;
};

/** Whether a kind can be sold on a payment plan (PRD 126). */
const planKind = (kind: Draft["kind"]) =>
  (instalmentKinds as readonly string[]).includes(kind);

/** Options with values make combinations; one still being typed doesn't yet. */
const keyed = (options: OptionDraft[]) =>
  options
    .filter((option) => option.values.length > 0)
    .map((option) => ({ name: option.key, values: option.values }));

function fromProduct(product: AdminProduct): Draft {
  const options = product.options.map((option) => ({
    key: optionKey(),
    name: option.name,
    values: option.values,
  }));
  return {
    title: product.title,
    slug: product.slug,
    description: product.description,
    status: product.status,
    kind: product.kind,
    media: product.media,
    price: product.price,
    compareAtPrice: product.compareAtPrice,
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    shareImage: product.shareImage,
    tags: product.tags,
    options,
    variants: normaliseVariants(keyed(options), product.variants),
    trackStock: product.trackStock,
    sellWhenOut: product.sellWhenOut,
    categoryIds: product.categoryIds,
    download: product.download,
    bundleItems: product.bundle?.items ?? [],
    upgradeFloor: product.upgradeFloor ?? null,
    bump: product.bump ?? null,
    instalments: product.instalments ?? null,
  };
}

/**
 * What a draft saves as. `categories` is every category there is, once
 * loaded: one deleted since the product was opened drops out, so it never
 * holds back a save or marks the form as changed.
 */
function toInput(draft: Draft, categories?: { id: string }[]): ProductInput {
  const bundle = draft.kind === "bundle";
  return {
    ...draft,
    // A bundle's "was" is what its items cost separately, never typed.
    compareAtPrice: bundle ? null : draft.compareAtPrice,
    bundleItems: bundle
      ? draft.bundleItems.map(
          ({ productId, variantId, courseId, quantity, plan, months }) => ({
            productId,
            variantId,
            courseId,
            quantity,
            plan: plan ?? null,
            months: plan ? (months ?? null) : null,
          }),
        )
      : undefined,
    upgradeFloor: bundle ? draft.upgradeFloor : null,
    // A page is bought from its paywall, so it offers no bump.
    bump:
      draft.kind === "page"
        ? undefined
        : draft.bump
          ? {
              productId: draft.bump.productId,
              price: draft.bump.price,
              text: draft.bump.text.trim(),
            }
          : null,
    // Only a digital product or a course has one; an empty price is caught
    // as one missing.
    instalments:
      draft.instalments && planKind(draft.kind)
        ? {
            payments: draft.instalments.payments,
            price: draft.instalments.price ?? 0,
          }
        : null,
    categoryIds: categories
      ? draft.categoryIds.filter((id) =>
          categories.some((category) => category.id === id),
        )
      : draft.categoryIds,
    title: draft.title.trim(),
    slug: finalSlug(draft.slug),
    options: draft.options.map(({ name, values }) => ({
      name: name.trim(),
      values,
    })),
    variants: draft.variants.map((variant) => ({
      ...variant,
      sku: variant.sku.trim(),
    })),
  };
}

/**
 * A digital product's file (part C): a PDF from the media library. Buyers
 * get a link to it that works for a week, made afresh in their account.
 */
function DownloadField({
  value,
  readOnly,
  onChange,
}: {
  value: string;
  readOnly: boolean;
  onChange: (src: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const name = value ? decodeURIComponent(value.split("/").at(-1) ?? "") : "";
  return (
    <GroupField
      label="File to download"
      hint="Buyers get a link with their confirmation, and fresh ones in their account, each working for 7 days. Set the file to private in Media so only buyers can open it."
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {value ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-sm bg-(--fr-input) px-2 py-1 text-foreground">
            <FileDown className="size-3.5 shrink-0 text-(--fr-text-muted)" />
            <span className="truncate">{name}</span>
          </span>
        ) : (
          <span className="text-(--fr-text-muted)">No file yet</span>
        )}
        {!readOnly && (
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setPicking(true)}
            >
              {value ? "Replace" : "Choose a PDF"}
            </Button>
            {value && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onChange("")}
              >
                Remove
              </Button>
            )}
          </>
        )}
      </div>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        kind="document"
        onPick={(asset) => onChange(asset.src)}
      />
    </GroupField>
  );
}

/**
 * A description an agent drafted (part C), shown beside the product's own
 * until a person uses it (it saves with the product) or dismisses it.
 */
/**
 * A payment plan (PRD 126): a digital product or a course paid for in a few
 * monthly payments, the first at checkout. The buyer chooses it in the
 * cart; paying in full stays.
 */
function PlanCard({
  ids,
  draft,
  currency,
  readOnly,
  onChange,
  error,
  onValidity,
}: {
  ids: { plan: string; planPayments: string; planPrice: string };
  draft: Draft;
  currency: string;
  readOnly: boolean;
  onChange: (plan: Draft["instalments"]) => void;
  error: string | null;
  onValidity: (problem: string | null) => void;
}) {
  const plan = draft.instalments;
  const problem =
    plan && plan.price !== null
      ? instalmentProblem(
          { payments: plan.payments, price: plan.price },
          {
            kind: draft.kind,
            variants: draft.variants.length,
            price: draft.price,
          },
        )
      : null;
  const money = (amount: number) => formatPrice(amount, currency);
  return (
    <SettingsCard
      title="Payment plan"
      description="Let buyers pay in monthly instalments, the first at checkout. Stripe takes the rest from the same card and stops after the last. Paying in full stays an option."
    >
      <div className="flex items-start justify-between gap-3">
        <label htmlFor={ids.plan} className="grid gap-0.5">
          <span className="text-foreground">Offer a payment plan</span>
          <span className="text-muted-foreground">
            It goes on the buyer's account, so they sign in to check out. What
            it buys opens with the first payment, and pauses if a later one
            fails until it's paid.
          </span>
        </label>
        <Switch
          id={ids.plan}
          checked={plan !== null}
          disabled={readOnly}
          onCheckedChange={(on) =>
            onChange(
              on
                ? {
                    payments: 3,
                    price:
                      draft.price !== null && draft.price > 0
                        ? Math.ceil(draft.price / 3)
                        : null,
                  }
                : null,
            )
          }
        />
      </div>
      {plan && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Payments" htmlFor={ids.planPayments}>
              <Input
                id={ids.planPayments}
                type="number"
                inputMode="numeric"
                min={2}
                max={storeLimits.instalments}
                step={1}
                value={plan.payments}
                disabled={readOnly}
                onChange={(event) => {
                  const payments = Math.round(Number(event.target.value));
                  if (Number.isFinite(payments))
                    onChange({
                      ...plan,
                      payments: Math.min(
                        Math.max(payments, 2),
                        storeLimits.instalments,
                      ),
                    });
                }}
              />
            </Field>
            <Field
              label="Each payment"
              htmlFor={ids.planPrice}
              error={error ?? problem}
            >
              <MoneyInput
                id={ids.planPrice}
                currency={currency}
                value={plan.price}
                disabled={readOnly}
                onChange={(price) => onChange({ ...plan, price })}
                onValidity={onValidity}
              />
            </Field>
          </div>
          {plan.price !== null && plan.price > 0 && !problem && (
            <p className="text-muted-foreground">
              Buyers pay {plan.payments} × {money(plan.price)} ={" "}
              {money(plan.payments * plan.price)}
              {draft.price !== null &&
                plan.payments * plan.price > draft.price &&
                `, ${money(plan.payments * plan.price - draft.price)} more than paying in full`}
              . The product page says “or {plan.payments} monthly payments of{" "}
              {money(plan.price)}”.
            </p>
          )}
        </>
      )}
    </SettingsCard>
  );
}

function SuggestedDescription({
  product,
  readOnly,
  onUse,
  onDismissed,
}: {
  product: AdminProduct;
  readOnly: boolean;
  onUse: (description: string) => void;
  onDismissed: (product: AdminProduct) => void;
}) {
  const dismiss = useMutation({
    mutationFn: () =>
      remove(
        `/api/admin/store/products/${encodeURIComponent(product.id)}/suggestion`,
        adminProductSchema,
      ),
    onSuccess: (next) => {
      queryClient.setQueryData(adminProductOptions(next.id).queryKey, next);
      onDismissed(next);
    },
    onError: (error) => toast.error(error.message),
  });
  const suggestion = product.suggestion;
  if (!suggestion) return null;
  return (
    <Alert
      tone="info"
      title="An agent suggested a description"
      action={
        readOnly ? undefined : (
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onUse(suggestion.description)}
            >
              Use it
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              loading={dismiss.isPending}
              onClick={() => dismiss.mutate()}
            >
              Dismiss
            </Button>
          </>
        )
      }
    >
      <span className="line-clamp-4 whitespace-pre-wrap">
        {plainText(suggestion.description)}
      </span>
      {!readOnly && (
        <span className="mt-1 block text-(--fr-text-muted)">
          Using it puts it in the editor; nothing changes on the site until you
          save.
        </span>
      )}
    </Alert>
  );
}

const counter = (text: string, max: number) => `${text.length} / ${max}`;
const staleMessage =
  "Someone else saved this product. Reload to see their changes.";

/**
 * Its page's design (PRD 156, part A2): saved on its own, so read from the
 * product as it is now, not the form's copy.
 */
function ProductDesignCard({ product }: { product: AdminProduct }) {
  const now = useQuery({
    ...adminProductOptions(product.id),
    refetchOnWindowFocus: false,
  }).data;
  return (
    <PageDesignCard
      kind={productDesignKind}
      item={now ?? product}
      extra={undefined}
      note={
        (now ?? product).inPageTest
          ? "A split test of this product's page is running or paused, so it shows the Product page until the test ends, whichever design it uses."
          : undefined
      }
    />
  );
}

/**
 * Who's waiting for it to come back (PRD 95, part C): a count, never who.
 * The Back in stock overlay saves them; each gets one email once it's back.
 */
function StockAlertCount({ productId }: { productId: string }) {
  const waiting = useQuery(adminStockAlertsOptions(productId)).data?.waiting;
  if (!waiting) return null;
  return (
    <p className="text-muted-foreground">
      {waiting === 1 ? "1 person is" : `${waiting} people are`} waiting to hear
      it's back in stock. Each gets one email once it can be bought again.
    </p>
  );
}

function ProductForm({ saved: initial }: { saved: AdminProduct }) {
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const currency = useCurrency();
  const ids = {
    title: useId(),
    slug: useId(),
    description: useId(),
    price: useId(),
    compare: useId(),
    sku: useId(),
    stock: useId(),
    tags: useId(),
    track: useId(),
    sellOut: useId(),
    seoTitle: useId(),
    seoDescription: useId(),
    upgrade: useId(),
    floor: useId(),
    plan: useId(),
    planPayments: useId(),
    planPrice: useId(),
  };
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => fromProduct(initial));
  const categories = useQuery(adminCategoriesOptions);
  const [attempted, setAttempted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [slugTaken, setSlugTaken] = useState<string | null>(null);
  // Someone else saved it since it was loaded: the save was refused.
  const [stale, setStale] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [invalid, validity] = useValidity();

  const all = categories.data?.categories;
  const input = useMemo(() => toInput(draft, all), [draft, all]);
  const savedInput = useMemo(
    () => toInput(fromProduct(saved), all),
    [saved, all],
  );
  const dirty = JSON.stringify(input) !== JSON.stringify(savedInput);
  const parsed = productInputSchema.safeParse(input);
  const issues = parsed.success ? [] : parsed.error.issues;
  const issue = (...path: (string | number)[]) =>
    attempted
      ? (issues.find(
          (each) =>
            each.path.length >= path.length &&
            path.every((part, index) => each.path[index] === part),
        )?.message ?? null)
      : null;
  const bundle = draft.kind === "bundle";
  // A bundle, a course or a page sells as one variant, with no options or
  // stock.
  const fixed = bundle || isAccountKind(draft.kind);
  const missing = activationIssues({
    ...draft,
    bundleItems: bundle ? draft.bundleItems : undefined,
  });
  const blockedActive = draft.status === "active" && missing.length > 0;
  // Ticking the bump never costs more than adding it on its own.
  const bumpPrice = draft.bump
    ? bumpPriceProblem(draft.bump.price, draft.bump.regularPrice)
    : null;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setServerError(null);
  };
  /**
   * New options remake the variants: one per combination, each keeping
   * what's known about it. A value renamed in place (`renamed`) renames it
   * in its combinations first, so they keep their ids, SKUs and stock;
   * only taking a value away drops its combinations.
   */
  const setOptions = (options: OptionDraft[], renamed?: OptionRename) =>
    setDraft((current) => {
      const before = keyed(current.options);
      const at = renamed
        ? before.findIndex((option) => option.name === renamed.key)
        : -1;
      const variants =
        renamed && at >= 0
          ? current.variants.map((variant) =>
              variant.options[at] === renamed.from
                ? {
                    ...variant,
                    options: variant.options.map((value, index) =>
                      index === at ? renamed.to : value,
                    ),
                  }
                : variant,
            )
          : current.variants;
      const previous =
        renamed && at >= 0
          ? before.map((option, index) =>
              index === at
                ? {
                    ...option,
                    values: option.values.map((value) =>
                      value === renamed.from ? renamed.to : value,
                    ),
                  }
                : option,
            )
          : before;
      return {
        ...current,
        options,
        variants: normaliseVariants(keyed(options), variants, previous),
      };
    });
  const setMedia = (change: (media: ProductMedia[]) => ProductMedia[]) =>
    setDraft((current) => {
      const media = change(current.media);
      const kept = new Set(media.map((item) => item.src));
      return {
        ...current,
        media,
        // A combination's image goes with the image.
        variants: current.variants.map((variant) =>
          variant.image && !kept.has(variant.image)
            ? { ...variant, image: null }
            : variant,
        ),
      };
    });

  const save = useMutation({
    mutationFn: (body: ProductInput) =>
      post(
        `/api/admin/store/products/${encodeURIComponent(saved.id)}`,
        adminProductSchema,
        body,
        "PUT",
      ),
    onSuccess: (product) => {
      queryClient.setQueryData(
        adminProductOptions(product.id).queryKey,
        product,
      );
      refreshStore();
      setSaved(product);
      setDraft(fromProduct(product));
      setAttempted(false);
      setServerError(null);
      setSlugTaken(null);
      toast.success(
        product.status === "active" && saved.status !== "active"
          ? "Saved. It's on sale now."
          : "Saved",
      );
    },
    onError: (error) => {
      // A category may have gone (its save is refused until the list
      // drops it): fetch them again.
      void queryClient.invalidateQueries({
        queryKey: adminCategoriesOptions.queryKey,
      });
      if (error instanceof ApiError && error.code === "CONFLICT") {
        setStale(true);
        toast.error(staleMessage);
        return;
      }
      if (error instanceof ApiError && error.status === 409)
        setSlugTaken(error.message);
      else setServerError(error.message);
      toast.error(error.message);
    },
  });
  // Their copy replaces this one, edits and all; nothing is left unsaved,
  // so leaving afterwards doesn't ask.
  const reload = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({
        ...adminProductOptions(saved.id),
        staleTime: 0,
      }),
    onSuccess: (product) => {
      setSaved(product);
      setDraft(fromProduct(product));
      setStale(false);
      setAttempted(false);
      setServerError(null);
      setSlugTaken(null);
    },
    onError: (error) => toast.error(error.message),
  });
  const submit = () => {
    if (readOnly || save.isPending) return;
    setAttempted(true);
    if (!parsed.success || invalid.size || blockedActive || bumpPrice) {
      toast.error(
        blockedActive
          ? activationMessage(missing)
          : "Check the marked fields before saving.",
      );
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>("[data-product-form] [aria-invalid=true]")
          ?.focus(),
      );
      return;
    }
    // The copy it was edited from: a save made from an older one is refused.
    // Each variant's stock as loaded goes too: sales don't make the copy
    // old, so the server applies a changed figure as a change on top of
    // what's been sold since, and leaves an unchanged one alone.
    const loaded = new Map(
      saved.variants.map((variant) => [variant.id, variant.stock]),
    );
    save.mutate({
      ...input,
      baseUpdatedAt: saved.updatedAt,
      variants: input.variants?.map((variant) => {
        const baseStock = variant.id ? loaded.get(variant.id) : undefined;
        return baseStock === undefined ? variant : { ...variant, baseStock };
      }),
    });
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Leaving with unsaved changes asks first; deleting leaves without asking.
  const leaving = useRef(false);
  const guard = useRef(dirty);
  guard.current = dirty && !readOnly;
  const blocker = useBlocker({
    shouldBlockFn: () => guard.current && !leaving.current,
    enableBeforeUnload: () => guard.current && !leaving.current,
    withResolver: true,
  });

  const destroy = useMutation({
    mutationFn: () =>
      remove(`/api/admin/store/products/${encodeURIComponent(saved.id)}`),
    onSuccess: () => {
      leaving.current = true;
      refreshStore();
      toast.success(`Deleted “${saved.title}”`);
      void navigate({ to: "/admin/store" });
    },
    onError: (error) => toast.error(error.message),
  });

  const single = draft.options.every((option) => option.values.length === 0);
  const only = single ? draft.variants[0] : undefined;
  const setOnly = (change: Partial<VariantDraft>) =>
    setDraft((current) => ({
      ...current,
      variants: current.variants.map((variant, index) =>
        index === 0 ? { ...variant, ...change } : variant,
      ),
    }));
  const tree = categoryTree(categories.data?.categories ?? []);
  const moneyError = (name: string) => invalid.get(name) ?? null;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All products">
          <Link to="/admin/store">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {saved.title}
        </h1>
        <ProductStatusBadge status={saved.status} />
        <span className="flex-1" />
        {saved.kind === "bundle" && !readOnly && (
          <Button asChild variant="ghost" size="sm">
            <Link
              to="/admin/experiments/new"
              search={{ productId: saved.id, product: saved.slug }}
            >
              <FlaskConical />
              <span className="max-sm:hidden">A/B test its page</span>
            </Link>
          </Button>
        )}
        <Button asChild variant="ghost" size="sm">
          <a
            href={
              saved.page ? pagePath(saved.page.slug) : productPath(saved.slug)
            }
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink />
            <span className="max-sm:hidden">
              {saved.page
                ? "View page"
                : saved.status === "active"
                  ? "View"
                  : "Preview"}
            </span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
        <ShareButton kind="product" id={saved.id} title={saved.title} />
        {/* A page's own product stays while the page does: its buyers
            own the page through it. */}
        {!readOnly && !saved.page && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete product"
            onClick={() => setDeleting(true)}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <form
          data-product-form
          noValidate
          className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-8 pb-10"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <fieldset disabled={readOnly} className="contents">
            <legend className="sr-only">{saved.title}</legend>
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
                {staleMessage} Reloading replaces your unsaved changes.
              </Alert>
            )}
            {serverError && (
              <Alert tone="danger" title="Not saved">
                {serverError}
              </Alert>
            )}
            <SettingsCard title="Product">
              <Field label="Title" htmlFor={ids.title} error={issue("title")}>
                <Input
                  id={ids.title}
                  value={draft.title}
                  maxLength={storeLimits.title}
                  aria-invalid={!!issue("title") || undefined}
                  onChange={(event) => set("title", event.target.value)}
                />
              </Field>
              {!saved.page && (
                <Field
                  label="Address"
                  htmlFor={ids.slug}
                  hint={
                    saved.status === "active"
                      ? "Changing it breaks links to the old address."
                      : undefined
                  }
                  error={slugTaken ?? issue("slug")}
                >
                  <PrefixedInput
                    id={ids.slug}
                    prefix="/products/"
                    value={draft.slug}
                    maxLength={storeLimits.slug}
                    spellCheck={false}
                    aria-invalid={!!(slugTaken || issue("slug")) || undefined}
                    onChange={(event) => {
                      set("slug", typedSlug(event.target.value));
                      setSlugTaken(null);
                    }}
                    onBlur={() => set("slug", finalSlug(draft.slug))}
                  />
                </Field>
              )}
              {saved.suggestion &&
                draft.description !== saved.suggestion.description && (
                  <SuggestedDescription
                    product={saved}
                    readOnly={readOnly}
                    onUse={(description) => set("description", description)}
                    onDismissed={setSaved}
                  />
                )}
              <Field
                label="Description"
                htmlFor={ids.description}
                optional
                hint="Shown on the product's page."
                error={issue("description")}
              >
                <MarkdownEditor
                  id={ids.description}
                  kind="product-description"
                  label="Description"
                  self={productPath(saved.slug)}
                  value={draft.description}
                  limit={storeLimits.description}
                  readOnly={readOnly}
                  minHeight={160}
                  onChange={(markdown) => set("description", markdown)}
                />
              </Field>
              {saved.page ? (
                // A page's own product (PRD 94, part C) is sold from the
                // page's Access settings, and stays a page's.
                <GroupField label="Kind">
                  <p className="text-muted-foreground">
                    Unlocks the page{" "}
                    <Link
                      to="/admin/pages/$pageId/edit"
                      params={{ pageId: saved.page.id }}
                      className="text-tint hover:underline"
                    >
                      {saved.page.title}
                    </Link>
                    : paying opens it on the buyer's account, and a full refund
                    locks it again. It's never listed in the shop. Put it on or
                    off sale from the page's Access settings.
                    {!saved.page.published &&
                      " The page isn't published, so it can't be bought."}
                  </p>
                </GroupField>
              ) : saved.course ? (
                // A course's product (PRD 99, part C1) stays one: it's put
                // on and off sale from the course's page too.
                <GroupField label="Kind">
                  <p className="text-muted-foreground">
                    Sells the course{" "}
                    <Link
                      to="/admin/courses/$courseId"
                      params={{ courseId: saved.course.id }}
                      search={{ tab: "access" }}
                      className="text-tint hover:underline"
                    >
                      {saved.course.title}
                    </Link>
                    : paying opens it on the buyer's account, and a full refund
                    closes it again.
                    {!saved.course.published &&
                      " The course isn't published, so it can't be on sale."}
                  </p>
                </GroupField>
              ) : (
                <GroupField label="Kind">
                  <Segmented
                    type="single"
                    aria-label="Kind"
                    className="max-w-96"
                    value={draft.kind}
                    disabled={readOnly}
                    onValueChange={(value) =>
                      value && set("kind", value as Draft["kind"])
                    }
                  >
                    <SegmentedItem value="physical">Physical</SegmentedItem>
                    <SegmentedItem value="digital">Digital</SegmentedItem>
                    <SegmentedItem value="bundle">Bundle</SegmentedItem>
                  </Segmented>
                </GroupField>
              )}
              {bundle && (
                <p className="text-muted-foreground">
                  Sold at its own price, with the products, downloads and
                  courses in it. Paying ships its products together and gives
                  its downloads and courses at once.
                </p>
              )}
              {draft.kind === "digital" && (
                <DownloadField
                  value={draft.download}
                  readOnly={readOnly}
                  onChange={(src) => set("download", src)}
                />
              )}
            </SettingsCard>

            {planKind(draft.kind) && (
              <PlanCard
                ids={ids}
                draft={draft}
                currency={currency}
                readOnly={readOnly}
                onChange={(plan) => set("instalments", plan)}
                error={
                  moneyError("planPrice") ??
                  issue("instalments", "price") ??
                  issue("instalments", "payments")
                }
                onValidity={validity("planPrice")}
              />
            )}

            {bundle && (
              <SettingsCard
                title="What's included"
                description="The buyer picks the variant of a product with several, unless you fix one. It's in stock while every product in it is."
              >
                <BundleItemsEditor
                  items={draft.bundleItems}
                  onChange={(items) => set("bundleItems", items)}
                  exclude={saved.id}
                  price={draft.price}
                  currency={currency}
                  disabled={readOnly}
                  error={issue("bundleItems")}
                />
              </SettingsCard>
            )}

            {bundle && (
              <SettingsCard
                title="Fair upgrade price"
                description="A signed-in buyer who already owns some of its courses or downloads pays the bundle's price less what they paid for them. Their cart says so."
              >
                <div className="flex items-start justify-between gap-3">
                  <label htmlFor={ids.upgrade} className="grid gap-0.5">
                    <span className="text-foreground">
                      Take off what they paid
                    </span>
                    <span className="text-muted-foreground">
                      Only what they paid counts: an item they got free, in a
                      plan or another bundle, takes nothing off.
                    </span>
                  </label>
                  <Switch
                    id={ids.upgrade}
                    checked={draft.upgradeFloor !== null}
                    disabled={readOnly}
                    onCheckedChange={(on) => set("upgradeFloor", on ? 0 : null)}
                  />
                </div>
                {draft.upgradeFloor !== null && (
                  <Field
                    label="Never below"
                    htmlFor={ids.floor}
                    hint="However much they own, the bundle costs at least this."
                    error={moneyError("floor") ?? issue("upgradeFloor")}
                  >
                    <MoneyInput
                      id={ids.floor}
                      currency={currency}
                      value={draft.upgradeFloor}
                      disabled={readOnly}
                      onChange={(value) => set("upgradeFloor", value ?? 0)}
                      onValidity={validity("floor")}
                    />
                  </Field>
                )}
              </SettingsCard>
            )}

            {draft.kind !== "page" && (
              <SettingsCard
                title="Order bump"
                description="Checkout offers one more product with a tick box while this one is in the cart, paid in the same payment."
              >
                <BumpEditor
                  value={draft.bump}
                  onChange={(bump) => set("bump", bump)}
                  exclude={saved.id}
                  currency={currency}
                  disabled={readOnly}
                  priceError={
                    moneyError("bump") ?? bumpPrice ?? issue("bump", "price")
                  }
                  textError={issue("bump", "text")}
                  onValidity={validity("bump")}
                />
              </SettingsCard>
            )}

            {/* License keys (PRD 150): saved on their own. */}
            {issuesLicenseKeys(saved.kind) && (
              <LicenseSettingCard
                productId={saved.id}
                productTitle={saved.title}
                readOnly={readOnly}
              />
            )}

            <SettingsCard
              title="Status"
              description={
                saved.page
                  ? "Active is on sale from the page's paywall; a draft isn't. The page's Access settings set this too."
                  : "Only active products have a page and show in grids, search and the sitemap. Admins can preview a draft at its address."
              }
            >
              <RadioCards
                columns={3}
                aria-label="Status"
                value={draft.status}
                disabled={readOnly}
                onValueChange={(value) => set("status", value as ProductStatus)}
                options={[
                  {
                    value: "draft",
                    label: productStatusLabels.draft,
                    description: "Hidden while you work on it.",
                  },
                  {
                    value: "active",
                    label: productStatusLabels.active,
                    description: "On sale on the site.",
                  },
                  {
                    value: "archived",
                    label: productStatusLabels.archived,
                    description: "Off the site, kept for later.",
                  },
                ]}
              />
              {missing.length > 0 && draft.status === "active" && (
                <p role="alert" className="text-[12px] text-destructive">
                  {activationMessage(missing)}
                </p>
              )}
              {missing.length > 0 && draft.status !== "active" && (
                <p className="text-muted-foreground">
                  {activationMessage(missing)}
                </p>
              )}
            </SettingsCard>

            {isListedKind(saved.kind) && <ProductDesignCard product={saved} />}

            {!saved.page && (
              <SettingsCard
                title="Images"
                description="The first is the cover. Hovering a product card shows the second."
              >
                <MediaEditor
                  media={draft.media}
                  onChange={setMedia}
                  disabled={readOnly}
                  error={issue("media")}
                />
              </SettingsCard>
            )}

            <SettingsCard
              title="Price"
              description={
                single
                  ? undefined
                  : "Every variant sells at this price unless it has its own."
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Price"
                  htmlFor={ids.price}
                  error={moneyError("price") ?? issue("price")}
                >
                  <MoneyInput
                    id={ids.price}
                    currency={currency}
                    value={draft.price}
                    onChange={(price) => set("price", price)}
                    onValidity={validity("price")}
                  />
                </Field>
                {!bundle && (
                  <Field
                    label="Compare-at price"
                    htmlFor={ids.compare}
                    optional
                    hint="Shown struck through when it's above the price, with a Sale badge."
                    error={moneyError("compare") ?? issue("compareAtPrice")}
                  >
                    <MoneyInput
                      id={ids.compare}
                      currency={currency}
                      value={draft.compareAtPrice}
                      onChange={(value) => set("compareAtPrice", value)}
                      onValidity={validity("compare")}
                    />
                  </Field>
                )}
              </div>
            </SettingsCard>

            {!fixed && (
              <SettingsCard title="Options">
                <OptionsEditor
                  options={draft.options}
                  onChange={setOptions}
                  disabled={readOnly}
                  issue={(index, field) =>
                    issue("options", index, field) ??
                    (field === "name" && index === 0 ? issue("options") : null)
                  }
                />
                {!single && (
                  <VariantsTable
                    variants={draft.variants}
                    onChange={(variants) => set("variants", variants)}
                    media={draft.media}
                    currency={currency}
                    productPrice={draft.price}
                    trackStock={draft.trackStock}
                    disabled={readOnly}
                    validity={validity}
                    invalid={invalid}
                  />
                )}
              </SettingsCard>
            )}

            <SettingsCard
              title="Inventory"
              description={
                bundle
                  ? "Stock is counted on the products in it: paying takes from each."
                  : fixed
                    ? `A ${draft.kind} has no stock: each buyer buys it once.`
                    : undefined
              }
            >
              {!fixed && (
                <div className="flex items-start justify-between gap-3">
                  <label htmlFor={ids.track} className="grid gap-0.5">
                    <span className="text-foreground">Track stock</span>
                    <span className="text-muted-foreground">
                      Count units per variant and show “Only 3 left” or “Sold
                      out”.
                    </span>
                  </label>
                  <Switch
                    id={ids.track}
                    checked={draft.trackStock}
                    onCheckedChange={(value) => set("trackStock", value)}
                  />
                </div>
              )}
              {draft.trackStock && !fixed && (
                <div className="flex items-start justify-between gap-3">
                  <label htmlFor={ids.sellOut} className="grid gap-0.5">
                    <span className="text-foreground">
                      Keep selling when out of stock
                    </span>
                    <span className="text-muted-foreground">
                      For made-to-order products: visitors are told it's out of
                      stock but can still order.
                    </span>
                  </label>
                  <Switch
                    id={ids.sellOut}
                    checked={draft.sellWhenOut}
                    onCheckedChange={(value) => set("sellWhenOut", value)}
                  />
                </div>
              )}
              {only && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="SKU" htmlFor={ids.sku} optional>
                    <Input
                      id={ids.sku}
                      value={only.sku}
                      maxLength={storeLimits.sku}
                      spellCheck={false}
                      onChange={(event) => setOnly({ sku: event.target.value })}
                    />
                  </Field>
                  {draft.trackStock && !fixed && (
                    <Field label="In stock" htmlFor={ids.stock}>
                      <StockInput
                        id={ids.stock}
                        value={only.stock}
                        onChange={(stock) => setOnly({ stock })}
                      />
                    </Field>
                  )}
                </div>
              )}
              {!only && draft.trackStock && !fixed && (
                <p className="text-muted-foreground">
                  Set each variant's stock in the table under Options.
                </p>
              )}
              <StockAlertCount productId={saved.id} />
            </SettingsCard>

            {!saved.page && (
              <SettingsCard
                title="Organise"
                description="Categories give it a place in the shop at /shop/…; tags let a Product grid show it."
              >
                <GroupField label="Categories">
                  {categories.isPending ? (
                    <Loading />
                  ) : tree.length === 0 ? (
                    <p className="text-muted-foreground">
                      No categories yet.{" "}
                      <Link to="/admin/store/categories" className="font-[550]">
                        Add one
                      </Link>
                      .
                    </p>
                  ) : (
                    <div className="grid max-h-60 gap-2 overflow-y-auto">
                      {tree.map((category) => (
                        <CheckboxField
                          key={category.id}
                          className={category.parentId ? "pl-6" : undefined}
                          label={category.title}
                          description={
                            category.status === "draft" ? "Draft" : undefined
                          }
                          checked={draft.categoryIds.includes(category.id)}
                          disabled={readOnly}
                          onCheckedChange={(value) =>
                            set(
                              "categoryIds",
                              value === true
                                ? [...draft.categoryIds, category.id]
                                : draft.categoryIds.filter(
                                    (id) => id !== category.id,
                                  ),
                            )
                          }
                        />
                      ))}
                    </div>
                  )}
                </GroupField>
                <Field
                  label="Tags"
                  htmlFor={ids.tags}
                  optional
                  hint="Press Enter or type a comma after each."
                  error={issue("tags")}
                >
                  <TagInput
                    id={ids.tags}
                    label="tag"
                    values={draft.tags}
                    max={storeLimits.tags}
                    maxLength={storeLimits.tag}
                    disabled={readOnly}
                    placeholder="new, gift, summer"
                    onChange={(tags) => set("tags", tags)}
                  />
                </Field>
              </SettingsCard>
            )}

            {!saved.page && (
              <SettingsCard
                title="Search and sharing"
                description="How the page shows in search results and when shared. Blank uses the title, the description and the cover."
              >
                <Field
                  label="Title in search"
                  htmlFor={ids.seoTitle}
                  optional
                  hint={counter(draft.seoTitle, storeLimits.seoTitle)}
                  error={issue("seoTitle")}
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
                  hint={counter(
                    draft.seoDescription,
                    storeLimits.seoDescription,
                  )}
                  error={issue("seoDescription")}
                >
                  <Textarea
                    id={ids.seoDescription}
                    rows={3}
                    value={draft.seoDescription}
                    maxLength={storeLimits.seoDescription}
                    placeholder={plainText(draft.description).slice(0, 160)}
                    onChange={(event) =>
                      set("seoDescription", event.target.value)
                    }
                  />
                </Field>
                <ImageField
                  label="Share image"
                  hint="1200 × 630 works everywhere. Blank uses the cover."
                  value={draft.shareImage}
                  disabled={readOnly}
                  onChange={(value) => set("shareImage", value)}
                />
              </SettingsCard>
            )}
          </fieldset>

          {!readOnly && (
            <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--fr-card-border) bg-card px-3.25 py-2.5 shadow-card">
              <span className="text-muted-foreground" aria-live="polite">
                {dirty ? "You have unsaved changes." : "All changes saved."}
              </span>
              <span className="flex gap-2">
                {dirty && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setDraft(fromProduct(saved));
                      setAttempted(false);
                      setServerError(null);
                      setSlugTaken(null);
                    }}
                  >
                    Discard
                  </Button>
                )}
                <Button
                  type="submit"
                  loading={save.isPending}
                  disabled={!dirty}
                  aria-keyshortcuts="Meta+S"
                >
                  Save
                </Button>
              </span>
            </div>
          )}
        </form>
      </div>

      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes to “{saved.title}” haven't been saved and will be lost.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Keep editing
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => blocker.proceed?.()}>
              Leave
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{saved.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Its page at {productPath(saved.slug)} stops working and it leaves
            every category and grid. To take it off the site but keep it,
            archive it instead. This can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => destroy.mutate()}>
              Delete product
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function AdminStoreProductPage() {
  const { productId } = useParams({ from: "/admin/store/products/$productId" });
  const product = useQuery({
    ...adminProductOptions(productId),
    // The form holds its own copy; a refetch mustn't reset unsaved edits.
    refetchOnWindowFocus: false,
  });
  if (product.isError)
    return (
      <div className="p-5">
        <QueryError error={product.error} retry={() => product.refetch()} />
      </div>
    );
  if (!product.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return <ProductForm key={product.data.id} saved={product.data} />;
}
