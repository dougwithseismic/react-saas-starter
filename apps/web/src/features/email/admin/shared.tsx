/*
 * What Admin → Emails' screens share (PRD 145): the tabs between the list
 * and the design, and a live render that draws only once it scrolls near
 * the screen. Campaigns and Templates are views of the list (PRD 146,
 * part B), so their tabs open it on them.
 */
import { cn, tabTriggerClass } from "@repo/ui";
import {
  type QueryKey,
  type UseQueryOptions,
  useQuery,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

const tabs = [
  { to: "/admin/email", label: "Emails" },
  { to: "/admin/email", view: "campaigns", label: "Campaigns" },
  { to: "/admin/email", view: "templates", label: "Templates" },
  { to: "/admin/email/design", label: "Design" },
] as const;
export type EmailTab = (typeof tabs)[number]["to"];

/** Emails, Campaigns, Templates and Design, as links. */
export function EmailTabs({ current }: { current: EmailTab }) {
  return (
    <nav aria-label="Emails" className="flex min-w-0 items-center gap-0.5">
      {tabs.map((tab) => (
        <Link
          key={tab.label}
          to={tab.to}
          search={"view" in tab ? { view: tab.view } : {}}
          aria-current={
            tab.to === current && !("view" in tab) ? "page" : undefined
          }
          className={cn(tabTriggerClass, "shrink-0")}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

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
        />
      ) : preview.isError ? (
        <p className="p-3.5 text-muted-foreground">
          {failed}: {preview.error.message}
        </p>
      ) : null}
    </div>
  );
}
