import { afterEach, expect, it, vi } from "vitest";

// web-vitals itself needs a real browser; these stand in for its callbacks.
const callbacks = vi.hoisted(
  () =>
    ({}) as Record<string, (metric: { name: string; value: number }) => void>,
);
vi.mock("web-vitals", () => {
  const on =
    (name: string) =>
    (callback: (metric: { name: string; value: number }) => void) => {
      callbacks[name] = callback;
    };
  return {
    onLCP: on("LCP"),
    onCLS: on("CLS"),
    onINP: on("INP"),
    onTTFB: on("TTFB"),
  };
});

const { noteExperiments, sampled, watchVitals } = await import(
  "../src/lib/web-vitals"
);

afterEach(() => {
  window.history.replaceState(null, "", "/");
  for (const key of Object.keys(callbacks)) delete callbacks[key];
});

const hide = async () => {
  window.dispatchEvent(new Event("pagehide"));
  await Promise.resolve();
};

it("samples one page load in four unless a test forces it", () => {
  expect(sampled(() => 0.24, undefined)).toBe(true);
  expect(sampled(() => 0.25, undefined)).toBe(false);
  expect(sampled(() => 0.9, 1)).toBe(true);
  expect(sampled(() => 0, 0)).toBe(false);
});

it("reports each metric once, for the landing page and its tests", async () => {
  window.history.replaceState(null, "", "/pricing?utm_source=x");
  const send = vi.fn();
  watchVitals({ send, random: () => 0 });
  noteExperiments("/pricing", ["exp-1"]);
  noteExperiments("/other", ["exp-2"]);
  callbacks.TTFB?.({ name: "TTFB", value: 320 });
  callbacks.LCP?.({ name: "LCP", value: 1800 });
  await hide();
  expect(send).toHaveBeenCalledWith({
    path: "/pricing",
    experimentIds: ["exp-1"],
    metrics: [
      { name: "TTFB", value: 320 },
      { name: "LCP", value: 1800 },
    ],
  });
  // A metric that settles later goes alone; one already sent never again.
  callbacks.CLS?.({ name: "CLS", value: 0.02 });
  callbacks.LCP?.({ name: "LCP", value: 2400 });
  await hide();
  expect(send).toHaveBeenLastCalledWith(
    expect.objectContaining({ metrics: [{ name: "CLS", value: 0.02 }] }),
  );
  await hide();
  expect(send).toHaveBeenCalledTimes(2);
});

it("leaves the app's own screens and unsampled loads alone", () => {
  window.history.replaceState(null, "", "/admin/analytics");
  watchVitals({ send: vi.fn(), random: () => 0 });
  expect(callbacks.LCP).toBeUndefined();
  window.history.replaceState(null, "", "/pricing");
  watchVitals({ send: vi.fn(), random: () => 0.99 });
  expect(callbacks.LCP).toBeUndefined();
});
