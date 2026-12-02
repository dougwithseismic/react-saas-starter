import assert from "node:assert/strict";
import test from "node:test";
import { orderActions, orderStage } from "@repo/contracts";
import {
  downloadToken,
  downloadUrl,
  readDownloadToken,
} from "../../src/modules/store/downloads.js";
import {
  downloadsEmail,
  downloadsPart,
  refundedEmail,
  shippedEmail,
} from "../../src/modules/store/order-emails.js";

const secret = "test-secret-with-at-least-thirty-two-characters";
const claim = { orderId: "order_1", itemId: "order_1-0" };
const now = new Date("2026-12-02T10:00:00Z");

test("a download link's token: read back, refused when altered, expired after its days", () => {
  const { token, expiresAt } = downloadToken(secret, claim, now);
  assert.equal(expiresAt.toISOString(), "2026-12-09T10:00:00.000Z");
  assert.deepEqual(readDownloadToken(secret, token, now), {
    ...claim,
    expires: expiresAt.getTime() / 1000,
    expired: false,
  });
  // A second before it ends it works; after, it has expired, but still
  // says whose order it was (for where fresh links come from).
  const expiredAt = (at: number) => {
    const read = readDownloadToken(secret, token, new Date(at));
    return read === "invalid" ? read : read.expired;
  };
  assert.equal(expiredAt(expiresAt.getTime() - 1000), false);
  assert.equal(expiredAt(expiresAt.getTime() + 1000), true);
  // Another secret, a changed claim, a changed signature, or rubbish.
  assert.equal(
    readDownloadToken("another-secret-of-at-least-thirty-two", token, now),
    "invalid",
  );
  const [body, signature] = token.split(".") as [string, string];
  const longer = Buffer.from(
    Buffer.from(body, "base64url")
      .toString("utf8")
      .replace(/\.(\d+)$/, (_, exp) => `.${Number(exp) + 86_400}`),
  ).toString("base64url");
  assert.equal(
    readDownloadToken(secret, `${longer}.${signature}`, now),
    "invalid",
    "a later expiry under the old signature",
  );
  const flipped = `${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
  assert.equal(readDownloadToken(secret, `${body}.${flipped}`, now), "invalid");
  assert.equal(
    readDownloadToken(secret, `${body}.${signature.slice(0, -2)}`, now),
    "invalid",
  );
  for (const junk of ["", ".", "a.b.c", `${body}.${signature}.x`, "%%%"])
    assert.equal(readDownloadToken(secret, junk, now), "invalid", junk);
});

test("a download link's address is on the site, under the store's downloads", () => {
  const { url } = downloadUrl("https://shop.example/", secret, claim, now);
  assert.match(
    url,
    /^https:\/\/shop\.example\/api\/store\/downloads\/[\w-]+\.[\w-]+$/,
  );
});

test("the shipped and refunded emails say what happened, plainly", () => {
  const order = {
    number: 1042,
    currency: "GBP",
    total: 5450,
    items: [{ title: "Tee", variantTitle: "M / Sand", quantity: 2 }],
  };
  const tracked = shippedEmail(order, "Ada", {
    number: "RM482913506GB",
    url: "https://track.example/RM482913506GB",
  });
  assert.equal(tracked.subject, "Order #1042 is on its way");
  assert.match(
    tracked.body,
    /Good news, Ada: your order #1042 is on its way\./,
  );
  assert.match(tracked.body, /Tracking number: RM482913506GB/);
  assert.match(tracked.body, /Track it: https:\/\/track\.example/);
  assert.match(
    tracked.html,
    /<a href="https:\/\/track\.example\/RM482913506GB">/,
  );
  const untracked = shippedEmail(order, "<Ada>", { number: "", url: "" });
  assert.doesNotMatch(untracked.body, /Tracking|Track it/);
  assert.match(untracked.html, /&lt;Ada&gt;/, "names are escaped");

  const part = refundedEmail(order, 1000, 1000, "Ada");
  assert.equal(part.subject, "Refund for order #1042");
  assert.match(
    part.body,
    /We've refunded £10\.00 of order #1042\. £10\.00 of £54\.50 has now come back to you\./,
  );
  const whole = refundedEmail(order, 4450, 5450, "Ada");
  assert.match(whole.body, /£44\.50 for order #1042: the whole order\./);
});

test("download links in an email end on the earliest expiry", () => {
  assert.deepEqual(downloadsPart([]), { body: [], html: "" });
  const part = downloadsPart([
    {
      title: "Guide",
      url: "https://shop.example/a",
      expiresAt: new Date("2026-12-09T10:00:00Z"),
    },
    {
      title: "Model",
      url: "https://shop.example/b",
      expiresAt: new Date("2026-12-08T10:00:00Z"),
    },
  ]);
  assert.match(part.body.join("\n"), /work until 8 December 2026/);
  assert.match(part.body.join("\n"), /Guide: https:\/\/shop\.example\/a/);
  assert.match(
    part.html,
    /<li><a href="https:\/\/shop\.example\/b">Model<\/a><\/li>/,
  );
  // A buyer with an account finds fresh links there; one who checked out
  // signed out has no account to open, so they reply instead.
  assert.match(part.body.join("\n"), /your account's orders page/);
  const links = [
    {
      title: "Guide",
      url: "https://shop.example/a",
      expiresAt: new Date("2026-12-09T10:00:00Z"),
    },
  ];
  const guest = downloadsPart(links, true);
  assert.doesNotMatch(guest.body.join("\n"), /account/);
  assert.match(guest.body.join("\n"), /reply to this email for fresh ones/);
  const resent = downloadsEmail({ number: 1042 }, "Ada", links, true);
  assert.equal(resent.subject, "Your downloads for order #1042");
  assert.match(resent.body, /fresh download links for your order #1042/);
  assert.match(resent.html, /<a href="https:\/\/shop\.example\/a">Guide/);
});

test("what an admin can do with an order follows its stage", () => {
  const base = {
    status: "paid" as const,
    total: 5450,
    amountRefunded: 0,
    fulfilledAt: null,
    cancelledAt: null,
    paymentIntent: "pi_1",
  };
  assert.equal(orderStage(base), "unfulfilled");
  assert.deepEqual(orderActions(base), {
    fulfil: true,
    cancel: true,
    refund: true,
  });
  const shipped = { ...base, fulfilledAt: "2026-12-02T10:00:00Z" };
  assert.equal(orderStage(shipped), "fulfilled");
  assert.deepEqual(orderActions(shipped), {
    fulfil: false,
    cancel: false,
    refund: true,
  });
  const cancelled = {
    ...base,
    status: "refunded" as const,
    amountRefunded: 5450,
    cancelledAt: "2026-12-02T10:00:00Z",
  };
  assert.equal(orderStage(cancelled), "cancelled");
  assert.deepEqual(orderActions(cancelled), {
    fulfil: false,
    cancel: false,
    refund: false,
  });
  const pending = { ...base, status: "pending" as const, paymentIntent: null };
  assert.equal(orderStage(pending), "awaiting");
  assert.deepEqual(orderActions(pending), {
    fulfil: false,
    cancel: false,
    refund: false,
  });
});
