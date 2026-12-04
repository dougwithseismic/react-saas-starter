import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  campaignTags,
  firstPartyPlugin,
  sessionId,
} from "../src/lib/analytics-first-party";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
});

it("keeps a session for 30 idle minutes, then starts another", () => {
  const start = Date.parse("2026-11-28T12:00:00Z");
  const first = sessionId(start, sessionStorage);
  expect(sessionId(start + 29 * 60_000, sessionStorage)).toBe(first);
  expect(
    sessionId(start + 29 * 60_000 + 30 * 60_000 + 1, sessionStorage),
  ).not.toBe(first);
});

it("batches events, sends their age and flushes on a timer or a full batch", () => {
  const send = vi.fn();
  const plugin = firstPartyPlugin({
    send,
    path: () => "/pricing",
    referrer: () => "https://google.com/",
  });
  plugin.track("page_viewed", { path: "/pricing" });
  vi.advanceTimersByTime(2000);
  plugin.track("link_clicked", { href: "/sign-up" });
  expect(send).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3000);
  expect(send).toHaveBeenCalledTimes(1);
  const [batch] = send.mock.calls[0] ?? [];
  expect(batch).toMatchObject([
    {
      name: "page_viewed",
      path: "/pricing",
      referrer: "https://google.com/",
      age: 5000,
    },
    {
      name: "link_clicked",
      path: "/pricing",
      properties: { href: "/sign-up" },
      age: 3000,
    },
  ]);
  expect(batch[1].referrer).toBeUndefined();
  for (let i = 0; i < 20; i++) plugin.track("page_engaged", {});
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]?.[0]).toHaveLength(20);
});

it("the first page view carries the landing address's campaign tags, later ones don't", () => {
  const send = vi.fn();
  const plugin = firstPartyPlugin({
    send,
    path: () => "/compare",
    referrer: () => "",
    search: () =>
      "?utm_source=newsletter&utm_campaign=launch&utm_medium=&ref=x",
  });
  plugin.track("page_viewed", { path: "/compare" });
  plugin.track("page_viewed", { path: "/pricing" });
  plugin.flush();
  const [batch] = send.mock.calls[0] ?? [];
  expect(batch[0].properties).toEqual({
    path: "/compare",
    utm_source: "newsletter",
    utm_campaign: "launch",
  });
  expect(batch[1].properties).toEqual({ path: "/pricing" });
  expect(campaignTags("?ref=x")).toBeNull();
});

it("a Meta or Google click names its click id, never its value", () => {
  expect(campaignTags("?fbclid=IwAR0abc&utm_source=facebook")).toEqual({
    utm_source: "facebook",
    click_id: "fbclid",
  });
  expect(campaignTags("?gclid=Cj0K")).toEqual({ click_id: "gclid" });
  expect(campaignTags("?fbclid=")).toBeNull();
});
