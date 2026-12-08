/*
 * What Admin → Emails' screens share (PRD 145, part A): the tabs between
 * the list and the design, and a live render that draws only once it
 * scrolls near the screen.
 */
import { cn, tabTriggerClass } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

const tabs = [
  { to: "/admin/email", label: "Emails" },
  { to: "/admin/email/design", label: "Design" },
] as const;
export type EmailTab = (typeof tabs)[number]["to"];

/** Emails and Design, as links (each has its own address). */
export function EmailTabs({ current }: { current: EmailTab }) {
  return (
    <nav aria-label="Emails" className="flex min-w-0 items-center gap-0.5">
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          aria-current={tab.to === current ? "page" : undefined}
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
