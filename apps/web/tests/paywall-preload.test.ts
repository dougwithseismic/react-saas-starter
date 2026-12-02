import { afterEach, describe, expect, it, vi } from "vitest";
import {
  hasMeteredSeal,
  preloadUncounted,
  uncountedAddress,
} from "../src/features/paywalls/preload";
import { queryClient } from "../src/lib/query-client";

// A link's preload uses no free read (PRD 94, part B): it asks without the
// meter, and a copy sealed for a lock a free read could open isn't kept,
// so the visit asks. The server side is in apps/server's
// tests/integration/paywall-meter.test.ts.
afterEach(() => queryClient.clear());

const lock = (props: Record<string, unknown>) => ({
  ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["lock"] },
  lock: { type: { resolvedName: "Locked" }, props, nodes: [] },
});

describe("a preload and the meter", () => {
  it("asks with ?preload=1", () => {
    expect(uncountedAddress("/api/pages?path=%2Fguide")).toBe(
      "/api/pages?path=%2Fguide&preload=1",
    );
    expect(uncountedAddress("/api/answers/zebras")).toBe(
      "/api/answers/zebras?preload=1",
    );
  });

  it("knows a sealed lock a free read could open", () => {
    expect(hasMeteredSeal(lock({ sealed: true, meter: true }))).toBe(true);
    expect(hasMeteredSeal(lock({ sealed: true }))).toBe(false);
    expect(hasMeteredSeal(lock({ metered: true }))).toBe(false);
    expect(hasMeteredSeal(undefined)).toBe(false);
  });

  it("doesn't keep a copy the meter wasn't asked for", async () => {
    const queryKey = ["site-page", "/guide"];
    const fetch = vi.fn().mockResolvedValue({ sealed: true });
    const data = await preloadUncounted({
      queryKey,
      fetch,
      uncounted: () => true,
      staleTime: 60_000,
    });
    expect(data).toEqual({ sealed: true });
    expect(queryClient.getQueryData(queryKey)).toBeUndefined();
  });

  it("keeps any other copy, and uses one already there", async () => {
    const queryKey = ["site-page", "/open"];
    const fetch = vi.fn().mockResolvedValue({ open: true });
    const options = { queryKey, fetch, uncounted: () => false, staleTime: 1 };
    await preloadUncounted(options);
    expect(queryClient.getQueryData(queryKey)).toEqual({ open: true });
    await preloadUncounted(options);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
