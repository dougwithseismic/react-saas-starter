/*
 * Admin → Store → Settings → Checkout (PRD 93, part B): where the store
 * ships and for how much (flat rates by group of countries, free over an
 * amount), whether Stripe Tax works tax out, whether checkout asks for a
 * discount code, and for a phone number. Checkout itself is Stripe's form;
 * these decide what it offers. Until Stripe is connected, the store shows
 * the basket and a labelled checkout preview, or, switched off, no buying
 * at all (PRD 104, part B).
 */
import {
  type CountryCode,
  countryFlag,
  countryName,
  formatPrice,
  type ShippingZone,
  type StoreOverview,
  type StoreSettings,
  storeSettingsSchema,
  unshippableCountries,
} from "@repo/contracts";
import { Alert, Button, Field, Input, Switch, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { CountryPicker } from "../../../components/country-picker";
import { post } from "../../../lib/api";
import { cartKey, checkoutInfoOptions } from "../cart/queries";
import { refreshStore } from "../queries";
import { MoneyInput, useValidity } from "./shared";

type Draft = Pick<
  StoreSettings,
  | "shippingZones"
  | "taxMode"
  | "promotionCodes"
  | "collectPhone"
  | "checkoutPreview"
>;
const draftOf = (settings: StoreSettings): Draft => ({
  shippingZones: settings.shippingZones,
  taxMode: settings.taxMode,
  promotionCodes: settings.promotionCodes,
  collectPhone: settings.collectPhone,
  checkoutPreview: settings.checkoutPreview,
});
const limits = { zones: 20, rates: 5 };
const newZone = (): ShippingZone => ({
  name: "",
  countries: [],
  rates: [{ name: "Standard", amount: 0, freeOver: null }],
});

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
  find,
}: {
  label: string;
  hint: ReactNode;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  find?: string;
}) {
  const id = useId();
  return (
    <div data-find={find} className="flex items-start justify-between gap-3">
      <label htmlFor={id} className="grid gap-0.5">
        <span className="text-foreground">{label}</span>
        <span className="text-muted-foreground">{hint}</span>
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}

function ZoneEditor({
  zone,
  index,
  zones,
  currency,
  readOnly,
  issue,
  report,
  onChange,
  onRemove,
}: {
  zone: ShippingZone;
  index: number;
  zones: ShippingZone[];
  currency: string;
  readOnly: boolean;
  issue: (path: (string | number)[]) => string | null;
  report: (name: string) => (problem: string | null) => void;
  onChange: (zone: ShippingZone) => void;
  onRemove: () => void;
}) {
  const ids = { name: useId(), country: useId() };
  const named = zone.name.trim() || `Zone ${index + 1}`;
  const addCountry = (code: CountryCode) => {
    if (zone.countries.includes(code)) return;
    if (unshippableCountries.has(code)) {
      toast.error(`Stripe can't ship to ${countryName(code)}.`);
      return;
    }
    const other = zones.find(
      (each, at) => at !== index && each.countries.includes(code),
    );
    if (other) {
      toast.error(
        `${countryName(code)} is in ${other.name.trim() || "another zone"} already.`,
      );
      return;
    }
    onChange({ ...zone, countries: [...zone.countries, code] });
  };
  const setRate = (at: number, rate: ShippingZone["rates"][number]) =>
    onChange({
      ...zone,
      rates: zone.rates.map((each, i) => (i === at ? rate : each)),
    });
  return (
    <fieldset
      disabled={readOnly}
      className="grid gap-3 rounded-[10px] border border-(--fr-card-border) p-3"
    >
      <legend className="sr-only">{named}</legend>
      <div className="flex items-end gap-2">
        <Field
          label="Zone"
          htmlFor={ids.name}
          className="flex-1"
          error={issue(["shippingZones", index, "name"])}
        >
          <Input
            id={ids.name}
            value={zone.name}
            maxLength={60}
            placeholder="United Kingdom"
            onChange={(event) =>
              onChange({ ...zone, name: event.target.value })
            }
          />
        </Field>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${named}`}
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={ids.country} className="text-foreground">
          Countries
        </label>
        {zone.countries.length > 0 && (
          <ul
            className="flex flex-wrap gap-1"
            aria-label={`${named} countries`}
          >
            {zone.countries.map((code) => (
              <li
                key={code}
                className="inline-flex h-5.5 items-center gap-0.5 rounded-sm bg-button pr-0.5 pl-1.5 text-foreground"
              >
                <span aria-hidden>{countryFlag(code)}</span>
                <span className="truncate">{countryName(code)}</span>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Remove ${countryName(code)}`}
                    className="grid size-4.5 place-content-center rounded-sm text-muted-foreground hover:text-foreground"
                    onClick={() =>
                      onChange({
                        ...zone,
                        countries: zone.countries.filter(
                          (each) => each !== code,
                        ),
                      })
                    }
                  >
                    <X className="size-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!readOnly && (
          <CountryPicker
            id={ids.country}
            value=""
            className="max-w-80"
            onChange={addCountry}
          />
        )}
        {issue(["shippingZones", index, "countries"]) && (
          <span className="text-[12px] text-destructive">
            {issue(["shippingZones", index, "countries"])}
          </span>
        )}
      </div>
      <div className="grid gap-2">
        <span className="text-foreground">Rates</span>
        {zone.rates.map((rate, at) => {
          const key = `zone-${index}-rate-${at}`;
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: rates have no ids; their order is their identity
              key={at}
              className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
            >
              <Field
                label="Name"
                className="max-sm:col-span-2"
                error={issue(["shippingZones", index, "rates", at, "name"])}
              >
                <Input
                  value={rate.name}
                  maxLength={60}
                  placeholder="Standard"
                  onChange={(event) =>
                    setRate(at, { ...rate, name: event.target.value })
                  }
                />
              </Field>
              <Field label="Costs">
                <MoneyInput
                  currency={currency}
                  value={rate.amount}
                  onChange={(amount) =>
                    setRate(at, { ...rate, amount: amount ?? 0 })
                  }
                  onValidity={report(`${key}-amount`)}
                />
              </Field>
              <Field label="Free over" optional>
                <MoneyInput
                  currency={currency}
                  value={rate.freeOver}
                  placeholder="Never"
                  onChange={(freeOver) => setRate(at, { ...rate, freeOver })}
                  onValidity={report(`${key}-free`)}
                />
              </Field>
              {!readOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove rate ${rate.name || at + 1}`}
                  disabled={zone.rates.length === 1}
                  onClick={() =>
                    onChange({
                      ...zone,
                      rates: zone.rates.filter((_, i) => i !== at),
                    })
                  }
                >
                  <X />
                </Button>
              )}
            </div>
          );
        })}
        {!readOnly && zone.rates.length < limits.rates && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="justify-self-start"
            onClick={() =>
              onChange({
                ...zone,
                rates: [
                  ...zone.rates,
                  { name: "Express", amount: 0, freeOver: null },
                ],
              })
            }
          >
            <Plus />
            Add rate
          </Button>
        )}
      </div>
    </fieldset>
  );
}

export function CheckoutSettings({
  overview,
  readOnly,
}: {
  overview: StoreOverview;
  readOnly: boolean;
}) {
  const settings = overview.settings;
  const currency = settings.currency;
  const client = useQueryClient();
  const info = useQuery(checkoutInfoOptions);
  const connected = info.data?.enabled === true;
  const [draft, setDraft] = useState<Draft>(() => draftOf(settings));
  const [attempted, setAttempted] = useState(false);
  const [invalid, report] = useValidity();
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(settings));
  const next = { ...settings, ...draft };
  const parsed = storeSettingsSchema.safeParse(next);
  const issue = (path: (string | number)[]) =>
    attempted && !parsed.success
      ? (parsed.error.issues.find(
          (each) => each.path.join(".") === path.join("."),
        )?.message ?? null)
      : null;
  const save = useMutation({
    mutationFn: () =>
      post("/api/admin/store/settings", storeSettingsSchema, next, "PUT"),
    onSuccess: () => {
      refreshStore();
      void info.refetch();
      // The cart says whether it opens the preview.
      void client.invalidateQueries({ queryKey: cartKey });
      setAttempted(false);
      toast.success("Checkout settings saved");
    },
    onError: (error) => toast.error(error.message),
  });
  const zones = draft.shippingZones;
  const setZones = (shippingZones: ShippingZone[]) =>
    setDraft((current) => ({ ...current, shippingZones }));
  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (changed && parsed.success && invalid.size === 0) save.mutate();
      }}
    >
      {info.data && !info.data.enabled && (
        <Alert tone="warning" title="Payments aren't connected">
          {settings.checkoutPreview
            ? "Visitors can fill a basket and see checkout, labelled as a preview; nobody can pay until Stripe's keys are set."
            : "Product pages show no Add to cart until Stripe's keys are set."}{" "}
          See{" "}
          <Link to="/admin/setup" className="underline">
            Setup
          </Link>{" "}
          for what to set.
        </Alert>
      )}
      <div data-find="store.shippingZones" className="grid gap-2">
        <span className="grid gap-0.5">
          <span className="font-[550] text-foreground">Shipping</span>
          <span className="text-muted-foreground">
            {zones.length === 0
              ? "No zones: checkout asks for an address anywhere Stripe ships, and shipping is free."
              : "Checkout asks where to ship first, and offers that zone's rates, cheapest first."}
          </span>
        </span>
        {zones.map((zone, index) => (
          <ZoneEditor
            // biome-ignore lint/suspicious/noArrayIndexKey: zones have no ids; their order is their identity
            key={index}
            zone={zone}
            index={index}
            zones={zones}
            currency={currency}
            readOnly={readOnly}
            issue={issue}
            report={report}
            onChange={(changedZone) =>
              setZones(
                zones.map((each, at) => (at === index ? changedZone : each)),
              )
            }
            onRemove={() => setZones(zones.filter((_, at) => at !== index))}
          />
        ))}
        {!readOnly && zones.length < limits.zones && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="justify-self-start"
            onClick={() => setZones([...zones, newZone()])}
          >
            <Plus />
            Add shipping zone
          </Button>
        )}
        {zones.some((zone) => zone.rates.some((rate) => rate.freeOver)) && (
          <span className="text-[12px] text-muted-foreground">
            A rate with Free over costs nothing once the order reaches it, like{" "}
            {formatPrice(5000, currency)}.
          </span>
        )}
      </div>
      <Toggle
        find="store.taxMode"
        label="Work out tax with Stripe Tax"
        hint={
          draft.taxMode === "stripe"
            ? "Stripe adds the tax for the buyer's address. Switch Stripe Tax on in your Stripe dashboard, with where you're registered."
            : "No tax is added at checkout."
        }
        checked={draft.taxMode === "stripe"}
        disabled={readOnly}
        onChange={(on) =>
          setDraft((current) => ({
            ...current,
            taxMode: on ? "stripe" : "off",
          }))
        }
      />
      <Toggle
        find="store.promotionCodes"
        label="Discount codes"
        hint={
          <>
            The cart takes a code. Make them in{" "}
            <Link to="/admin/store/discounts" className="underline">
              Discounts
            </Link>
            .
          </>
        }
        checked={draft.promotionCodes}
        disabled={readOnly}
        onChange={(promotionCodes) =>
          setDraft((current) => ({ ...current, promotionCodes }))
        }
      />
      <Toggle
        find="store.collectPhone"
        label="Ask for a phone number"
        hint="For couriers that text before they deliver."
        checked={draft.collectPhone}
        disabled={readOnly}
        onChange={(collectPhone) =>
          setDraft((current) => ({ ...current, collectPhone }))
        }
      />
      {/* Only matters while payments are off; once they're on, it waits. */}
      <Toggle
        find="store.checkoutPreview"
        label="Show a checkout preview while payments are off"
        hint={
          connected
            ? "Stripe is connected: checkout takes payments."
            : draft.checkoutPreview
              ? "Until Stripe is connected, visitors can use the basket and see checkout, labelled as a preview, with a card form nobody can pay through."
              : "Until Stripe is connected, products show no Add to cart or Buy now."
        }
        checked={draft.checkoutPreview}
        disabled={readOnly || connected}
        onChange={(checkoutPreview) =>
          setDraft((current) => ({ ...current, checkoutPreview }))
        }
      />
      {attempted && !parsed.success && (
        <p role="alert" className="text-[12px] text-destructive">
          {parsed.error.issues[0]?.message ?? "Something isn't valid."}
        </p>
      )}
      {!readOnly && (
        <span className="flex justify-end gap-2">
          {changed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft(draftOf(settings));
                setAttempted(false);
              }}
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
