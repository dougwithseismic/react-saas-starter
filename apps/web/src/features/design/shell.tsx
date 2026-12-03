/*
 * Admin → Design's frame (PRD 107): the toolbar over every view, with the
 * title, the view switch and the view's own controls.
 */
import { Segmented, SegmentedItem } from "@repo/ui";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { InboxButton } from "./annotate/inbox";
import type { DesignView } from "./search";
import { ShipMenu } from "./ship/ship-menu";

const designPath = "/admin/design";

export function Problem({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-180 px-5 pt-10">{children}</div>;
}

/**
 * A view's search box: it filters as you type, and the URL's `q` follows
 * after a pause. Only a change from elsewhere (Back, a link) rewrites the
 * box, so what's typed meanwhile isn't lost. A pause that ends after the
 * admin has left Design (a double-click opened a component) is dropped:
 * the view is still drawn until the next page replaces it, and its search
 * would take the admin back.
 */
export function useSearchBox(q: string | undefined) {
  const navigate = useNavigate({ from: "/admin/design" });
  const router = useRouter();
  const [query, setQuery] = useState(q ?? "");
  // The search this box last put in the URL.
  const pushed = useRef(q);
  useEffect(() => {
    if (q !== pushed.current) {
      pushed.current = q;
      setQuery(q ?? "");
    }
  }, [q]);
  useEffect(() => {
    const next = query.trim() || undefined;
    if (next === q) return;
    const timer = setTimeout(() => {
      if (router.latestLocation.pathname !== designPath) return;
      pushed.current = next;
      void navigate({
        search: (prev) => ({ ...prev, q: next }),
        replace: true,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [query, q, navigate, router]);
  return [query, setQuery] as const;
}

export function Shell({
  view,
  controls,
  children,
}: {
  view: DesignView;
  controls?: ReactNode;
  children: ReactNode;
}) {
  const navigate = useNavigate({ from: "/admin/design" });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-border border-b px-2.5 py-2.5 sm:min-h-12.75 sm:py-1.5">
        <h1 className="pl-2.5 font-[550] text-[12px] text-foreground max-sm:sr-only">
          Design
        </h1>
        <Segmented
          type="single"
          aria-label="View"
          value={view}
          className="w-auto"
          onValueChange={(value) =>
            value &&
            void navigate({
              // A view starts afresh; how pages are shown is kept.
              search: (prev) => ({
                view:
                  value === "components" ? undefined : (value as DesignView),
                layout: prev.layout,
              }),
            })
          }
        >
          <SegmentedItem value="components" className="px-2.5">
            Components
          </SegmentedItem>
          <SegmentedItem value="pages" className="px-2.5">
            Pages
          </SegmentedItem>
          <SegmentedItem value="map" className="px-2.5">
            Map
          </SegmentedItem>
          <SegmentedItem value="explore" className="px-2.5">
            Explore
          </SegmentedItem>
          <SegmentedItem value="reviews" className="px-2.5">
            Reviews
          </SegmentedItem>
        </Segmented>
        <div className="flex-1 max-sm:hidden" />
        {/* What's waiting on an agent, and on you (PRD 111). */}
        <InboxButton detailed />
        {/* Review and publish what's changed (PRD 112), top right. */}
        <ShipMenu />
        {controls}
      </div>
      {children}
    </div>
  );
}
