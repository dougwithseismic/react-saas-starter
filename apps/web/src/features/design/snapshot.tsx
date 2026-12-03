/*
 * A workshop state drawn from its snapshot (snapshots.ts): the image once
 * it's taken, at the size its live frame would have, and the live frame
 * itself when no snapshot can be taken.
 */
import { cn } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { siteStylesOptions } from "../site-styles/queries";
import { useOnScreen } from "./frames";
import {
  requestSnapshot,
  type Snapshot,
  snapshotKey,
  snapshotNow,
} from "./snapshots";
import type { SnapshotJob } from "./workshop";

/**
 * The job's snapshot once it's near the screen: a snapshot, null when it
 * can't be taken, undefined until then. A site block's is kept under the
 * site's draft styles too, which it draws with.
 */
export function useSnapshot(
  job: SnapshotJob,
  box: RefObject<Element | null>,
  margin = 300,
) {
  const { near, seen } = useOnScreen(box, margin);
  const block = job.id.startsWith("block:");
  const styles = useQuery({ ...siteStylesOptions, enabled: block });
  const extra = block ? stylesHash(styles.data?.draft) : "";
  const key = snapshotKey(job, extra);
  const waiting = block && styles.isPending;
  const [shot, setShot] = useState<{
    key: string;
    snapshot: Snapshot | null;
  } | null>(null);
  const seenNow = useRef(seen);
  seenNow.current = seen;
  const jobNow = useRef(job);
  jobNow.current = job;

  useEffect(() => {
    if (waiting) return;
    const kept = snapshotNow(key);
    if (kept) {
      setShot({ key, snapshot: kept });
      return;
    }
    if (!near) return;
    const asked = requestSnapshot(jobNow.current, key, () => seenNow.current);
    let live = true;
    void asked.promise.then((snapshot) => {
      if (live && snapshot !== undefined) setShot({ key, snapshot });
    });
    return () => {
      live = false;
      asked.cancel();
    };
  }, [key, near, waiting]);

  const kept = snapshotNow(key);
  return {
    snapshot: kept ?? (shot?.key === key ? shot.snapshot : undefined),
    near,
    seen,
  };
}

function stylesHash(styles: unknown) {
  if (!styles) return "none";
  const text = JSON.stringify(styles);
  let h = 0;
  for (let at = 0; at < text.length; at += 1)
    h = (Math.imul(h, 31) + text.charCodeAt(at)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * The snapshot in a box `width` × `height` on screen, from the top left,
 * drawn at `scale`; `fallback` (the live frame) when it can't be taken.
 */
export function SnapshotImage({
  snapshot,
  title,
  width,
  scale,
  onReady,
  className,
}: {
  snapshot: Snapshot;
  title: string;
  /** The frame's width, before scaling. */
  width: number;
  scale: number;
  onReady?: () => void;
  className?: string;
}): ReactNode {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      src={snapshot.url}
      alt={title}
      draggable={false}
      decoding="async"
      data-snapshot-ready={loaded || undefined}
      onLoad={() => {
        setLoaded(true);
        onReady?.();
      }}
      className={cn(
        "pointer-events-none absolute top-0 left-0 max-w-none select-none",
        !loaded && "opacity-0",
        className,
      )}
      style={{ width: width * scale, height: snapshot.captured * scale }}
    />
  );
}
