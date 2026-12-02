/*
 * What feeds need from a product and a category (PRD 103, part A): a
 * product's brand, condition, audience, Google category, identifiers and
 * its own templates, and each category's Google category, which its
 * products take unless they have their own.
 */
import {
  type FeedProduct,
  type FeedProductDetails,
  feedAgeGroups,
  feedCategoriesSchema,
  feedConditions,
  feedGenders,
  feedLimits,
  feedProductDetailsSchema,
  feedProductSchema,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { categoryTree } from "../../store/pick-field";
import {
  feedCategoriesOptions,
  feedProductOptions,
  refreshFeeds,
} from "../queries";

// A select can't hold an empty value: "any" stands for "not set".
const unset = "any";
const conditionLabels: Record<(typeof feedConditions)[number], string> = {
  new: "New",
  refurbished: "Refurbished",
  used: "Used",
};
const genderLabels: Record<(typeof feedGenders)[number], string> = {
  "": "Not set",
  female: "Female",
  male: "Male",
  unisex: "Unisex",
};
const ageLabels: Record<(typeof feedAgeGroups)[number], string> = {
  "": "Not set",
  adult: "Adults",
  "all ages": "All ages",
  teen: "Teens",
  kids: "Kids",
  toddler: "Toddlers",
  infant: "Infants",
  newborn: "Newborns",
};

function Choice<T extends string>({
  id,
  value,
  options,
  labels,
  onChange,
}: {
  id: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <Select
      value={value || unset}
      onValueChange={(next) => onChange((next === unset ? "" : next) as T)}
    >
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option || unset} value={option || unset}>
            {labels[option]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function DetailsForm({
  product,
  onClose,
}: {
  product: FeedProduct;
  onClose: () => void;
}) {
  const ids = {
    brand: useId(),
    condition: useId(),
    gender: useId(),
    age: useId(),
    google: useId(),
    digital: useId(),
    title: useId(),
    description: useId(),
  };
  const [draft, setDraft] = useState<FeedProductDetails>(product.details);
  const [attempted, setAttempted] = useState(false);
  const parsed = feedProductDetailsSchema.safeParse(draft);
  const problem = (path: string) =>
    attempted && !parsed.success
      ? (parsed.error.issues.find((each) => each.path.join(".") === path)
          ?.message ?? null)
      : null;
  const set = (change: Partial<FeedProductDetails>) =>
    setDraft((current) => ({ ...current, ...change }));
  const save = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/store/feed-products/${encodeURIComponent(product.productId)}`,
        feedProductSchema,
        draft,
        "PUT",
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(
        feedProductOptions(product.productId).queryKey,
        saved,
      );
      void refreshFeeds();
      toast.success("Saved; the feeds are built again");
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (parsed.success) save.mutate();
      }}
    >
      <div className="grid gap-1 pr-8">
        <DialogTitle>Feed details: {product.title}</DialogTitle>
        <DialogDescription>
          What ad platforms ask for that the product page doesn't show. Every
          feed uses these.
        </DialogDescription>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Brand"
          htmlFor={ids.brand}
          optional
          hint="Empty sends the site's name."
          error={problem("brand")}
        >
          <Input
            id={ids.brand}
            value={draft.brand}
            maxLength={feedLimits.brand}
            onChange={(event) => set({ brand: event.target.value })}
          />
        </Field>
        <Field label="Condition" htmlFor={ids.condition}>
          <Choice
            id={ids.condition}
            value={draft.condition}
            options={feedConditions}
            labels={conditionLabels}
            onChange={(condition) => set({ condition })}
          />
        </Field>
        <Field label="Gender" htmlFor={ids.gender} optional>
          <Choice
            id={ids.gender}
            value={draft.gender}
            options={feedGenders}
            labels={genderLabels}
            onChange={(gender) => set({ gender })}
          />
        </Field>
        <Field label="Age group" htmlFor={ids.age} optional>
          <Choice
            id={ids.age}
            value={draft.ageGroup}
            options={feedAgeGroups}
            labels={ageLabels}
            onChange={(ageGroup) => set({ ageGroup })}
          />
        </Field>
      </div>
      <Field
        label="Google product category"
        htmlFor={ids.google}
        optional
        hint="Its name or number from Google's list, such as 212 or Apparel & Accessories > Clothing > Shirts & Tops."
        error={problem("googleCategory")}
      >
        <Input
          id={ids.google}
          value={draft.googleCategory}
          maxLength={feedLimits.googleCategory}
          placeholder={
            product.inherited
              ? `${product.inherited} (from its category)`
              : undefined
          }
          onChange={(event) => set({ googleCategory: event.target.value })}
        />
      </Field>
      {product.kind === "digital" && (
        <div className="flex items-start justify-between gap-3">
          <label htmlFor={ids.digital} className="grid gap-0.5">
            <span className="text-foreground">Put it in feeds</span>
            <span className="text-muted-foreground">
              Only in feeds that take digital products, and never Google's:
              catalogue ads are mostly for things that ship, and may refuse it.
            </span>
          </label>
          <Switch
            id={ids.digital}
            checked={draft.allowDigital}
            onCheckedChange={(allowDigital) => set({ allowDigital })}
          />
        </div>
      )}
      <Field
        label="Its own title"
        htmlFor={ids.title}
        optional
        hint="Empty uses the feed's. Same placeholders: {product}, {colour}, {size}…"
        error={problem("titleTemplate")}
      >
        <Input
          id={ids.title}
          value={draft.titleTemplate}
          maxLength={feedLimits.template}
          onChange={(event) => set({ titleTemplate: event.target.value })}
        />
      </Field>
      <Field
        label="Its own description"
        htmlFor={ids.description}
        optional
        error={problem("descriptionTemplate")}
      >
        <Input
          id={ids.description}
          value={draft.descriptionTemplate}
          maxLength={feedLimits.template}
          onChange={(event) => set({ descriptionTemplate: event.target.value })}
        />
      </Field>
      {product.variants.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-foreground">
            Barcodes (GTIN) and part numbers (MPN)
          </legend>
          <span className="text-[11px] text-muted-foreground">
            Optional, though Google strongly recommends a GTIN wherever the
            product has one; platforms match products better with them. The id
            is what the feed and the pixel send.
          </span>
          {product.variants.map((variant) => {
            const own = draft.identifiers[variant.id] ?? { gtin: "", mpn: "" };
            const setOwn = (change: Partial<typeof own>) =>
              set({
                identifiers: {
                  ...draft.identifiers,
                  [variant.id]: { ...own, ...change },
                },
              });
            return (
              <div
                key={variant.id}
                className="grid items-center gap-2 sm:grid-cols-[1fr_140px_120px]"
              >
                <span className="grid min-w-0">
                  <span className="truncate text-foreground">
                    {variant.title || product.title}
                  </span>
                  <span className="truncate font-mono text-[11px] text-muted-foreground">
                    {variant.feedId}
                  </span>
                </span>
                <Input
                  aria-label={`GTIN for ${variant.title || product.title}`}
                  aria-invalid={
                    problem(`identifiers.${variant.id}.gtin`) ? true : undefined
                  }
                  value={own.gtin}
                  inputMode="numeric"
                  maxLength={feedLimits.gtin}
                  placeholder="GTIN"
                  onChange={(event) => setOwn({ gtin: event.target.value })}
                />
                <Input
                  aria-label={`MPN for ${variant.title || product.title}`}
                  value={own.mpn}
                  maxLength={feedLimits.mpn}
                  placeholder="MPN"
                  onChange={(event) => setOwn({ mpn: event.target.value })}
                />
              </div>
            );
          })}
          {attempted &&
            !parsed.success &&
            parsed.error.issues.some(
              (each) => each.path[0] === "identifiers",
            ) && (
              <p className="text-[12px] text-destructive">
                A GTIN is 8, 12, 13 or 14 digits
              </p>
            )}
        </fieldset>
      )}
      <DialogFooter>
        <Button variant="secondary" type="button" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

/** A product's feed details, in a dialog over the feed. */
export function ProductDialog({
  productId,
  onClose,
}: {
  productId: string;
  onClose: () => void;
}) {
  const query = useQuery(feedProductOptions(productId));
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-32px)] w-[min(600px,calc(100%-32px))] overflow-y-auto">
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : query.isPending ? (
          <Loading />
        ) : (
          <DetailsForm product={query.data} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Each category's Google category; its products take it. */
export function GoogleCategories({ readOnly }: { readOnly: boolean }) {
  const query = useQuery(feedCategoriesOptions);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const saved = Object.fromEntries(
    (query.data?.categories ?? []).map((each) => [
      each.categoryId,
      each.googleCategory,
    ]),
  );
  const values = draft ?? saved;
  const changed =
    draft !== null &&
    Object.entries(draft).some(([id, value]) => (saved[id] ?? "") !== value);
  const save = useMutation({
    mutationFn: () =>
      post(
        "/api/admin/store/feed-categories",
        feedCategoriesSchema,
        {
          categories: Object.entries(values).map(
            ([categoryId, googleCategory]) => ({ categoryId, googleCategory }),
          ),
        },
        "PUT",
      ),
    onSuccess: (next) => {
      queryClient.setQueryData(feedCategoriesOptions.queryKey, next);
      setDraft(null);
      void refreshFeeds();
      toast.success("Saved; the feeds are built again");
    },
    onError: (error) => toast.error(error.message),
  });
  const tree = categoryTree(
    (query.data?.categories ?? []).map((each) => ({
      ...each,
      id: each.categoryId,
    })),
  );
  if (query.isSuccess && tree.length === 0) return null;
  return (
    <SettingsCard
      title="Google categories"
      description="Meta, Google, Pinterest and TikTok file products by Google's product taxonomy. Set it once on a category and its products take it; a product can have its own in Feed details."
    >
      {query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : query.isPending ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-2">
            {tree.map((category) => (
              <div
                key={category.id}
                className="grid items-center gap-2 sm:grid-cols-[180px_1fr]"
              >
                <span
                  className="truncate text-foreground"
                  style={{ paddingLeft: category.parentId ? 14 : 0 }}
                >
                  {category.title}
                </span>
                <Input
                  aria-label={`Google category for ${category.title}`}
                  value={values[category.id] ?? ""}
                  maxLength={feedLimits.googleCategory}
                  disabled={readOnly}
                  placeholder={category.parentId ? "Its parent's" : "212"}
                  onChange={(event) =>
                    setDraft({ ...values, [category.id]: event.target.value })
                  }
                />
              </div>
            ))}
          </div>
          {!readOnly && (
            <span className="flex justify-end gap-2">
              {changed && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setDraft(null)}
                >
                  Discard
                </Button>
              )}
              <Button
                type="button"
                disabled={!changed}
                loading={save.isPending}
                onClick={() => save.mutate()}
              >
                Save categories
              </Button>
            </span>
          )}
        </>
      )}
    </SettingsCard>
  );
}
