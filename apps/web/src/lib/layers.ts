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
};

const layers: Layer[] = [];

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const top = layers.at(-1);
  if (!top || top.takes?.(event) === false) return;
  event.preventDefault();
  top.close();
}

/** Puts a layer on top; returns what takes it away again. */
export function openLayer(layer: Layer) {
  if (!layers.length) document.addEventListener("keydown", onKeyDown);
  layers.push(layer);
  return () => {
    const index = layers.indexOf(layer);
    if (index >= 0) layers.splice(index, 1);
    if (!layers.length) document.removeEventListener("keydown", onKeyDown);
  };
}

/** How many layers are open: one opened now goes over them. */
export const openLayers = () => layers.length;
