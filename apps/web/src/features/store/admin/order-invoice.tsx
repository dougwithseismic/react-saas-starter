/*
 * An order's invoice on its page (PRD 147, part C3): the link to open and
 * print it, and correcting the buyer's company, VAT number and address on
 * it (a buyer who forgot to give them at checkout). The invoice then says
 * it was corrected; its number and lines never change. Hidden from the
 * read-only demo, which gets no link.
 */
import { type AdminOrder, invoiceBuyerSchema } from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ExternalLink, FileText } from "lucide-react";
import { useId, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { queryClient } from "../../../lib/query-client";
import { adminInvoiceOptions, saveInvoiceBuyer } from "../order-queries";

function CorrectDialog({
  order,
  onOpenChange,
}: {
  order: AdminOrder;
  onOpenChange: (open: boolean) => void;
}) {
  const ids = { company: useId(), tax: useId(), address: useId() };
  // Opening it issues the invoice if nobody has yet: its number is taken.
  const invoice = useQuery(adminInvoiceOptions(order.id));
  const buyer = invoice.data?.invoice?.buyer;
  const [draft, setDraft] = useState<{
    company: string;
    taxId: string;
    address: string;
  } | null>(null);
  const shown = draft ?? {
    company: buyer?.company ?? "",
    taxId: buyer?.taxId ?? "",
    address: buyer?.address ?? "",
  };
  const save = useMutation({
    mutationFn: () =>
      saveInvoiceBuyer(order.id, invoiceBuyerSchema.parse(shown)),
    onSuccess: (saved) => {
      queryClient.setQueryData(adminInvoiceOptions(order.id).queryKey, saved);
      toast.success(
        saved.invoice ? `Invoice ${saved.invoice.number} corrected` : "Saved",
      );
      onOpenChange(false);
    },
    onError: (failure) => toast.error(failure.message),
  });
  const edit = (key: keyof typeof shown, value: string) =>
    setDraft({ ...shown, [key]: value });
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>
              Correct invoice {invoice.data?.invoice?.number ?? ""}
            </DialogTitle>
            <DialogDescription>
              The buyer's business details, as they should be printed. The
              invoice will say it was corrected today.
            </DialogDescription>
          </div>
          {invoice.isError ? (
            <QueryError error={invoice.error} retry={() => invoice.refetch()} />
          ) : (
            <>
              <Field label="Company" htmlFor={ids.company} optional>
                <Input
                  id={ids.company}
                  value={shown.company}
                  maxLength={200}
                  disabled={invoice.isPending}
                  onChange={(event) => edit("company", event.target.value)}
                />
              </Field>
              <Field label="VAT number" htmlFor={ids.tax} optional>
                <Input
                  id={ids.tax}
                  value={shown.taxId}
                  maxLength={60}
                  spellCheck={false}
                  disabled={invoice.isPending}
                  onChange={(event) => edit("taxId", event.target.value)}
                />
              </Field>
              <Field label="Address" htmlFor={ids.address} optional>
                <Textarea
                  id={ids.address}
                  value={shown.address}
                  rows={4}
                  maxLength={1000}
                  disabled={invoice.isPending}
                  onChange={(event) => edit("address", event.target.value)}
                />
              </Field>
            </>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={save.isPending}
              disabled={invoice.isPending || invoice.isError}
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OrderInvoice({
  order,
  readOnly,
}: {
  order: AdminOrder;
  readOnly: boolean;
}) {
  const [correcting, setCorrecting] = useState(false);
  if (!order.invoiceUrl) return null;
  return (
    <SettingsCard title="Invoice">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="secondary">
          <a href={order.invoiceUrl} target="_blank" rel="noreferrer">
            <FileText aria-hidden />
            Open invoice
            <ExternalLink aria-hidden />
          </a>
        </Button>
        {!readOnly && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setCorrecting(true)}
          >
            Correct buyer details
          </Button>
        )}
      </div>
      {correcting && (
        <CorrectDialog order={order} onOpenChange={setCorrecting} />
      )}
    </SettingsCard>
  );
}
