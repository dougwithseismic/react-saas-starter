/*
 * A tab left open across a deploy runs the old build against the new API.
 * An answer it can't read throws ResponseShapeError, which the error view
 * turns into one reload onto the new build, and an overlay it can't read is
 * left out of the page instead of breaking it.
 */
import {
  defaultOverlaySettings,
  siteOverlaySchema,
  starterPageContent,
} from "@repo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { withReadableOverlays } from "../src/features/site/queries";
import { api } from "../src/lib/api";
import {
  isChunkLoadError,
  isStaleBuildError,
  ResponseShapeError,
  reloadOntoNewBuild,
} from "../src/lib/stale-build";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("an answer this build can't read", () => {
  it("throws ResponseShapeError, not the validator's output", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ kind: "hologram" }), { status: 200 }),
        ),
    );
    const error = await api(
      "/api/thing",
      z.object({ kind: z.enum(["modal", "banner"]) }),
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ResponseShapeError);
    expect((error as Error).message).toBe(
      "This page has changed since it was opened.",
    );
    expect((error as ResponseShapeError).path).toBe("/api/thing");
  });
});

describe("reloading onto the new build", () => {
  it("reloads once, then not again within ten seconds", () => {
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      reload,
    });
    expect(reloadOntoNewBuild()).toBe(true);
    expect(reloadOntoNewBuild()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("overlays on a site page", () => {
  const overlay = (kind: string) => ({
    id: `overlay-${kind}`,
    name: kind,
    title: kind,
    settings: { ...defaultOverlaySettings, kind },
    content: starterPageContent("Overlay"),
    targeted: false,
  });

  it("keeps the ones this build reads and leaves out the rest", () => {
    expect(siteOverlaySchema.safeParse(overlay("modal")).success).toBe(true);
    const page = withReadableOverlays({
      page: { slug: "home" },
      overlays: [overlay("modal"), overlay("hologram")],
    }) as { page: unknown; overlays: { name: string }[] };
    expect(page.overlays.map((item) => item.name)).toEqual(["modal"]);
    expect(page.page).toEqual({ slug: "home" });
  });

  it("leaves a page without overlays as it is", () => {
    const page = { page: { slug: "home" } };
    expect(withReadableOverlays(page)).toBe(page);
  });
});

describe("chunk-load and stale-build detection (PRD 161)", () => {
  it("recognizes cross-browser dynamic import failures", () => {
    expect(
      isChunkLoadError(
        new TypeError(
          "Failed to fetch dynamically imported module: https://starter.withseismic.com/assets/install-prompt-CIaRUqNg.js",
        ),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError(
        new TypeError(
          "error loading dynamically imported module: https://example.com/assets/foo.js",
        ),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError(new TypeError("Importing a module script failed.")),
    ).toBe(true);
    const named = new Error("Loading chunk 42 failed.");
    named.name = "ChunkLoadError";
    expect(isChunkLoadError(named)).toBe(true);
    expect(
      isChunkLoadError(
        new Error("Wrapper", {
          cause: new TypeError(
            "Failed to fetch dynamically imported module: /assets/bar.js",
          ),
        }),
      ),
    ).toBe(true);
  });

  it("ignores ordinary application errors", () => {
    expect(isChunkLoadError(new Error("Something else broke"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError("string error")).toBe(false);
  });

  it("treats both ResponseShapeError and chunk errors as stale builds", () => {
    expect(isStaleBuildError(new ResponseShapeError("/api/pages"))).toBe(true);
    expect(
      isStaleBuildError(
        new TypeError(
          "Failed to fetch dynamically imported module: /assets/install-prompt.js",
        ),
      ),
    ).toBe(true);
    expect(isStaleBuildError(new Error("Validation failed"))).toBe(false);
  });
});
