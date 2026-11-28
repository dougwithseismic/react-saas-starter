import {
  type ModelContext,
  registerTool,
  type WebMcpTool,
} from "./model-context";

/** A tool to register, with a key that changes when its definition does. */
export type DesiredTool = { tool: WebMcpTool; key: string };

/**
 * Keeps the page's registrations in step with the tools it should expose:
 * only tools that were added, removed or changed are touched, so a
 * re-render or React's double effects don't re-register everything (which
 * the browser could refuse as a duplicate).
 */
export function createRegistrar(
  onError: (name: string, error: unknown) => void,
) {
  const entries = new Map<
    string,
    {
      key: string;
      controller: AbortController;
      live: boolean;
      settled: Promise<unknown>;
    }
  >();
  // Replaced registrations still settling, by name: a new registration of
  // the same name waits for them, so the browser never sees two at once and
  // an old build's unregisterTool(name) can't remove the new one.
  const leaving = new Map<string, Promise<unknown>>();
  const listeners = new Set<() => void>();
  let snapshot: readonly string[] = [];
  function retire(
    name: string,
    entry: { controller: AbortController; settled: Promise<unknown> },
  ) {
    entry.controller.abort();
    entries.delete(name);
    const settled = entry.settled;
    leaving.set(name, settled);
    void settled.then(() => {
      if (leaving.get(name) === settled) leaving.delete(name);
    });
  }
  function publish() {
    snapshot = [...entries]
      .filter(([, entry]) => entry.live)
      .map(([name]) => name)
      .sort();
    for (const listener of listeners) listener();
  }

  return {
    sync(context: ModelContext, tools: DesiredTool[]) {
      const wanted = new Map(tools.map((entry) => [entry.tool.name, entry]));
      for (const [name, entry] of entries) {
        if (wanted.get(name)?.key === entry.key) continue;
        retire(name, entry);
      }
      for (const { tool, key } of tools) {
        if (entries.has(tool.name)) continue;
        const controller = new AbortController();
        const before = leaving.get(tool.name) ?? Promise.resolve();
        const entry = {
          key,
          controller,
          live: false,
          settled: before.then(() =>
            controller.signal.aborted
              ? false
              : registerTool(context, tool, controller.signal, (error) =>
                  onError(tool.name, error),
                ),
          ),
        };
        entries.set(tool.name, entry);
        void entry.settled.then((registered) => {
          if (entries.get(tool.name) !== entry) return;
          if (registered) entry.live = true;
          else entries.delete(tool.name);
          publish();
        });
      }
      publish();
    },
    clear() {
      for (const [name, entry] of entries) retire(name, entry);
      publish();
    },
    /** The names registered right now, for useSyncExternalStore. */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    registered: () => snapshot,
  };
}
export type Registrar = ReturnType<typeof createRegistrar>;
