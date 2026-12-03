/*
 * Feature components in the workshop (PRD 108, part C1). Every component
 * under features/ that enough of the app's files import has a workshop file
 * or a reason it hasn't, every workshop file is listed, every state draws
 * from its props alone (any request fails the test), and a feature id finds
 * its workshop the way the design manifest names it.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isVariantFile } from "@repo/contracts";
import { WorkshopState } from "@repo/ui/workshop";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { entryFor } from "../src/features/design/entry";
import {
  featureWorkshopFiles,
  featureWorkshopFor,
  featureWorkshopSkip,
  featureWorkshopsLeftOut,
  featureWorkshopThreshold,
} from "../src/features/design/feature-workshops";

// Paths, not URLs: jsdom's URL isn't the one node:fs takes.
const src = join(dirname(fileURLToPath(import.meta.url)), "../src");
const featuresDir = join(src, "features");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const sourceFiles = walk(src).filter((file) => /\.tsx?$/.test(file));
/**
 * The app's own files, as the manifest counts them: not tests, workshops or
 * an agent's variants (PRD 109, part B).
 */
const appFiles = sourceFiles.filter(
  (file) => !/\.(test|workshop)\.tsx?$/.test(file) && !isVariantFile(file),
);
/** `admin/list` for features/admin/list.tsx. */
const featurePath = (file: string) =>
  relative(featuresDir, file)
    .replace(/\.tsx$/, "")
    .split("\\")
    .join("/");

/**
 * A file's exported components, as the manifest finds them: a PascalCase
 * function, or a const holding an arrow, a function or memo/forwardRef/lazy
 * of one. Not ALL_CAPS constants or default exports.
 */
function exportedComponents(text: string) {
  const names = [
    ...text.matchAll(/^export function ([A-Z]\w*)\s*[<(]/gm),
    ...text.matchAll(
      /^export const ([A-Z]\w*)\s*(?::[^=\n]+)?=\s*(?:(?:React\.)?(?:memo|forwardRef|lazy)\s*\(|function\b|async\b|\(|<)/gm,
    ),
  ].map((match) => match[1] ?? "");
  return names.filter((name) => !/^[A-Z0-9_]+$/.test(name));
}

function resolveImport(from: string, specifier: string) {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(from), specifier);
  for (const candidate of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    join(base, "index.tsx"),
    join(base, "index.ts"),
  ])
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {}
  return null;
}

/** How many of the app's files import each `<file>#<name>`, by value. */
function importCounts() {
  const counts = new Map<string, number>();
  for (const file of appFiles) {
    const seen = new Set<string>();
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(
      /^import\s+(type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/gm,
    )) {
      if (match[1]) continue;
      const target = resolveImport(file, match[3] ?? "");
      if (!target || /\.workshop\.tsx?$/.test(target)) continue;
      for (const part of (match[2] ?? "").split(",")) {
        const item = part.trim();
        if (!item || item.startsWith("type ")) continue;
        const name = item.split(/\s+as\s+/)[0]?.trim() ?? "";
        seen.add(`${target}#${name}`);
      }
    }
    for (const key of seen) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

const skipped = (path: string) =>
  featureWorkshopSkip.includes(path.split("/")[0] ?? "");

/** Every feature component in scope, with how many files import it. */
const components = (() => {
  const counts = importCounts();
  return appFiles
    .filter((file) => file.startsWith(featuresDir) && file.endsWith(".tsx"))
    .filter((file) => !skipped(featurePath(file)))
    .flatMap((file) =>
      exportedComponents(readFileSync(file, "utf8")).map((name) => ({
        path: featurePath(file),
        name,
        uses: counts.get(`${file}#${name}`) ?? 0,
      })),
    );
})();

describe("feature components' workshop files", () => {
  it("cover every component the threshold reaches, or say why not", () => {
    const missing = components
      .filter((item) => item.uses >= featureWorkshopThreshold)
      .filter(
        (item) =>
          !featureWorkshopFiles[item.path]?.[item.name] &&
          !featureWorkshopsLeftOut[`${item.path}#${item.name}`],
      )
      .map((item) => `${item.path}#${item.name} (${item.uses} files)`);
    expect(
      missing,
      "Feature components imported by enough files with no workshop: add a <file>.workshop.tsx listed in features/design/feature-workshops.ts, or a reason in featureWorkshopsLeftOut",
    ).toEqual([]);
  });

  it("finds a real component for the scan, and covers 20 or more", () => {
    // The scan finds what the admin lists import most.
    const toolbar = components.find(
      (item) => item.path === "admin/list" && item.name === "ListToolbar",
    );
    expect(toolbar?.uses).toBeGreaterThanOrEqual(20);
    const covered = Object.values(featureWorkshopFiles).flatMap((entries) =>
      Object.keys(entries),
    );
    expect(covered.length).toBeGreaterThanOrEqual(20);
  });

  it("leaves out only components the threshold reaches, each with a reason", () => {
    for (const [key, reason] of Object.entries(featureWorkshopsLeftOut)) {
      const [path, name] = key.split("#");
      const item = components.find(
        (each) => each.path === path && each.name === name,
      );
      expect(item, `${key} isn't a feature component`).toBeDefined();
      expect(item?.uses ?? 0, key).toBeGreaterThanOrEqual(
        featureWorkshopThreshold,
      );
      expect(reason.trim().length, key).toBeGreaterThan(10);
      expect(featureWorkshopFiles[path ?? ""]?.[name ?? ""], key).toBe(
        undefined,
      );
    }
  });

  it("lists every workshop file, each beside its component file and drawing its exports", () => {
    const files = sourceFiles
      .filter((file) => file.startsWith(featuresDir))
      .filter((file) => file.endsWith(".workshop.tsx"))
      .map((file) => featurePath(file.replace(/\.workshop\.tsx$/, ".tsx")));
    expect(Object.keys(featureWorkshopFiles).sort()).toEqual(files.sort());
    for (const [path, entries] of Object.entries(featureWorkshopFiles)) {
      const exported = exportedComponents(
        readFileSync(join(featuresDir, `${path}.tsx`), "utf8"),
      );
      for (const [name, entry] of Object.entries(entries)) {
        expect(exported, `${path}: ${name}`).toContain(name);
        expect(entry.stateNames[0], `${path}: ${name}`).toBe("default");
        // Parts are the UI kit's: a feature component has its own entry.
        expect(entry.parts, `${path}: ${name}`).toEqual([]);
      }
    }
  });
});

describe("a feature id", () => {
  it("finds its workshop by name, with the folders that tell it apart", () => {
    // The whole path always tells it apart.
    for (const [path, entries] of Object.entries(featureWorkshopFiles))
      for (const [name, workshop] of Object.entries(entries))
        expect(featureWorkshopFor(`${path.replaceAll("/", ".")}.${name}`)).toBe(
          workshop,
        );
    // Fewer folders, or none, do too.
    const list = featureWorkshopFiles["admin/list"];
    expect(featureWorkshopFor("ListToolbar")).toBe(list?.ListToolbar);
    expect(featureWorkshopFor("admin.Tile")).toBe(list?.Tile);
  });

  it("opens as a feature entry with its states and widths", () => {
    const entry = entryFor("feature:admin.Tile");
    expect(entry).toMatchObject({
      id: "feature:admin.Tile",
      kind: "feature",
      name: "Tile",
      widths: [390, 768, 1280],
    });
    expect(entry?.states[0]).toBe("default");
    expect(entryFor("feature:ListToolbar")?.workshop).toBe(
      featureWorkshopFiles["admin/list"]?.ListToolbar,
    );
    expect(entryFor("feature:MediaPicker")?.minHeight).toBeGreaterThan(0);
  });

  it("finds nothing for a name no workshop draws, or another folder's", () => {
    expect(entryFor("feature:constructor")).toBeNull();
    expect(entryFor("feature:toString")).toBeNull();
    expect(entryFor("feature:Nothing")).toBeNull();
    expect(entryFor("feature:media.ListToolbar")).toBeNull();
    expect(entryFor("feature:")).toBeNull();
  });
});

describe("every feature workshop state", () => {
  const fetch = vi.fn(() => Promise.reject(new Error("No network here")));
  const opened = vi.fn();
  beforeAll(() => {
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        open() {
          opened();
          throw new Error("No network here");
        }
      },
    );
    // What jsdom leaves out and the kit's dialogs, charts and lists use.
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    window.matchMedia ??= (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
    Element.prototype.scrollIntoView ??= () => {};
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => {};
    window.scrollTo = () => {};
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  /** Drawn as the frame draws it: in the app's router, with a query cache. */
  async function draw(ui: ReactNode) {
    const queries = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const router = createRouter({
      routeTree: createRootRoute({ component: () => ui }),
      history: createMemoryHistory(),
    });
    const drawn = render(
      <QueryClientProvider client={queries}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await act(() => router.load());
    // Effects and timers that start on the first paint.
    await act(() => new Promise((done) => setTimeout(done, 20)));
    return drawn;
  }

  for (const [path, entries] of Object.entries(featureWorkshopFiles))
    for (const [name, entry] of Object.entries(entries))
      it(`draws ${path}#${name} from its props alone`, async () => {
        for (const state of entry.stateNames) {
          const { baseElement, unmount } = await draw(
            <WorkshopState entry={entry} state={state} />,
          );
          const wrapper = baseElement.querySelector(
            `[data-workshop-state="${state}"]`,
          );
          expect(wrapper, `${name}: ${state}`).not.toBeNull();
          unmount();
        }
        expect(fetch, `${name} asked the server`).not.toHaveBeenCalled();
        expect(opened, `${name} asked the server`).not.toHaveBeenCalled();
      });

  it("draws the media picker's library from its own seeded cache", async () => {
    const entry = featureWorkshopFiles["media/picker"]?.MediaPicker;
    if (!entry) throw new Error("The media picker has no workshop");
    const { baseElement, unmount } = await draw(
      <WorkshopState entry={entry} state="default" />,
    );
    expect(
      baseElement.querySelector('[aria-label^="team-offsite.jpg"]'),
    ).not.toBeNull();
    unmount();
    expect(fetch).not.toHaveBeenCalled();
  });
});
