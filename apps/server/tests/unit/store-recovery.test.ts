import assert from "node:assert/strict";
import test from "node:test";
import { checkoutRecoveryMessage } from "@repo/contracts";
import {
  readResumeToken,
  resumeToken,
} from "../../src/modules/store/recovery.js";

// Win back abandoned checkouts (PRD 151): the email's message block and the
// resume link's token. Who's kept, the trigger, the link's single use and
// the code are tested against a database (integration/store-recovery).
const secret = "test-secret-with-at-least-thirty-two-characters";

test("an abandoned checkout's message lists the cart at today's prices, what's left out and the code", () => {
  const message = checkoutRecoveryMessage({
    lines: [
      { title: "Linen tee", variantTitle: "M", quantity: 2, amount: 6000 },
      { title: "Field *poster*", variantTitle: "", quantity: 1, amount: null },
    ],
    total: 6000,
    currency: "GBP",
    code: {
      code: "COMEBACK-7Q2LX9KD",
      percentOff: 15,
      expiresAt: "2027-01-09T12:00:00.000Z",
    },
  });
  assert.equal(
    message,
    [
      "**Your cart**\n2 × Linen tee (M): £60.00\nField \\*poster\\*: can't be bought now, so it's left out",
      "**Total: £60.00**",
      "The link takes 15% off with the code **COMEBACK-7Q2LX9KD**, already in your cart when you open it. It works once, until 9 January 2027.",
    ].join("\n\n"),
  );
  // Without a code, no word of one.
  assert.doesNotMatch(
    checkoutRecoveryMessage({
      lines: [{ title: "Tee", variantTitle: "", quantity: 1, amount: 2500 }],
      total: 2500,
      currency: "GBP",
      code: null,
    }),
    /code/,
  );
});

test("a resume link's token reads back only with its own signature", () => {
  const token = resumeToken(secret, "link_1");
  assert.equal(readResumeToken(secret, token), "link_1");
  assert.equal(
    readResumeToken("another-secret-of-at-least-thirty-two", token),
    null,
  );
  assert.equal(readResumeToken(secret, "link_2.not-the-signature"), null);
  assert.equal(readResumeToken(secret, `${token}.extra`), null);
  assert.equal(readResumeToken(secret, "link_1"), null);
});
