/*
 * Images a tool's result carries for MCP (PRD 109: the screenshots and
 * reference image get_component_context returns). They ride on the result
 * under a symbol, so JSON (the REST answer, the text content) never holds
 * them; callResult adds each as an MCP image content block.
 */
export type ToolImage = { data: string; mimeType: string };

/** The bytes of images one tool result sends inline over MCP, at most. */
export const inlineBudget = 4 * 1024 * 1024;

const images = Symbol("toolImages");

/** `result` with images an MCP client sees beside its JSON. */
export function withImages<T extends object>(result: T, list: ToolImage[]) {
  Object.defineProperty(result, images, { value: list, enumerable: false });
  return result;
}

/** The images a result carries, if any. */
export function imagesOf(result: unknown): ToolImage[] {
  if (typeof result !== "object" || result === null) return [];
  const list = (result as { [images]?: unknown })[images];
  return Array.isArray(list) ? (list as ToolImage[]) : [];
}
