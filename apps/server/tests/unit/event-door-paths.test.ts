import assert from "node:assert/strict";
import test from "node:test";
import { loggedPath } from "../../src/middleware/request-log.js";

// A door staff link lets whoever has it in (PRD 147, part C1), and a
// ticket's link opens the ticket: the logs keep neither.
test("door staff links and ticket links are logged without their secret", () => {
  assert.equal(
    loggedPath("/api/door/evt_1.3.c2lnbmF0dXJl/scans"),
    "/api/door/evt_1.:link/scans",
  );
  assert.equal(loggedPath("/door/evt_1.3.c2lnbmF0dXJl"), "/door/evt_1.:link");
  // An admin's door page is the event's id, which isn't a secret.
  assert.equal(loggedPath("/api/door/evt_1"), "/api/door/evt_1");
  assert.equal(
    loggedPath("/api/tickets/t_1.c2ln/transfer"),
    "/api/tickets/:token/transfer",
  );
  assert.equal(loggedPath("/tickets/t_1.c2ln"), "/tickets/:token");
  assert.equal(
    loggedPath("/api/tickets/waitlist/w_1.c2ln/leave"),
    "/api/tickets/waitlist/:token/leave",
  );
});

// An after-event feedback link (part C2) is an attendee's own.
test("feedback links are logged without their token", () => {
  assert.equal(loggedPath("/feedback/ZXZ0.c2ln"), "/feedback/:token");
  assert.equal(
    loggedPath("/api/event-feedback/ZXZ0.c2ln"),
    "/api/event-feedback/:token",
  );
  assert.equal(
    loggedPath("/api/event-messages/stop/one-click"),
    "/api/event-messages/stop/one-click",
  );
});

// An order's invoice link (part C3) shows the buyer's details.
test("invoice links are logged without their token", () => {
  assert.equal(loggedPath("/invoices/ord_1.c2ln"), "/invoices/:token");
  assert.equal(
    loggedPath("/api/store/invoices/ord_1.c2ln"),
    "/api/store/invoices/:token",
  );
  assert.equal(
    loggedPath("/api/admin/store/orders/ord_1/invoice"),
    "/api/admin/store/orders/ord_1/invoice",
  );
});
