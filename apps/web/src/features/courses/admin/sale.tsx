/*
 * Selling a course alone in the store (PRD 99, part C1), on its Access tab:
 * a switch and a price. Saving makes (the first time) or updates the
 * course's one store product, whose price is the only one there is; Admin
 * → Store edits the same product. Taking it off sale makes the product a
 * draft, and keeps its orders and its price for next time.
 */
import { formatPrice, productPath } from "@repo/contracts";
import { Alert, Button, Field, SettingsCard, Switch, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { MoneyInput } from "../../store/admin/shared";
import {
  adminCourseSaleOptions,
  refreshStore,
  saveCourseSale,
} from "../../store/queries";

export function CourseSaleCard({
  courseId,
  published,
  readOnly,
}: {
  courseId: string;
  published: boolean;
  readOnly: boolean;
}) {
  const ids = { onSale: useId(), price: useId() };
  const query = useQuery(adminCourseSaleOptions(courseId));
  const sale = query.data?.sale ?? null;
  const [onSale, setOnSale] = useState(false);
  const [price, setPrice] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // What the server has, whenever it changes (a save here or in the store).
  useEffect(() => {
    setOnSale(sale?.onSale ?? false);
    setPrice(sale?.price ?? null);
  }, [sale?.onSale, sale?.price]);
  const save = useMutation({
    mutationFn: () => saveCourseSale(courseId, { onSale, price: price ?? 0 }),
    onSuccess: (next) => {
      refreshStore();
      toast.success(
        next.sale?.onSale
          ? "On sale in the store."
          : "Saved. It isn't on sale in the store.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  if (query.isPending) return <Loading />;
  if (query.isError)
    return (
      <QueryError error={query.error} retry={() => void query.refetch()} />
    );
  const currency = query.data.currency;
  const dirty =
    onSale !== (sale?.onSale ?? false) || price !== (sale?.price ?? null);
  // Free goes through its access above, which needs no checkout.
  const free = price === 0;
  const blocked = (onSale && !published) || free;
  // Its own words, not a second Save beside the access form's.
  const action = sale?.onSale
    ? onSale
      ? "Update the price"
      : "Take it off sale"
    : onSale || price === (sale?.price ?? null)
      ? "Put it on sale"
      : "Update the price";
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (price === null || problem || blocked) return;
        save.mutate();
      }}
    >
      <SettingsCard
        title="Sold in the store"
        description="Anyone can buy it on its own, whatever their plan: paying opens it on their account, and a full refund closes it again. Plans and bundles still open it as above."
      >
        <fieldset disabled={readOnly} className="contents">
          <legend className="sr-only">Sold in the store</legend>
          <div className="flex items-start justify-between gap-3">
            <label htmlFor={ids.onSale} className="grid gap-0.5">
              <span className="text-foreground">Sell it in the store</span>
              <span className="text-muted-foreground">
                Its page shows a Buy button, and it has a page in the shop.
              </span>
            </label>
            <Switch
              id={ids.onSale}
              checked={onSale}
              onCheckedChange={setOnSale}
            />
          </div>
          <Field
            label="Price"
            htmlFor={ids.price}
            error={
              problem ??
              (free
                ? "A course can't be sold for nothing: to give it away, tick Free with an account above"
                : onSale && price === null
                  ? "Give it a price to sell it"
                  : null)
            }
          >
            <MoneyInput
              id={ids.price}
              className="max-w-48"
              currency={currency}
              value={price}
              onChange={setPrice}
              onValidity={setProblem}
            />
          </Field>
        </fieldset>
        {onSale && !published && (
          <p role="alert" className="text-[12px] text-destructive">
            Publish the course before you put it on sale.
          </p>
        )}
        {sale && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link
              to="/admin/store/products/$productId"
              params={{ productId: sale.productId }}
              className="text-tint hover:underline"
            >
              Open its product in Admin → Store
            </Link>
            {sale.onSale && (
              <a
                href={productPath(sale.slug)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-tint hover:underline"
              >
                View it in the shop
                <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        )}
      </SettingsCard>
      {sale && !sale.onSale && sale.status === "archived" && (
        <Alert tone="info" title="Its product is archived">
          Turning on Sell it in the store puts it back on sale.
        </Alert>
      )}
      {!readOnly && (
        <div className="flex items-center justify-end gap-2.5">
          {sale?.onSale && sale.price !== null && !dirty && (
            <span className="text-muted-foreground">
              On sale at {formatPrice(sale.price, currency)}
            </span>
          )}
          <Button
            type="submit"
            disabled={!dirty || save.isPending || blocked || price === null}
          >
            {save.isPending ? "Saving…" : action}
          </Button>
        </div>
      )}
    </form>
  );
}
