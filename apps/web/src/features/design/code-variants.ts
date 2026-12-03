/*
 * Code variants (PRD 109, part B): the files an agent writes beside a code
 * component, in `<name>.variants/<slug>.tsx`, each exporting a component
 * with the same props under the same name (or as its default export).
 *
 * Vite finds them with a glob over the UI kit's and the features' folders,
 * so in development a file added, changed or deleted reaches the view and
 * its frames without a restart: this module takes its own update and tells
 * whoever listens, and a changed file refreshes in place (React Refresh).
 * A production build has the ones merged. Each loads only when drawn.
 */
import { useSyncExternalStore } from "react";

type Module = Record<string, unknown>;
type Loader = () => Promise<Module>;

/** Every variant file in the bundle, by its path from this file. */
const found = import.meta.glob<Module>([
  "../../../../../packages/ui/src/**/*.variants/*.tsx",
  "../**/*.variants/*.tsx",
]);

/** Where the glob's keys start, and the repo path each stands for. */
const roots: [string, string][] = [
  ["../../../../../packages/ui/src/", "packages/ui/src/"],
  ["../", "apps/web/src/features/"],
];

/** A glob key as a repo-relative path, as tasks and frames name it. */
export function variantRepoPath(key: string): string | null {
  for (const [from, to] of roots)
    if (key.startsWith(from)) return `${to}${key.slice(from.length)}`;
  return null;
}

function index(modules: Record<string, Loader>) {
  const files = new Map<string, Loader>();
  for (const [key, load] of Object.entries(modules)) {
    const path = variantRepoPath(key);
    if (path) files.set(path, load);
  }
  return files;
}

type Store = { files: Map<string, Loader>; listeners: Set<() => void> };

// Kept across this module's own hot updates, so listeners stay subscribed.
// (Vitest has `import.meta.hot` without `data`.)
const store: Store = import.meta.hot?.data?.codeVariants ?? {
  files: new Map(),
  listeners: new Set(),
};
store.files = index(found);
if (import.meta.hot?.data) {
  import.meta.hot.data.codeVariants = store;
  import.meta.hot.accept();
  for (const listener of store.listeners) listener();
}

const subscribe = (listener: () => void) => {
  store.listeners.add(listener);
  return () => store.listeners.delete(listener);
};
const snapshot = () => store.files;

/** The variant files in `folder` (`…/button.variants/`), sorted. */
export function variantsIn(
  files: ReadonlyMap<string, unknown>,
  folder: string,
): string[] {
  return [...files.keys()].filter((path) => path.startsWith(folder)).sort();
}

/** The variant files in the bundle, as they come and go. */
export function useCodeVariantFiles(): ReadonlyMap<string, unknown> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

const loading = new WeakMap<Loader, Promise<Module>>();

/**
 * A variant file's module, loaded once, or null when it isn't in the
 * bundle. One that failed (an agent's half-written file) is tried again
 * next time.
 */
export function loadCodeVariant(path: string): Promise<Module> | null {
  const load = store.files.get(path);
  if (!load) return null;
  let promise = loading.get(load);
  if (!promise) {
    promise = load();
    loading.set(load, promise);
    promise.catch(() => loading.delete(load));
  }
  return promise;
}

/**
 * The component a variant file draws in place of `name`: its export under
 * that name, or its default export.
 */
export function variantComponent(module: Module, name: string) {
  const drawn = Object.hasOwn(module, name) ? module[name] : module.default;
  // A function component, or what memo and forwardRef make.
  return typeof drawn === "function" ||
    (typeof drawn === "object" && drawn !== null && "$$typeof" in drawn)
    ? drawn
    : null;
}

/**
 * Whether a variant file draws `name`, a file with several components
 * having one folder of variants. One that can't be loaded counts as
 * drawing it, so it's listed and its frame says why.
 */
export async function drawsComponent(
  path: string,
  name: string,
): Promise<boolean> {
  const load = loadCodeVariant(path);
  if (!load) return true;
  try {
    return Boolean(variantComponent(await load, name));
  } catch {
    return true;
  }
}
