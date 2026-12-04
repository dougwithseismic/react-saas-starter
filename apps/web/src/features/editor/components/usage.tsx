/*
 * Where a component is used (PRD 78, part B): every page with an instance,
 * each instance in the page's order with the variant it shows, whether the
 * live page has it, and where else it's held (split tests, audiences,
 * templates), and the components whose mains hold it (part B2). Filtered
 * by variant from the variants bar. "Show" opens the page at that instance,
 * selected; the component's editor saves first.
 */

import { componentUsageLimits } from "@repo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Segmented,
  SegmentedItem,
} from "@repo/ui";
import { Component as ComponentIcon, FileText } from "lucide-react";
import { useState } from "react";
import { plural } from "../../experiments/queries";
import { elsewhereWords, type KnownComponent } from "./known";

/**
 * Every instance, Default's, or one variant's (by id). The two words have
 * a "~", which no variant's id has.
 */
export const allInstances = "~all";
export const defaultInstances = "~default";
type Filter = string;

/** The words for what the whole component's usage adds up to. */
export function usageWords(component: KnownComponent): string {
  const instances = component.usage.reduce(
    (sum, page) => sum + page.instances,
    0,
  );
  const pages = component.usage.filter((page) => page.instances > 0).length;
  const inside = component.inside.length;
  const holders = plural(inside, "component");
  if (instances === 0)
    return inside > 0
      ? `Inside ${holders}, on no page's draft`
      : "Not on any page's draft";
  return `${plural(instances, "instance")} on ${plural(pages, "page")}${inside > 0 ? ` and inside ${holders}` : ""}`;
}

export function UsageDialog({
  component,
  pageId,
  variant = allInstances,
  onShow,
  onOpen,
  onClose,
}: {
  component: KnownComponent;
  /** The page the editor is on, marked "this page". */
  pageId: string;
  /** The filter it opens with: a variant's id, Default's or all. */
  variant?: Filter;
  /** Opens the page at the instance (or at its first, with none given). */
  onShow: (pageId: string, nodeId: string | undefined) => void;
  /** Opens a component that holds it, on its own canvas. */
  onOpen: (componentId: string) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<Filter>(variant);
  const names = new Map(
    component.variants.map((each) => [each.id, each.name] as const),
  );
  const nameOf = (id: string) => names.get(id) ?? "Default";
  // An instance whose variant was deleted shows Default.
  const shown = (id: string | null) =>
    id !== null && names.has(id) ? id : defaultInstances;
  const counts = new Map<string, number>();
  for (const page of component.usage)
    for (const each of page.instancesAt)
      counts.set(
        shown(each.variant),
        (counts.get(shown(each.variant)) ?? 0) + 1,
      );
  const pages = component.usage
    .map((page) => ({
      ...page,
      at:
        filter === allInstances
          ? page.instancesAt
          : page.instancesAt.filter((each) => shown(each.variant) === filter),
    }))
    .filter((page) => filter === allInstances || page.at.length > 0);
  const live = component.usage.filter((page) => page.live).length;
  const also = elsewhereWords(component.elsewhere);
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened) onClose();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogTitle>Where {component.name} is used</DialogTitle>
        <DialogDescription>
          {usageWords(component)}
          {live > 0 ? `, ${live} of them live` : ""}.
          {also ? ` Also in ${also}.` : ""}
        </DialogDescription>
        {component.variants.length > 0 && (
          <Segmented
            type="single"
            aria-label="Show instances of"
            value={filter}
            onValueChange={(next) => setFilter(next || allInstances)}
            className="w-full overflow-x-auto"
          >
            <SegmentedItem value={allInstances}>All</SegmentedItem>
            {[
              { id: defaultInstances, name: "Default" },
              ...component.variants.map(({ id, name }) => ({ id, name })),
            ].map((each) => (
              <SegmentedItem key={each.id} value={each.id}>
                <span className="truncate">{each.name}</span>
                <span className="text-(--fr-text-muted)">
                  {counts.get(each.id) ?? 0}
                </span>
              </SegmentedItem>
            ))}
          </Segmented>
        )}
        {pages.length === 0 ? (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            {component.usage.length > 0
              ? `No instance shows ${nameOf(filter)}.`
              : component.inside.length > 0
                ? "No page uses it directly yet. The components below hold it."
                : "No page uses it yet. Add it from Insert → Components on any page."}
          </p>
        ) : (
          <ul
            aria-label="Pages"
            className="-mx-1 grid max-h-[55vh] gap-1 overflow-y-auto px-1"
          >
            {pages.map((page) => (
              <li
                key={page.id}
                className="grid gap-1 rounded-md border border-border p-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="size-3 shrink-0 text-(--fr-text-muted)" />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-foreground">
                      {page.title}
                      {page.id === pageId ? " (this page)" : ""}
                    </span>
                    {page.path && (
                      <span className="ml-1.5 text-(--fr-text-muted)">
                        {page.path}
                      </span>
                    )}
                  </span>
                  {page.live ? (
                    <Badge variant="success">Live</Badge>
                  ) : (
                    <Badge variant="neutral">Draft only</Badge>
                  )}
                  {page.instances > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onShow(page.id, page.at[0]?.id)}
                    >
                      Open
                    </Button>
                  )}
                </div>
                {page.instances === 0 ? (
                  <p className="text-(--fr-text-muted) text-[11px] leading-[1.6]">
                    Removed from its draft. The live page shows it until the
                    page is published again.
                  </p>
                ) : (
                  <ul
                    aria-label={`Instances on ${page.title}`}
                    className="grid gap-0.5 pl-5"
                  >
                    {page.at.map((each) => (
                      <li
                        key={each.id}
                        className="flex items-center gap-2 text-[11px]"
                      >
                        <span className="text-(--fr-text-muted)">
                          Instance{" "}
                          {page.instancesAt.findIndex(
                            (one) => one.id === each.id,
                          ) + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-foreground">
                          {nameOf(shown(each.variant))}
                        </span>
                        <button
                          type="button"
                          onClick={() => onShow(page.id, each.id)}
                          className="rounded-sm px-1 text-(--fr-component) outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Show
                        </button>
                      </li>
                    ))}
                    {filter === allInstances &&
                      page.instancesAt.length >=
                        componentUsageLimits.instances &&
                      page.instances > page.instancesAt.length && (
                        <li className="text-(--fr-text-muted) text-[11px]">
                          and {page.instances - page.instancesAt.length} more
                        </li>
                      )}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
        {component.inside.length > 0 && (
          <ul aria-label="Inside components" className="grid gap-1">
            {component.inside.map((each) => (
              <li
                key={each.id}
                className="flex min-w-0 items-center gap-2 rounded-md border border-border p-2"
              >
                <ComponentIcon className="size-3 shrink-0 text-(--fr-component)" />
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {each.name}
                  <span className="ml-1.5 text-(--fr-text-muted)">
                    {each.instances === 0
                      ? "its published copy"
                      : plural(each.instances, "instance")}
                  </span>
                </span>
                {each.live ? (
                  <Badge variant="success">Live</Badge>
                ) : (
                  <Badge variant="neutral">Draft only</Badge>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpen(each.id)}
                >
                  Open
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
