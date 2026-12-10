/*
 * An order's invoice (PRD 147, part C3), /invoices/<signed token>: the link
 * in the confirmation email, Account → Orders and Admin → Store → Orders.
 * A plain page made to print, or to save as a PDF from the print dialog:
 * the seller, the buyer (their company and VAT number when they gave one),
 * the lines, the tax Stripe charged, how it was paid, and any refund since.
 * No account needed: the link is the invoice. Never indexed.
 */
import { formatPrice, type StoreInvoice } from "@repo/contracts";
import { Alert, Button, Spinner } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import { ApiError } from "../../lib/auth-client";
import { invoiceOptions } from "./order-queries";
import "./invoice.css";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const paidWords: Record<StoreInvoice["paidWith"], string> = {
  online: "Paid online",
  cash: "Paid in cash at the door",
  card: "Paid by card at the door",
};

function Lines({ text }: { text: string }) {
  return text
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => (
      <span key={line} className="block">
        {line}
      </span>
    ));
}

export function InvoiceDocument({ invoice }: { invoice: StoreInvoice }) {
  const money = (amount: number) => formatPrice(amount, invoice.currency);
  const taxName = invoice.title === "VAT invoice" ? "VAT" : "Tax";
  const { seller, buyer } = invoice;
  return (
    <article className="inv-doc" aria-labelledby="inv-title">
      <header className="inv-head">
        <div>
          <h1 id="inv-title" className="inv-title">
            {invoice.title}
          </h1>
          <p className="inv-number">{invoice.number}</p>
        </div>
        <dl className="inv-dates">
          <div>
            <dt>Invoice date</dt>
            <dd>{day(invoice.issuedAt)}</dd>
          </div>
          <div>
            <dt>Date of supply</dt>
            <dd>{day(invoice.suppliedAt)}</dd>
          </div>
          <div>
            <dt>Order</dt>
            <dd>#{invoice.orderNumber}</dd>
          </div>
        </dl>
      </header>
      <section className="inv-parties">
        <div>
          <h2 className="inv-label">From</h2>
          {seller.name && <strong className="block">{seller.name}</strong>}
          <Lines text={seller.address} />
          {seller.taxNumber && (
            <span className="block">VAT number: {seller.taxNumber}</span>
          )}
        </div>
        <div>
          <h2 className="inv-label">Billed to</h2>
          {buyer.company && <strong className="block">{buyer.company}</strong>}
          {buyer.name && (
            <span className={buyer.company ? "block" : "block font-semibold"}>
              {buyer.name}
            </span>
          )}
          {buyer.email && <span className="block">{buyer.email}</span>}
          <Lines text={buyer.address} />
          {buyer.taxId && (
            <span className="block">VAT number: {buyer.taxId}</span>
          )}
        </div>
      </section>
      <table className="inv-lines">
        <thead>
          <tr>
            <th scope="col">Description</th>
            <th scope="col" className="inv-num">
              Qty
            </th>
            <th scope="col" className="inv-num">
              Unit price
            </th>
            <th scope="col" className="inv-num">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line, index) => (
            // Two lines can share a title and price: their place tells them apart.
            // biome-ignore lint/suspicious/noArrayIndexKey: the order's lines don't move
            <tr key={index}>
              <td>{line.title}</td>
              <td className="inv-num">{line.quantity}</td>
              <td className="inv-num">{money(line.unitPrice)}</td>
              <td className="inv-num">{money(line.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="inv-totals">
        <div>
          <dt>Subtotal</dt>
          <dd>{money(invoice.subtotal)}</dd>
        </div>
        {invoice.discount > 0 && (
          <div>
            <dt>
              Discount
              {invoice.discountCodes.length
                ? ` (${invoice.discountCodes.join(", ")})`
                : ""}
            </dt>
            <dd>−{money(invoice.discount)}</dd>
          </div>
        )}
        {invoice.shipping > 0 && (
          <div>
            <dt>Shipping</dt>
            <dd>{money(invoice.shipping)}</dd>
          </div>
        )}
        {invoice.tax > 0 && !invoice.pricesIncludeTax && (
          <div>
            <dt>{taxName}</dt>
            <dd>{money(invoice.tax)}</dd>
          </div>
        )}
        <div className="inv-total">
          <dt>Total</dt>
          <dd>{money(invoice.total)}</dd>
        </div>
        {invoice.tax > 0 && invoice.pricesIncludeTax && (
          <div>
            <dt>Includes {taxName}</dt>
            <dd>{money(invoice.tax)}</dd>
          </div>
        )}
      </dl>
      <p className="inv-paid">
        {paidWords[invoice.paidWith]} on {day(invoice.suppliedAt)}.
        {invoice.refunded > 0 &&
          ` ${money(invoice.refunded)} refunded${invoice.refundedAt ? ` on ${day(invoice.refundedAt)}` : ""}.`}
      </p>
      {invoice.note && <p className="inv-note">{invoice.note}</p>}
      {invoice.amendedAt && (
        <p className="inv-fine">
          The buyer's details were corrected on {day(invoice.amendedAt)}.
        </p>
      )}
    </article>
  );
}

export default function InvoicePage() {
  const { token } = useParams({ from: "/invoices/$token" });
  const query = useQuery(invoiceOptions(token));
  if (query.isPending)
    return (
      <main className="inv-page">
        <Spinner label="Opening the invoice" />
      </main>
    );
  if (query.isError)
    return (
      <main className="inv-page">
        <Alert tone="danger" title="This invoice can't be opened">
          {query.error instanceof ApiError && query.error.status === 404
            ? "The link isn't right, or the order hasn't been paid. Copy the whole link from your email."
            : "Something went wrong. Try again in a moment."}
        </Alert>
      </main>
    );
  return (
    <main className="inv-page">
      <div className="inv-tools">
        <Button type="button" variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden />
          Print or save as PDF
        </Button>
      </div>
      <InvoiceDocument invoice={query.data} />
    </main>
  );
}
