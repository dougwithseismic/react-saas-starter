/*
 * Admin → Store → Settings (PRD 93, part A): the currency every price is
 * in, whether prices include tax, checkout's shipping, tax and codes (part
 * B), invoices (PRD 147, part C3), and the two system pages that show
 * every product and category.
 */
import {
  formatPrice,
  planCurrency,
  plans,
  type StoreOverview,
  type StoreSettings,
  storeCurrencies,
  storeSettingsSchema,
} from "@repo/contracts";
import {
  Button,
  Field,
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
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ListToolbar, Tile } from "../../admin/list";
import { refreshStore, storeOverviewOptions } from "../queries";
import { CheckoutSettings } from "./checkout-settings";
import { InvoiceSettings } from "./invoice-settings";
import { StorePagesAlert, StoreTabs, useReadOnly } from "./shared";

const currencyName = (code: string) => {
  try {
    return (
      new Intl.DisplayNames(undefined, { type: "currency" }).of(code) ?? code
    );
  } catch {
    return code;
  }
};

function SettingsForm({
  overview,
  readOnly,
}: {
  overview: StoreOverview;
  readOnly: boolean;
}) {
  const ids = { currency: useId(), tax: useId() };
  const [draft, setDraft] = useState<StoreSettings>(overview.settings);
  const changed =
    draft.currency !== overview.settings.currency ||
    draft.pricesIncludeTax !== overview.settings.pricesIncludeTax;
  const save = useMutation({
    // Only this form's fields: Checkout below saves its own.
    mutationFn: () =>
      post(
        "/api/admin/store/settings",
        storeSettingsSchema,
        {
          ...overview.settings,
          currency: draft.currency,
          pricesIncludeTax: draft.pricesIncludeTax,
        },
        "PUT",
      ),
    onSuccess: () => {
      refreshStore();
      toast.success("Store settings saved");
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) save.mutate();
      }}
    >
      <Field
        find="store.currency"
        label="Currency"
        htmlFor={ids.currency}
        hint={
          overview.counts.products > 0
            ? `Prices are kept as numbers, so changing it relabels them: ${formatPrice(1250, overview.settings.currency)} becomes ${formatPrice(1250, draft.currency)}.`
            : `Every price is shown in it, like ${formatPrice(1250, draft.currency)}.`
        }
      >
        <Select
          value={draft.currency}
          disabled={readOnly}
          onValueChange={(currency) =>
            setDraft((current) => ({
              ...current,
              currency: currency as StoreSettings["currency"],
            }))
          }
        >
          <SelectTrigger id={ids.currency} className="max-w-80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {storeCurrencies.map((code) => (
              <SelectItem key={code} value={code}>
                {code} · {currencyName(code)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {draft.currency !== planCurrency && (
        <p className="text-muted-foreground" data-testid="plan-currency">
          Plans are billed in {planCurrency} ({plans.pro.name} is{" "}
          {plans.pro.price}), as their Stripe prices are, so the site shows two
          currencies. Choose {planCurrency} to show one.
        </p>
      )}
      <div
        data-find="store.pricesIncludeTax"
        className="flex items-start justify-between gap-3"
      >
        <label htmlFor={ids.tax} className="grid gap-0.5">
          <span className="text-foreground">Prices include tax</span>
          <span className="text-muted-foreground">
            {draft.pricesIncludeTax
              ? "Product pages say “Tax included.”"
              : "Product pages say tax is added at checkout."}
          </span>
        </label>
        <Switch
          id={ids.tax}
          checked={draft.pricesIncludeTax}
          disabled={readOnly}
          onCheckedChange={(pricesIncludeTax) =>
            setDraft((current) => ({ ...current, pricesIncludeTax }))
          }
        />
      </div>
      {!readOnly && (
        <span className="flex justify-end gap-2">
          {changed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDraft(overview.settings)}
            >
              Discard
            </Button>
          )}
          <Button type="submit" loading={save.isPending} disabled={!changed}>
            Save
          </Button>
        </span>
      )}
    </form>
  );
}

const pageNames = {
  product: {
    title: "Product page",
    shows: "Every product, at /products/…",
  },
  category: {
    title: "Category page",
    shows: "Every category and the whole shop, at /shop and /shop/…",
  },
} as const;

export default function AdminStoreSettingsPage() {
  const readOnly = useReadOnly();
  const overview = useQuery(storeOverviewOptions);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Store" titleOnPhones={false}>
        <StoreTabs current="/admin/store/settings" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-180 gap-7.5 px-5 pt-8 pb-20">
          {overview.isError ? (
            <QueryError
              error={overview.error}
              retry={() => overview.refetch()}
            />
          ) : overview.isPending ? (
            <Loading />
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2.5">
                <Tile label="Products" value={overview.data.counts.products} />
                <Tile label="On sale" value={overview.data.counts.active} />
                <Tile
                  label="Categories"
                  value={overview.data.counts.categories}
                />
              </div>
              <SettingsCard
                find="store.prices"
                title="Prices"
                description="Money is kept to the smallest unit (pence, cents) and shown in the visitor's own number style."
              >
                <SettingsForm
                  key={`${overview.data.settings.currency}-${overview.data.settings.pricesIncludeTax}`}
                  overview={overview.data}
                  readOnly={readOnly}
                />
              </SettingsCard>
              <SettingsCard
                find="store.checkout"
                title="Checkout"
                description="Buyers pay on Stripe's form inside your site. These decide where you ship, what it costs and what the form asks for."
              >
                <CheckoutSettings
                  key={JSON.stringify([
                    overview.data.settings.shippingZones,
                    overview.data.settings.taxMode,
                    overview.data.settings.promotionCodes,
                    overview.data.settings.collectPhone,
                    overview.data.settings.checkoutPreview,
                  ])}
                  overview={overview.data}
                  readOnly={readOnly}
                />
              </SettingsCard>
              <SettingsCard
                find="store.invoices"
                title="Invoices"
                description="Every order paid in one go has an invoice to view and print, linked from its confirmation email and order pages. It keeps these details as they were when it was first opened."
              >
                <InvoiceSettings
                  key={JSON.stringify([
                    overview.data.settings.invoiceName,
                    overview.data.settings.invoiceAddress,
                    overview.data.settings.taxNumber,
                    overview.data.settings.invoiceNote,
                    overview.data.settings.collectTaxIds,
                  ])}
                  overview={overview.data}
                  readOnly={readOnly}
                />
              </SettingsCard>
              <SettingsCard
                find="store.pages"
                title="Store pages"
                description="Two pages you design once in the editor show every product and every category. Blocks on them read the product or category at the address."
              >
                <StorePagesAlert />
                <ul className="grid gap-2">
                  {overview.data.pages.map((page) => (
                    <li
                      key={page.kind}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="grid gap-0.5">
                        <span className="font-[550] text-foreground">
                          {pageNames[page.kind].title}
                        </span>
                        <span className="text-muted-foreground">
                          {pageNames[page.kind].shows}
                          {page.id && !page.published ? " · Not published" : ""}
                          {!page.id ? " · Missing" : ""}
                        </span>
                      </span>
                      {page.id && (
                        <Button asChild size="sm" variant="secondary">
                          <Link
                            to="/admin/pages/$pageId/edit"
                            params={{ pageId: page.id }}
                          >
                            Design it
                          </Link>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </SettingsCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
