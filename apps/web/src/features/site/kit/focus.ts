/**
 * Tab and Shift+Tab go round the container's controls (those matching the
 * selector) and never leave it, for a modal dialog: a modal alone lets
 * focus out to the browser's toolbar, and Safari's Tab skips buttons unless
 * the visitor turned that on.
 */
export function wrapTab(
  event: { shiftKey: boolean; preventDefault: () => void },
  container: ParentNode,
  selector: string,
) {
  event.preventDefault();
  const stops = Array.from(container.querySelectorAll<HTMLElement>(selector));
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const step = event.shiftKey ? -1 : 1;
  const to =
    at < 0
      ? step > 0
        ? 0
        : stops.length - 1
      : (at + step + stops.length) % stops.length;
  stops[to]?.focus();
}
