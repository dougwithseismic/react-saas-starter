import assert from "node:assert/strict";
import test from "node:test";
import { loggedPath } from "../../src/middleware/request-log.js";

// A resume link refills its buyer's cart and brings their code (PRD 151):
// the logs keep neither the link nor the API call that reads and takes it.
test("abandoned checkouts' resume links are logged without their secret", () => {
  assert.equal(
    loggedPath("/api/store/checkout/resume/rl_1.c2lnbmF0dXJl"),
    "/api/store/checkout/resume/:token",
  );
  assert.equal(
    loggedPath("/checkout/resume/rl_1.c2lnbmF0dXJl"),
    "/checkout/resume/:token",
  );
  // The checkout itself carries no secret.
  assert.equal(
    loggedPath("/api/store/checkout/session"),
    "/api/store/checkout/session",
  );
  assert.equal(loggedPath("/checkout"), "/checkout");
});
