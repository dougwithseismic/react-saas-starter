/*
 * Small helpers the header's bell shares with the rest of the community,
 * apart from body.tsx so the bell doesn't load the Markdown renderer: when
 * something happened, as people say it, and where a panel under a button
 * goes so it stays on screen.
 */
import { type RefObject, useLayoutEffect, useState } from "react";

const minute = 60_000;

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then the date. */
export function when(iso: string, now = Date.now()) {
  const elapsed = now - Date.parse(iso);
  if (elapsed < minute) return "just now";
  if (elapsed < 60 * minute) return `${Math.floor(elapsed / minute)} min ago`;
  if (elapsed < 24 * 60 * minute)
    return `${Math.floor(elapsed / (60 * minute))} h ago`;
  const days = Math.floor(elapsed / (24 * 60 * minute));
  if (days < 7) return days === 1 ? "yesterday" : `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year:
      new Date(iso).getFullYear() === new Date(now).getFullYear()
        ? undefined
        : "numeric",
  });
}

export function When({ at }: { at: string }) {
  return (
    // A server render's "5 min ago" can read differently by the time the
    // browser draws it (comments on a post, PRD 101).
    <time
      dateTime={at}
      title={new Date(at).toLocaleString()}
      suppressHydrationWarning
    >
      {when(at)}
    </time>
  );
}

/**
 * Where a panel under an anchor starts, from the anchor's left edge, so it
 * stays 8px inside the window: a phone's narrow screen never scrolls
 * sideways for it. Null until measured.
 */
export function useFitted(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  align: "start" | "end",
) {
  const [shift, setShift] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) {
      setShift(null);
      return;
    }
    const place = () => {
      const box = anchor.current?.getBoundingClientRect();
      const width = panel.current?.offsetWidth;
      if (!box || width === undefined) return;
      const room = document.documentElement.clientWidth;
      const start = align === "end" ? box.right - width : box.left;
      const left = Math.max(8, Math.min(start, room - 8 - width));
      setShift(Math.round(left - box.left));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, anchor, panel, align]);
  return shift;
}
