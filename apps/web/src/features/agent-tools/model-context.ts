/*
 * WebMCP (W3C Web Machine Learning CG draft): a page registers tools that a
 * browser agent can call. The current draft puts the API on
 * document.modelContext; earlier builds had navigator.modelContext. Both are
 * feature-detected, and everything here is a no-op where neither exists.
 *
 * registerTool() returns a promise that rejects on a duplicate or invalid
 * name, an unserialisable schema or a missing permission. A tool is
 * unregistered by aborting the signal it was registered with; older builds
 * had unregisterTool(name) or returned a handle, which are used if present.
 */

export type WebMcpAnnotations = {
  readOnlyHint?: boolean;
  // The draft's word for a tool with side effects worth confirming.
  consequentialHint?: boolean;
  untrustedContentHint?: boolean;
};
export type WebMcpTool = {
  name: string;
  title?: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  annotations?: WebMcpAnnotations;
  execute: (
    input: Record<string, unknown>,
    options?: { signal?: AbortSignal },
  ) => Promise<unknown>;
};
type Registration = { unregister?: () => void } | undefined | null;
export type ModelContext = {
  registerTool(
    tool: WebMcpTool,
    options?: { signal?: AbortSignal },
  ): Promise<unknown> | Registration;
  unregisterTool?: (name: string) => void;
  getTools?: () => Promise<{ name: string }[]>;
};
export type WebMcpSource = "document" | "navigator";

function usable(value: unknown): value is ModelContext {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ModelContext).registerTool === "function"
  );
}

/** The page's model context and where it was found, or null. */
export function findModelContext(): {
  context: ModelContext;
  source: WebMcpSource;
} | null {
  if (typeof document === "undefined") return null;
  const fromDocument = (document as { modelContext?: unknown }).modelContext;
  if (usable(fromDocument))
    return { context: fromDocument, source: "document" };
  const fromNavigator = (navigator as { modelContext?: unknown }).modelContext;
  if (usable(fromNavigator))
    return { context: fromNavigator, source: "navigator" };
  return null;
}

/**
 * Registers a tool until the signal aborts. Never throws: a rejection is
 * reported to onError and the page carries on.
 */
export async function registerTool(
  context: ModelContext,
  tool: WebMcpTool,
  signal: AbortSignal,
  onError: (error: unknown) => void,
): Promise<boolean> {
  try {
    const registration = await context.registerTool(tool, { signal });
    const handle = registration as Registration;
    if (signal.aborted) {
      release(context, tool.name, handle);
      return false;
    }
    signal.addEventListener(
      "abort",
      () => release(context, tool.name, handle),
      {
        once: true,
      },
    );
    return true;
  } catch (error) {
    onError(error);
    return false;
  }
}

// The draft unregisters on abort by itself; older builds need a call.
function release(context: ModelContext, name: string, handle: Registration) {
  try {
    if (handle && typeof handle.unregister === "function") handle.unregister();
    else if (typeof context.unregisterTool === "function")
      context.unregisterTool(name);
  } catch {
    // Already gone, which is what we wanted.
  }
}
