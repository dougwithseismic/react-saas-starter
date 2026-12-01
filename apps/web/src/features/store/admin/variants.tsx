/*
 * A product's options and its variants (PRD 93, part A). Up to three
 * options, each with its values; the table below has a row per combination,
 * made as the options change, each with its own price, SKU, stock, image
 * and whether it's sold at all. Pick rows (or none, for all of them) to set
 * one thing on many at once.
 */
import {
  combinationCount,
  moneyInput,
  type ProductMedia,
  type ProductVariantInput,
  storeLimits,
} from "@repo/contracts";
import {
  Button,
  Checkbox,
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
import { Plus, Trash2 } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { tickState } from "../../admin/list";
import { MoneyInput, TagInput } from "./shared";

export type OptionDraft = { key: string; name: string; values: string[] };
/** A value renamed in place, in the option with this key. */
export type OptionRename = { key: string; from: string; to: string };
export type VariantDraft = ProductVariantInput;

let lastKey = 0;
export const optionKey = () => `option-${++lastKey}`;

/** A combination as a row names it: "Black / Large". */
export const comboName = (variant: { options: string[] }) =>
  variant.options.join(" / ") || "Default";
export const comboKey = (variant: { options: string[] }) =>
  variant.options.join("\u0000");

export function OptionsEditor({
  options,
  onChange,
  disabled,
  issue,
}: {
  options: OptionDraft[];
  /** With the value renamed, when one was: its combinations keep their ids, SKUs and stock. */
  onChange: (options: OptionDraft[], renamed?: OptionRename) => void;
  disabled?: boolean;
  /** What's wrong with an option, by its index, after a save was tried. */
  issue: (index: number, field: "name" | "values") => string | null;
}) {
  const base = useId();
  const set = (index: number, change: Partial<OptionDraft>) =>
    onChange(
      options.map((option, at) =>
        at === index ? { ...option, ...change } : option,
      ),
    );
  // More values than a product can have combinations for are refused as
  // they're added, rather than made into rows the save would refuse.
  const setValues = (index: number, values: string[]) => {
    const next = options.map((option, at) =>
      at === index ? { ...option, values } : option,
    );
    const total = combinationCount(
      next.filter((option) => option.values.length > 0),
    );
    if (
      values.length > (options[index]?.values.length ?? 0) &&
      total > storeLimits.variants
    ) {
      toast.error(
        `That makes ${total} combinations, and a product has at most ${storeLimits.variants}. Use fewer values.`,
      );
      return false;
    }
    onChange(next);
  };
  return (
    <div className="grid gap-3">
      {options.length === 0 && (
        <p className="text-muted-foreground leading-[1.6]">
          Sold in one version. Add an option such as Size or Colour when it
          comes in several; each combination of their values becomes a variant
          with its own price, SKU and stock.
        </p>
      )}
      {options.map((option, index) => (
        <fieldset
          key={option.key}
          className="grid gap-2.5 rounded-lg border border-(--fr-card-border) p-2.5 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto] sm:items-start"
        >
          <legend className="sr-only">Option {index + 1}</legend>
          <Field
            label="Name"
            htmlFor={`${base}-${option.key}-name`}
            error={issue(index, "name")}
          >
            <Input
              id={`${base}-${option.key}-name`}
              value={option.name}
              placeholder={["Size", "Colour", "Material"][index] ?? "Option"}
              maxLength={storeLimits.optionText}
              disabled={disabled}
              aria-invalid={!!issue(index, "name") || undefined}
              onChange={(event) => set(index, { name: event.target.value })}
            />
          </Field>
          <Field
            label="Values"
            htmlFor={`${base}-${option.key}-values`}
            hint="Press Enter or type a comma after each. Click one to rename it."
            error={issue(index, "values")}
          >
            <TagInput
              id={`${base}-${option.key}-values`}
              label="value"
              values={option.values}
              max={storeLimits.values}
              maxLength={storeLimits.optionText}
              disabled={disabled}
              invalid={!!issue(index, "values")}
              placeholder={
                ["Small, Medium, Large", "Black, White", "Cotton, Linen"][
                  index
                ] ?? "Add a value"
              }
              onChange={(values) => setValues(index, values)}
              onRename={(from, to) =>
                onChange(
                  options.map((each, at) =>
                    at === index
                      ? {
                          ...each,
                          values: each.values.map((value) =>
                            value === from ? to : value,
                          ),
                        }
                      : each,
                  ),
                  { key: option.key, from, to },
                )
              }
            />
          </Field>
          {!disabled && (
            <Button
              size="icon"
              variant="ghost"
              className="sm:mt-6"
              aria-label={`Remove the ${option.name || `option ${index + 1}`} option`}
              onClick={() => onChange(options.filter((_, at) => at !== index))}
            >
              <Trash2 />
            </Button>
          )}
        </fieldset>
      ))}
      {!disabled && options.length < storeLimits.options && (
        <span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              onChange([...options, { key: optionKey(), name: "", values: [] }])
            }
          >
            <Plus />
            Add an option
          </Button>
        </span>
      )}
    </div>
  );
}

type BulkField = "price" | "compareAtPrice" | "stock" | "available";
const bulkLabels: Record<BulkField, string> = {
  price: "Price",
  compareAtPrice: "Compare-at price",
  stock: "Stock",
  available: "On sale",
};

/** Sets one thing on the picked rows, or on every row when none is picked. */
function BulkSet({
  count,
  picked,
  currency,
  trackStock,
  onApply,
}: {
  count: number;
  picked: number;
  currency: string;
  trackStock: boolean;
  onApply: (change: Partial<VariantDraft>) => void;
}) {
  const id = useId();
  const [field, setField] = useState<BulkField>("price");
  const [money, setMoney] = useState<number | null>(null);
  // What's wrong with the amount typed, if anything (moneyProblem).
  const [moneyIssue, setMoneyIssue] = useState<string | null>(null);
  const [stock, setStock] = useState("0");
  const [available, setAvailable] = useState("on");
  const fields = (Object.keys(bulkLabels) as BulkField[]).filter(
    (each) => each !== "stock" || trackStock,
  );
  const stockValue = Number(stock);
  const stockOk =
    Number.isInteger(stockValue) &&
    stockValue >= 0 &&
    stockValue <= storeLimits.stock;
  const ready =
    field === "stock"
      ? stockOk
      : field === "available"
        ? true
        : moneyIssue === null;
  const target = picked ? `${picked} picked` : `all ${count}`;
  const apply = () => {
    if (!ready) return;
    onApply(
      field === "stock"
        ? { stock: stockValue }
        : field === "available"
          ? { available: available === "on" }
          : { [field]: money },
    );
  };
  // Inside the product's form, so not a form itself: Enter in its value
  // applies it instead of saving the product.
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    apply();
  };
  return (
    <fieldset className="flex min-w-0 flex-wrap items-end gap-2 rounded-lg bg-(--fr-input) p-2">
      <legend className="sr-only">Set on several variants</legend>
      <label className="grid gap-1" htmlFor={`${id}-field`}>
        <span className="text-muted-foreground">Set</span>
        <Select
          value={field}
          onValueChange={(value) => setField(value as BulkField)}
        >
          <SelectTrigger id={`${id}-field`} className="w-40 bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {fields.map((each) => (
              <SelectItem key={each} value={each}>
                {bulkLabels[each]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <label className="grid gap-1" htmlFor={`${id}-value`}>
        <span className="text-muted-foreground">To</span>
        {field === "stock" ? (
          <Input
            id={`${id}-value`}
            type="number"
            inputMode="numeric"
            min={0}
            max={storeLimits.stock}
            step={1}
            className="w-28 bg-card"
            value={stock}
            aria-invalid={!stockOk || undefined}
            onChange={(event) => setStock(event.target.value)}
            onKeyDown={onEnter}
          />
        ) : field === "available" ? (
          <Select value={available} onValueChange={setAvailable}>
            <SelectTrigger id={`${id}-value`} className="w-32 bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="on">On sale</SelectItem>
              <SelectItem value="off">Not sold</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <MoneyInput
            id={`${id}-value`}
            className="w-32 bg-card"
            currency={currency}
            value={money}
            placeholder={field === "price" ? "Product's price" : "None"}
            onChange={setMoney}
            onValidity={setMoneyIssue}
            onKeyDown={onEnter}
          />
        )}
      </label>
      <Button
        type="button"
        variant="secondary"
        disabled={!ready}
        onClick={apply}
      >
        Apply to {target}
      </Button>
      {!ready && field !== "available" && (
        <span role="alert" className="basis-full text-[11px] text-destructive">
          {field === "stock" ? "Enter a whole number of units" : moneyIssue}
        </span>
      )}
    </fieldset>
  );
}

export function VariantsTable({
  variants,
  onChange,
  media,
  currency,
  productPrice,
  trackStock,
  disabled,
  validity,
  invalid,
}: {
  variants: VariantDraft[];
  onChange: (variants: VariantDraft[]) => void;
  media: ProductMedia[];
  currency: string;
  productPrice: number | null;
  trackStock: boolean;
  disabled?: boolean;
  validity: (name: string) => (problem: string | null) => void;
  invalid: ReadonlyMap<string, string>;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const keys = variants.map(comboKey);
  const live = new Set(keys.filter((key) => picked.has(key)));
  const set = (key: string, change: Partial<VariantDraft>) =>
    onChange(
      variants.map((variant) =>
        comboKey(variant) === key ? { ...variant, ...change } : variant,
      ),
    );
  const priceHint = moneyInput(productPrice, currency);
  const offered = variants.filter((variant) => variant.available).length;
  // What the marked prices say, each once (moneyProblem).
  const problems = [
    ...new Set(
      [...invalid]
        .filter(([name]) => name.startsWith("variant:"))
        .map(([, problem]) => problem),
    ),
  ];
  return (
    <div className="grid gap-2.5">
      <p className="text-muted-foreground leading-[1.6]">
        {variants.length} {variants.length === 1 ? "variant" : "variants"},{" "}
        {offered} on sale. A blank price uses the product's price. Turn off a
        combination you don't make: visitors see it greyed out.
      </p>
      {!disabled && (
        <BulkSet
          count={variants.length}
          picked={live.size}
          currency={currency}
          trackStock={trackStock}
          onApply={(change) => {
            const targets = live.size ? live : new Set(keys);
            onChange(
              variants.map((variant) =>
                targets.has(comboKey(variant))
                  ? { ...variant, ...change }
                  : variant,
              ),
            );
          }}
        />
      )}
      <div className="overflow-x-auto rounded-lg border border-(--fr-card-border)">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <caption className="sr-only">Variants</caption>
          <thead>
            <tr className="border-(--fr-card-border) border-b text-muted-foreground">
              {!disabled && (
                <th className="w-8 px-2 py-1.5 font-normal">
                  <Checkbox
                    aria-label="Pick every variant"
                    checked={tickState(live.size, variants.length)}
                    onCheckedChange={(value) =>
                      setPicked(value === true ? new Set(keys) : new Set())
                    }
                  />
                </th>
              )}
              <th className="px-2 py-1.5 font-normal">Variant</th>
              <th className="w-30 px-2 py-1.5 font-normal">Price</th>
              <th className="w-30 px-2 py-1.5 font-normal">Compare-at</th>
              <th className="w-32 px-2 py-1.5 font-normal">SKU</th>
              {trackStock && (
                <th className="w-22 px-2 py-1.5 font-normal">Stock</th>
              )}
              <th className="w-30 px-2 py-1.5 font-normal">Image</th>
              <th className="w-16 px-2 py-1.5 font-normal">On sale</th>
            </tr>
          </thead>
          <tbody>
            {variants.map((variant) => {
              const key = comboKey(variant);
              const name = comboName(variant);
              return (
                <tr
                  key={key}
                  className="border-(--fr-card-border) border-b last:border-b-0 data-[off=true]:text-muted-foreground"
                  data-off={!variant.available}
                >
                  {!disabled && (
                    <td className="px-2 py-1">
                      <Checkbox
                        aria-label={`Pick ${name}`}
                        checked={live.has(key)}
                        onCheckedChange={(value) =>
                          setPicked((current) => {
                            const next = new Set(current);
                            if (value === true) next.add(key);
                            else next.delete(key);
                            return next;
                          })
                        }
                      />
                    </td>
                  )}
                  <th scope="row" className="px-2 py-1 font-[550]">
                    {name}
                  </th>
                  <td className="px-2 py-1">
                    <MoneyInput
                      aria-label={`Price for ${name}`}
                      currency={currency}
                      value={variant.price}
                      placeholder={priceHint}
                      disabled={disabled}
                      onChange={(price) => set(key, { price })}
                      onValidity={validity(`variant:${key}:price`)}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <MoneyInput
                      aria-label={`Compare-at price for ${name}`}
                      currency={currency}
                      value={variant.compareAtPrice}
                      disabled={disabled}
                      onChange={(compareAtPrice) =>
                        set(key, { compareAtPrice })
                      }
                      onValidity={validity(`variant:${key}:compare`)}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <Input
                      aria-label={`SKU for ${name}`}
                      value={variant.sku}
                      maxLength={storeLimits.sku}
                      spellCheck={false}
                      disabled={disabled}
                      onChange={(event) =>
                        set(key, { sku: event.target.value })
                      }
                    />
                  </td>
                  {trackStock && (
                    <td className="px-2 py-1">
                      <StockInput
                        label={`Stock for ${name}`}
                        value={variant.stock}
                        disabled={disabled}
                        onChange={(stock) => set(key, { stock })}
                      />
                    </td>
                  )}
                  <td className="px-2 py-1">
                    <VariantImage
                      label={`Image for ${name}`}
                      value={variant.image}
                      media={media}
                      disabled={disabled}
                      onChange={(image) => set(key, { image })}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <Switch
                      aria-label={`Sell ${name}`}
                      checked={variant.available}
                      disabled={disabled}
                      onCheckedChange={(available) => set(key, { available })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {problems.length > 0 && (
        <div role="alert" className="grid text-[11px] text-destructive">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Units in stock: a whole number from 0. */
export function StockInput({
  label,
  id,
  value,
  onChange,
  disabled,
}: {
  label?: string;
  id?: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <Input
      id={id}
      aria-label={label}
      type="number"
      inputMode="numeric"
      min={0}
      max={storeLimits.stock}
      step={1}
      value={String(value)}
      disabled={disabled}
      onChange={(event) => {
        const next = Math.floor(Number(event.target.value));
        onChange(
          Number.isFinite(next)
            ? Math.min(storeLimits.stock, Math.max(0, next))
            : 0,
        );
      }}
    />
  );
}

const noImage = "__none";

/** One of the product's images, shown when this combination is picked. */
function VariantImage({
  label,
  value,
  media,
  onChange,
  disabled,
}: {
  label: string;
  value: string | null;
  media: ProductMedia[];
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const index = media.findIndex((item) => item.src === value);
  return (
    <Select
      value={index >= 0 ? (value ?? noImage) : noImage}
      disabled={disabled || media.length === 0}
      onValueChange={(next) => onChange(next === noImage ? null : next)}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={noImage}>Cover</SelectItem>
        {media.map((item, at) => (
          <SelectItem key={item.src} value={item.src}>
            <span className="flex items-center gap-2">
              <img
                src={item.src}
                alt=""
                className="size-5 rounded-sm object-cover"
              />
              Image {at + 1}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
