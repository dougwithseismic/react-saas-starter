/*
 * Admin → Store → Settings → Invoices (PRD 147, part C3): the seller an
 * invoice names (the site's name unless another is given), its address and
 * VAT number, a note printed on every invoice, and whether checkout asks a
 * business buyer for its company and VAT number. An invoice keeps these as
 * they were when it was first opened.
 */
import {
  type StoreOverview,
  type StoreSettings,
  storeSettingsSchema,
} from "@repo/contracts";
import { Button, Field, Input, Switch, Textarea, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { post } from "../../../lib/api";
import { siteSettingsOptions } from "../../admin/queries";
import { refreshStore } from "../queries";

type InvoiceFields = Pick<
  StoreSettings,
  | "invoiceName"
  | "invoiceAddress"
  | "taxNumber"
  | "invoiceNote"
  | "collectTaxIds"
>;

const fieldsOf = (settings: StoreSettings): InvoiceFields => ({
  invoiceName: settings.invoiceName,
  invoiceAddress: settings.invoiceAddress,
  taxNumber: settings.taxNumber,
  invoiceNote: settings.invoiceNote,
  collectTaxIds: settings.collectTaxIds,
});

export function InvoiceSettings({
  overview,
  readOnly,
}: {
  overview: StoreOverview;
  readOnly: boolean;
}) {
  // An empty name is the site's: shown as the placeholder.
  const site = useQuery(siteSettingsOptions);
  const ids = {
    name: useId(),
    address: useId(),
    tax: useId(),
    note: useId(),
    collect: useId(),
  };
  const saved = fieldsOf(overview.settings);
  const [draft, setDraft] = useState(saved);
  const changed = (Object.keys(saved) as (keyof InvoiceFields)[]).some(
    (key) => draft[key] !== saved[key],
  );
  const set = <K extends keyof InvoiceFields>(
    key: K,
    value: InvoiceFields[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: () =>
      post(
        "/api/admin/store/settings",
        storeSettingsSchema,
        { ...overview.settings, ...draft },
        "PUT",
      ),
    onSuccess: () => {
      refreshStore();
      toast.success("Invoice settings saved");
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
        find="store.invoiceName"
        label="Seller name"
        htmlFor={ids.name}
        hint="Your business's legal name, as it should appear on invoices."
      >
        <Input
          id={ids.name}
          value={draft.invoiceName}
          placeholder={site.data?.name}
          maxLength={200}
          disabled={readOnly}
          onChange={(event) => set("invoiceName", event.target.value)}
        />
      </Field>
      <Field find="store.invoiceAddress" label="Address" htmlFor={ids.address}>
        <Textarea
          id={ids.address}
          value={draft.invoiceAddress}
          rows={3}
          maxLength={1000}
          disabled={readOnly}
          onChange={(event) => set("invoiceAddress", event.target.value)}
        />
      </Field>
      <Field
        find="store.taxNumber"
        label="VAT number"
        htmlFor={ids.tax}
        hint="With one, an invoice that charged tax is titled “VAT invoice”."
      >
        <Input
          id={ids.tax}
          value={draft.taxNumber}
          maxLength={60}
          className="max-w-80"
          disabled={readOnly}
          onChange={(event) => set("taxNumber", event.target.value)}
        />
      </Field>
      <Field
        find="store.invoiceNote"
        label="Note on every invoice"
        htmlFor={ids.note}
        hint="Company number, payment terms, or wording your accountant asks for, like a reverse-charge line."
      >
        <Textarea
          id={ids.note}
          value={draft.invoiceNote}
          rows={2}
          maxLength={1000}
          disabled={readOnly}
          onChange={(event) => set("invoiceNote", event.target.value)}
        />
      </Field>
      <div
        data-find="store.collectTaxIds"
        className="flex items-start justify-between gap-3"
      >
        <label htmlFor={ids.collect} className="grid gap-0.5">
          <span className="text-foreground">
            Ask for a company and VAT number
          </span>
          <span className="text-muted-foreground">
            {draft.collectTaxIds
              ? "Checkout lets a business buyer give its name and VAT number, printed on their invoice."
              : "Checkout asks for no business details."}
          </span>
        </label>
        <Switch
          id={ids.collect}
          checked={draft.collectTaxIds}
          disabled={readOnly}
          onCheckedChange={(on) => set("collectTaxIds", on)}
        />
      </div>
      {!readOnly && (
        <span className="flex justify-end gap-2">
          {changed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDraft(saved)}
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
