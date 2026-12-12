import { expect, it, vi } from "vitest";
import {
  analyticsPath,
  createClientAnalytics,
} from "../src/lib/analytics-core";

it("drops credential properties and sensitive invitation URL state", () => {
  const track = vi.fn();
  const analytics = createClientAnalytics([{ name: "test", track }]);
  analytics.track("account_action_completed", {
    action: "profile",
    email: "member@example.com",
    password: "secret",
    reset_token: "secret",
    apiSecret: "secret",
    count: 1,
  });
  expect(track).toHaveBeenCalledWith(
    "account_action_completed",
    {
      action: "profile",
      count: 1,
    },
    expect.any(String),
  );
  expect(analyticsPath("/invitations/private-id?token=secret#hash")).toBe(
    "/invitations/:id",
  );
  expect(analyticsPath("/reset-password?token=secret")).toBe("/reset-password");
  expect(analyticsPath("/organisations/org-id/billing?checkout=success")).toBe(
    "/organisations/:id/billing",
  );
  expect(analyticsPath("/organisations")).toBe("/organisations");
  // A gift's link redeems it: its token never reaches analytics.
  expect(analyticsPath("/gift/gift_abc.c2ln?from=email")).toBe("/gift/:token");
  expect(analyticsPath("/gift")).toBe("/gift");
  expect(analyticsPath("/gifts")).toBe("/gifts");
  // A ticket's link opens it; a door staff link lets people in (PRD 147).
  expect(analyticsPath("/tickets/t_1.c2ln")).toBe("/tickets/:token");
  expect(analyticsPath("/tickets/waitlist/w_1.c2ln")).toBe(
    "/tickets/waitlist/:token",
  );
  expect(analyticsPath("/door/evt_1.3.c2ln?tab=sell")).toBe("/door/:link");
  expect(analyticsPath("/door/evt_1")).toBe("/door/evt_1");
  // A resume link refills a cart with its code (PRD 151).
  expect(analyticsPath("/checkout/resume/rl_1.c2ln?utm_source=email")).toBe(
    "/checkout/resume/:token",
  );
  expect(analyticsPath("/checkout")).toBe("/checkout");
  // An attendee's feedback link after an event (part C2).
  expect(analyticsPath("/feedback/ZXZ0.c2ln?score=4")).toBe("/feedback/:token");
  // A booking's link moves and cancels it (PRD 153); the booking page and
  // Admin → Bookings carry no secret.
  expect(analyticsPath("/bookings/bk_1.c2ln?from=email")).toBe(
    "/bookings/:token",
  );
  expect(analyticsPath("/book/intro-call")).toBe("/book/intro-call");
  expect(analyticsPath("/admin/bookings?tab=hours")).toBe("/admin/bookings");
  // An order's invoice link (part C3) shows the buyer.
  expect(analyticsPath("/invoices/ord_1.c2ln")).toBe("/invoices/:token");
});
it("resets prior identity before identifying another account", () => {
  const identify = vi.fn(),
    reset = vi.fn();
  const analytics = createClientAnalytics([
    { name: "test", track: vi.fn(), identify, reset },
  ]);
  analytics.identify("first");
  analytics.identify("first");
  analytics.identify("second");
  analytics.identify(null);
  expect(identify.mock.calls).toEqual([["first"], ["second"]]);
  expect(reset).toHaveBeenCalledTimes(2);
  expect(reset.mock.invocationCallOrder[0]).toBeLessThan(
    identify.mock.invocationCallOrder[1] ?? 0,
  );
});
it("isolates a failing plugin while delivering to the next plugin", () => {
  const track = vi.fn();
  const analytics = createClientAnalytics([
    {
      name: "broken",
      track() {
        throw new Error("offline");
      },
    },
    { name: "working", track },
  ]);
  expect(() => analytics.track("event")).not.toThrow();
  expect(track).toHaveBeenCalledWith("event", {}, expect.any(String));
});
