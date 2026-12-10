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
