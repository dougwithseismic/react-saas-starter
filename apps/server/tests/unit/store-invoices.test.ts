import assert from "node:assert/strict";
import test from "node:test";
import { pageWithoutQuery } from "../../src/modules/store/checkout-visitor.js";
import { invoiceable, taxAdded } from "../../src/modules/store/invoices.js";

// An invoice's tax lines follow the order's own amounts (PRD 147, part C3):
// added tax is what makes the parts sum to the total, whatever the store's
// "prices include tax" setting says today.
test("taxAdded: from the order's amounts, not the store's setting", () => {
  const order = { subtotal: 10_000, discount: 0, shipping: 0 };
  assert.equal(taxAdded({ ...order, tax: 2000, total: 12_000 }), true);
  assert.equal(taxAdded({ ...order, tax: 2000, total: 10_000 }), false);
  // With a discount and shipping.
  assert.equal(
    taxAdded({
      subtotal: 10_000,
      discount: 1000,
      shipping: 500,
      tax: 1900,
      total: 11_400,
    }),
    true,
  );
  assert.equal(
    taxAdded({
      subtotal: 10_000,
      discount: 1000,
      shipping: 500,
      tax: 1583,
      total: 9500,
    }),
    false,
  );
  // No tax charged: nothing added.
  assert.equal(taxAdded({ ...order, tax: 0, total: 10_000 }), false);
});

test("invoiceable: paid in one payment, and never a demo sample order", () => {
  const paid = {
    id: "order_1",
    status: "paid",
    instalments: null,
    stripeSubscriptionId: null,
  } as const;
  assert.equal(invoiceable(paid), true);
  assert.equal(invoiceable({ ...paid, id: "sample_order_3" }), false);
  assert.equal(invoiceable({ ...paid, status: "pending" }), false);
  assert.equal(invoiceable({ ...paid, instalments: 3 }), false);
  assert.equal(invoiceable({ ...paid, stripeSubscriptionId: "sub_1" }), false);
});

// A ticket checkout keeps its page without the query: a waitlist offer's
// link carries a signed token, and the page goes to Meta and TikTok.
test("pageWithoutQuery: origin and path only", () => {
  assert.equal(
    pageWithoutQuery("https://example.com/events/supper?offer=abc.def#tickets"),
    "https://example.com/events/supper",
  );
  assert.equal(
    pageWithoutQuery("https://example.com/events/supper"),
    "https://example.com/events/supper",
  );
  assert.equal(pageWithoutQuery("not a url"), undefined);
  assert.equal(pageWithoutQuery(undefined), undefined);
});
