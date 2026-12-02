/*
 * The app's own layers that Escape closes: the navigation drawer on small
 * screens and the details drawer. One Escape closes only the layer opened
 * last, which is the one on top. Radix menus and dialogs take Escape
 * first (in the capture phase) and mark it handled, so it doesn't reach
 * these.
 */
export type Layer = {
  close: () => void;
  /** False leaves this Escape to the element it was pressed in. */
  takes?: (event: KeyboardEvent) => boolean;
  /** What it is ("navigation", "details"), for keys meant for one layer. */
  name?: string;
};

const layers: Layer[] = [];

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const top = layers.at(-1);
  if (!top || top.takes?.(event) === false) return;
  event.preventDefault();
  top.close();
}

/**
 * Puts a layer on top, or at `at` in the stack (a drawer that replaces
 * another takes its place); returns what takes it away again.
 */
export function openLayer(layer: Layer, at?: number) {
  if (!layers.length) document.addEventListener("keydown", onKeyDown);
  if (at === undefined || at < 0 || at >= layers.length) layers.push(layer);
  else layers.splice(at, 0, layer);
  return () => {
    const index = layers.indexOf(layer);
    if (index >= 0) layers.splice(index, 1);
    if (!layers.length) document.removeEventListener("keydown", onKeyDown);
  };
}

/** How many layers are open: one opened now goes over them. */
export const openLayers = () => layers.length;

/** Where a layer is in the stack, from the bottom; -1 when it's closed. */
export const placeOf = (layer: Layer) => layers.indexOf(layer);

/**
 * Whether a layer other than the one named `own` is on top, so the page's
 * shortcuts (and those of `own`, which sits on the page) wait until it's
 * closed.
 */
export function covered(own?: string) {
  const top = layers.at(-1);
  return top !== undefined && (own === undefined || top.name !== own);
}
