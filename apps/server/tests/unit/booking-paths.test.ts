import assert from "node:assert/strict";
import test from "node:test";
import { loggedPath } from "../../src/middleware/request-log.js";

// A booking's link moves and cancels it and shows its booker (PRD 153): the
// logs keep neither the page's link nor the API calls that read and use it.
test("bookings' links are logged without their secret", () => {
  assert.equal(loggedPath("/bookings/bk_1.c2lnbmF0dXJl"), "/bookings/:token");
  assert.equal(
    loggedPath("/api/bookings/bk_1.c2lnbmF0dXJl"),
    "/api/bookings/:token",
  );
  for (const tail of ["/ics", "/move", "/cancel", "/slots"]) {
    assert.equal(
      loggedPath(`/api/bookings/bk_1.c2lnbmF0dXJl${tail}`),
      `/api/bookings/:token${tail}`,
    );
  }
  // The booking page and Admin → Bookings carry no secret.
  assert.equal(loggedPath("/api/book/intro-call"), "/api/book/intro-call");
  assert.equal(
    loggedPath("/api/admin/bookings/bk_1/cancel"),
    "/api/admin/bookings/bk_1/cancel",
  );
  assert.equal(loggedPath("/admin/bookings"), "/admin/bookings");
});
