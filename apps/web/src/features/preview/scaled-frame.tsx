/*
 * ScaledPreviewFrame (PRD 161): reusable iframe viewport that renders a page
 * at a chosen CSS pixel width (e.g. 390, 768, 1440) and scales it smoothly
 * to fit its container without remounting across viewport switches.
 *
 * Stamps an internal preview frame name so the loaded page suppresses
 * top-level app chrome (PWA install prompt, support bubble, tour, analytics)
 * and supports explicit reloads, load/error status, and custom overlays.
 */
import { Button, cn, Spinner } from "@repo/ui";
import { RefreshCw, TriangleAlert } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type PreviewFrameName,
  previewFrameNames,
} from "../../lib/embed-frame";

export type FrameLayout = {
  scale: number;
  left: number;
  height: number;
};

/** Computes scale, horizontal centering offset, and unscaled iframe height. */
export function computeFrameScale(
  containerWidth: number,
  containerHeight: number,
  targetWidth: number,
): FrameLayout {
  if (containerWidth <= 0 || targetWidth <= 0) {
    return { scale: 1, left: 0, height: Math.max(0, containerHeight) };
  }
  const scale = Math.min(1, containerWidth / targetWidth);
  return {
    scale,
    left: Math.max(0, (containerWidth - targetWidth * scale) / 2),
    height: containerHeight > 0 ? containerHeight / scale : 0,
  };
}

export type ScaledPreviewFrameProps = {
  src: string;
  width: number;
  title: string;
  /** Window name stamped on the iframe for preview-frame isolation. */
  frameName?: PreviewFrameName;
  /** Increment to force a clean reload of the same `src`. */
  reloadKey?: number;
  onFrame?: (frame: HTMLIFrameElement | null) => void;
  onLoad?: (frame: HTMLIFrameElement) => void;
  onReload?: () => void;
  className?: string;
  /** Extensible slot rendered over the scaled frame box. */
  overlay?: ReactNode;
};

export function ScaledPreviewFrame({
  src,
  width,
  title,
  frameName = previewFrameNames.experimentPreview,
  reloadKey = 0,
  onFrame,
  onLoad,
  onReload,
  className,
  overlay,
}: ScaledPreviewFrameProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [internalReload, setInternalReload] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const frameKey = `${src}::${reloadKey}::${internalReload}`;

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        setSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Reset status only when the frame source or reload nonce changes, never on
  // viewport width changes so swapping desktop/tablet/mobile stays instant.
  // biome-ignore lint/correctness/useExhaustiveDependencies: frameKey encodes src and reload nonces
  useEffect(() => {
    setStatus("loading");
  }, [frameKey]);

  const handleLoad = useCallback(
    (event: React.SyntheticEvent<HTMLIFrameElement>) => {
      setStatus("ready");
      onLoad?.(event.currentTarget);
    },
    [onLoad],
  );

  const handleError = useCallback(() => {
    setStatus("error");
  }, []);

  const handleRetry = useCallback(() => {
    if (onReload) onReload();
    else setInternalReload((count) => count + 1);
  }, [onReload]);

  const layout = computeFrameScale(size.width, size.height, width);

  return (
    <div
      ref={box}
      data-preview-status={status}
      className={cn(
        "relative min-h-0 flex-1 overflow-hidden bg-(--fr-input)",
        className,
      )}
    >
      {size.width > 0 && (
        <iframe
          key={frameKey}
          ref={onFrame}
          name={frameName}
          src={src}
          title={title}
          onLoad={handleLoad}
          onError={handleError}
          className="absolute top-0 border-0 bg-white"
          style={{
            width,
            height: layout.height,
            left: layout.left,
            transform: `scale(${layout.scale})`,
            transformOrigin: "top left",
          }}
        />
      )}
      {overlay}
      {status === "loading" && size.width > 0 && (
        <div
          role="status"
          aria-label={`Loading ${title}`}
          className="pointer-events-none absolute inset-0 grid place-items-center bg-panel/60"
        >
          <Spinner />
        </div>
      )}
      {status === "error" && (
        <div className="absolute inset-0 grid place-content-center justify-items-center gap-2.5 bg-panel p-4 text-center">
          <TriangleAlert className="size-5 text-muted-foreground" />
          <p className="max-w-xs text-[12px] text-muted-foreground">
            Could not load {title}.
          </p>
          <Button size="sm" variant="secondary" onClick={handleRetry}>
            <RefreshCw />
            Reload preview
          </Button>
        </div>
      )}
    </div>
  );
}
