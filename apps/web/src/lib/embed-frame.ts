/*
 * Embedded preview frame detection (PRD 161): one place that knows when this
 * window is running inside a preview iframe (Design screen previews,
 * Experiment A/B comparison panes, or overlay/variant preview embeds).
 *
 * Preview frames share the app's own origin, so without an explicit marker
 * they would otherwise mount top-level chrome (PWA install prompt, support
 * bubble, tour, cart drawer, toasts) and record analytics/presence.
 */
import { overlayPreviewParam } from "@repo/contracts";

/** Window names stamped on internal preview iframes. */
export const previewFrameNames = {
  /** Admin → Design live app-screen preview (PRD 107, part B). */
  designScreen: "design-screen",
  /** Admin → Experiments A/B comparison preview pane (PRD 161). */
  experimentPreview: "experiment-preview",
} as const;

export type PreviewFrameName =
  (typeof previewFrameNames)[keyof typeof previewFrameNames];

const knownPreviewNames = new Set<string>(Object.values(previewFrameNames));

export type FrameWindow = {
  self: unknown;
  top: unknown;
  name?: string;
};

/** Whether `win` is running inside an iframe (never throws cross-origin). */
export function isEmbeddedFrame(
  win: FrameWindow | undefined = typeof window !== "undefined"
    ? window
    : undefined,
): boolean {
  if (!win) return false;
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
}

/** Whether `win` is an iframe stamped with an internal preview frame name. */
export function isNamedPreviewFrame(
  name?: PreviewFrameName,
  win: FrameWindow | undefined = typeof window !== "undefined"
    ? window
    : undefined,
): boolean {
  if (!win || !isEmbeddedFrame(win)) return false;
  if (name) return win.name === name;
  return typeof win.name === "string" && knownPreviewNames.has(win.name);
}

/** Whether a URL search string is an admin preview of a variant or overlay. */
export function isPreviewSearch(search: string): boolean {
  if (!search) return false;
  const params = new URLSearchParams(search);
  return (
    (params.has("experiment") && params.has("variant")) ||
    params.has(overlayPreviewParam)
  );
}

/**
 * Whether this window is an embedded preview frame whose top-level app chrome
 * and analytics tracking should stay suppressed.
 */
export function isEmbeddedPreview(
  search: string,
  win: FrameWindow | undefined = typeof window !== "undefined"
    ? window
    : undefined,
): boolean {
  if (!win || !isEmbeddedFrame(win)) return false;
  return isNamedPreviewFrame(undefined, win) || isPreviewSearch(search);
}
