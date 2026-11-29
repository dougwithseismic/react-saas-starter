import type { InvoiceRefunded } from "../billing/hooks.js";

// Refunds and lost chargebacks against a payment a revenue test booked
// (PRD 62). The same rules as affiliate commissions, kept separate so
// neither changes the other.

export type Taken = { refunded: number; disputed: number };
export const nothingTaken: Taken = { refunded: 0, disputed: 0 };

/**
 * What a refund or chargeback has taken from a payment so far. Stripe
 * reports a charge's refunds as a running total, so the largest seen wins:
 * a redelivered or late event changes nothing, and a second partial refund
 * adds only its own part. A chargeback is the disputed amount.
 */
export function afterRefund(
  previous: Taken,
  event: Pick<InvoiceRefunded, "reason" | "amountRefunded" | "fullyRefunded">,
  amountPaid: number,
): Taken {
  if (event.reason === "chargeback")
    return {
      refunded: previous.refunded,
      disputed: Math.max(previous.disputed, event.amountRefunded),
    };
  return {
    refunded: Math.max(
      previous.refunded,
      event.fullyRefunded ? amountPaid : event.amountRefunded,
    ),
    disputed: previous.disputed,
  };
}

/**
 * What a test keeps of a booked payment once `taken` is gone: the same
 * share of the net amount as is left of the amount paid, never below zero.
 * Refunds include tax, so a full refund of a taxed payment leaves 0, not
 * minus the tax.
 */
export function netAfterRefunds(
  net: number,
  amountPaid: number,
  taken: Taken,
): number {
  const gone = Math.min(amountPaid, taken.refunded + taken.disputed);
  if (net <= 0 || amountPaid <= 0 || gone >= amountPaid) return 0;
  return Math.max(0, Math.round((net * (amountPaid - gone)) / amountPaid));
}
