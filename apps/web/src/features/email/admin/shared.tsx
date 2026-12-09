/*
 * What Admin → Emails' screens share (PRD 145): a live render that draws
 * only once it scrolls near the screen.
 */

import { cn } from "@repo/ui";
import {
  type QueryKey,
  type UseQueryOptions,
  useQuery,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

/** Whether an element has come near the screen; it stays true after. */
export function useSeenOnce<T extends Element>(margin = 300) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (seen || !element) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setSeen(true);
      },
      { rootMargin: `${margin}px` },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen, margin]);
  return { ref, seen };
}

/** An email's HTML for a sandboxed frame: its links open a new tab. */
export const framed = (html: string) =>
  html.replace("<head>", '<head><base target="_blank">');

/**
 * An email drawn small once it scrolls near, at half size: too small to
 * read or click, so the card around it does that. The email list and the
 * templates use it.
 */
export function EmailThumbnail<T extends { html: string }, K extends QueryKey>({
  query,
  title,
  failed,
  className,
}: {
  query: UseQueryOptions<T, Error, T, K>;
  /** The frame's title, for screen readers. */
  title: string;
  /** Said before the error when it can't be drawn. */
  failed: string;
  className?: string;
}) {
  const { ref, seen } = useSeenOnce<HTMLDivElement>();
  const preview = useQuery({ ...query, enabled: seen });
  return (
    <div
      ref={ref}
      className={cn(
        "relative h-52 overflow-hidden border-(--fr-card-border) border-b bg-muted",
        className,
      )}
    >
      {preview.data ? (
        <iframe
          title={title}
          srcDoc={framed(preview.data.html)}
          sandbox=""
          tabIndex={-1}
          className="pointer-events-none absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50 border-0 bg-white"
          // Light, as the editor's Desktop view draws it.
          style={{ colorScheme: "light" }}
        />
      ) : preview.isError ? (
        <p className="p-3.5 text-muted-foreground">
          {failed}: {preview.error.message}
        </p>
      ) : null}
    </div>
  );
}
