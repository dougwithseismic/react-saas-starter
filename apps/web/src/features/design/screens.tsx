/*
 * The app's own screens under the site's pages in Admin → Design → Pages
 * (PRD 107, part B): a row each in the list and a card each in the grid,
 * every one a live preview of the route as the signed-in admin sees it. A
 * click opens its map, as a page's does.
 */
import type { DesignRecord } from "@repo/contracts";
import { Badge, cn, TableCell } from "@repo/ui";
import { AppWindow, ChevronRight } from "lucide-react";
import { ClickableRow } from "../admin/list";
import { GridCard, GridSection } from "../admin/pages-grid";
import { count } from "../experiments/queries";
import { ScreenPreview } from "./preview";

export type Screen = DesignRecord & { path: string };
export type ScreenGroup = { name: string; routes: Screen[] };

/** The screens a search shows: by address or component name. */
export function screensMatching(groups: ScreenGroup[], query?: string) {
  const q = query?.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((group) => ({
      ...group,
      routes: group.routes.filter(
        (route) =>
          route.path.toLowerCase().includes(q) ||
          route.code.toLowerCase().includes(q),
      ),
    }))
    .filter((group) => group.routes.length > 0);
}

const label = (route: Screen) => `Open ${route.path}'s map`;

/** The list's App screens: a row that opens and closes them, then a row each. */
export function ScreenRows({
  groups,
  open,
  onToggle,
  onOpen,
  marked,
}: {
  groups: ScreenGroup[];
  open: boolean;
  onToggle: (open?: boolean) => void;
  onOpen: (route: Screen) => void;
  /** Screens being looked for ("Show usage"); the others fade. */
  marked?: ReadonlySet<string>;
}) {
  const total = groups.reduce((sum, group) => sum + group.routes.length, 0);
  if (total === 0) return null;
  return (
    <>
      <ClickableRow
        data-screens-row=""
        aria-expanded={open}
        onActivate={() => onToggle()}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") onToggle(true);
          else if (event.key === "ArrowLeft") onToggle(false);
        }}
      >
        <TableCell className="w-9 pr-0" />
        <TableCell colSpan={4}>
          <span className="flex items-center gap-1.5">
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-(--fr-text-muted) transition-transform",
                open && "rotate-90",
              )}
            />
            <AppWindow
              aria-hidden="true"
              className="size-3.5 shrink-0 text-(--fr-text-muted)"
            />
            <span className="truncate font-[550]">App screens</span>
            <Badge variant="count">{count(total)}</Badge>
          </span>
        </TableCell>
      </ClickableRow>
      {open &&
        groups.flatMap((group) =>
          group.routes.map((route) => (
            <ClickableRow
              key={route.id}
              data-screen-row={route.path}
              aria-label={label(route)}
              onActivate={() => onOpen(route)}
              className={cn(
                "transition-opacity",
                marked && !marked.has(route.id) && "opacity-40",
              )}
            >
              <TableCell className="w-9 pr-0" />
              <TableCell>
                <span
                  className="flex items-center gap-1.5"
                  style={{ paddingInlineStart: 18 }}
                >
                  <ScreenPreview
                    path={route.path}
                    title={route.path}
                    width={64}
                    // As a page's row: Grid draws them on a phone.
                    className="rounded-[3px] border border-(--fr-card-border) max-sm:hidden"
                  />
                  <span className="truncate">{route.code}</span>
                </span>
              </TableCell>
              <TableCell>{route.path}</TableCell>
              <TableCell>
                <Badge variant="outline">{group.name}</Badge>
              </TableCell>
              <TableCell className="max-md:hidden" />
            </ClickableRow>
          )),
        )}
    </>
  );
}

/** The grid's App screens: a section for each of the app's areas. */
export function ScreenGrid({
  groups,
  closed,
  onToggle,
  onOpen,
  marked,
}: {
  groups: ScreenGroup[];
  closed: ReadonlySet<string>;
  onToggle: (group: string) => void;
  onOpen: (route: Screen) => void;
  marked?: ReadonlySet<string>;
}) {
  if (groups.length === 0) return null;
  return (
    <div data-screens-grid="" className="grid gap-8">
      <h2 className="flex items-center gap-1.5 border-border border-t pt-6 font-[550] text-[14px] text-foreground">
        <AppWindow
          aria-hidden="true"
          className="size-4 text-(--fr-text-muted)"
        />
        App screens
      </h2>
      {groups.map((group) => (
        <GridSection
          key={group.name}
          id={`screens:${group.name}`}
          title={group.name}
          total={group.routes.length}
          open={!closed.has(group.name)}
          onToggle={() => onToggle(group.name)}
        >
          {group.routes.map((route) => (
            <GridCard
              key={route.id}
              title={route.code}
              detail={route.path}
              label={label(route)}
              dimmed={marked ? !marked.has(route.id) : false}
              onOpen={() => onOpen(route)}
              preview={<ScreenPreview path={route.path} title={route.path} />}
            />
          ))}
        </GridSection>
      ))}
    </div>
  );
}
