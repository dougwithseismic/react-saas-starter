/*
 * Admin → Design → Explore (PRD 109): every reusable component drawn live,
 * each opening its variants row, beside every design task asked and the
 * ask for a new component. A UI kit, block or feature component is asked
 * about from its own view's Explore tab.
 */
import {
  type DesignTaskView,
  isOpenDesignTask,
  isReadOnly,
} from "@repo/contracts";
import { Badge, Button, SidePanel } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import { componentsOptions } from "../../editor/components/queries";
import { useWide } from "../inspector";
import { plural } from "../layout";
import { LiveFrame } from "../live-frame";
import { ExplorePanel } from "./explore-panel";
import { designTasksOptions } from "./queries";
import { componentPrefix } from "./variants-view";

const gap = 16;
const least = 260;
const drawnAt = 1280;
const newComponent: DesignTaskView = {
  widths: [drawnAt],
  state: null,
  states: [],
  theme: "light",
};

export function ExploreView() {
  const wide = useWide();
  const panel = <ExplorePanel target={null} name="" view={newComponent} />;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <div className="min-w-0 flex-1 bg-canvas lg:min-h-0 lg:overflow-y-auto">
        <Gallery />
      </div>
      {wide ? (
        <SidePanel side="right" aria-label="Explore" className="w-80">
          {panel}
        </SidePanel>
      ) : (
        <section aria-label="Explore" className="bg-panel px-2.5">
          {panel}
        </section>
      )}
    </div>
  );
}

function Gallery() {
  const components = useQuery(componentsOptions);
  const tasks = useQuery(designTasksOptions());
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([item]) =>
      setRoom(item?.contentRect.width ?? 0),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const columns = Math.max(1, Math.floor((room + gap) / (least + gap)));
  const cardWidth = room > 0 ? (room - gap * (columns - 1)) / columns : least;
  const scale = Math.min(1, (cardWidth - 16) / drawnAt);
  const waiting = useMemo(() => {
    const open = new Map<string, number>();
    for (const task of tasks.data?.tasks ?? [])
      if (task.target && isOpenDesignTask(task.status))
        open.set(task.target, (open.get(task.target) ?? 0) + 1);
    return open;
  }, [tasks.data]);
  const list = components.data?.components ?? [];

  return (
    <div ref={box} className="grid min-w-0 gap-4 p-4 sm:p-6">
      <div className="grid gap-1">
        <h2 className="font-[550] text-[13px] text-foreground">
          Reusable components
        </h2>
        <p className="text-[12px] text-muted-foreground">
          Open one to see its variants beside Current and ask your agent for
          more. For a UI kit, site block or feature component, use the Explore
          tab in its own view.
        </p>
      </div>
      {components.isPending ? (
        <Loading />
      ) : components.isError ? (
        <QueryError
          error={components.error}
          retry={() => components.refetch()}
        />
      ) : list.length === 0 ? (
        <div className="grid justify-items-start gap-2 rounded-lg bg-panel p-4 text-muted-foreground shadow-card">
          <p>
            No reusable components yet. Select blocks in the page editor and
            make them a component, then ask for variants of it here.
          </p>
          {!readOnly && (
            <Button asChild variant="secondary" size="sm">
              <Link to="/admin/pages">Open Pages</Link>
            </Button>
          )}
        </div>
      ) : (
        <ul
          aria-label="Reusable components"
          className="grid items-start"
          style={{
            gap,
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          }}
        >
          {list.map((component) => {
            const id = `${componentPrefix}${component.id}`;
            const open = waiting.get(id) ?? 0;
            return (
              <li
                key={component.id}
                className="relative grid min-w-0 content-start gap-2 rounded-lg bg-panel p-2 shadow-card ring-1 ring-(--fr-card-border) hover:ring-tint"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <Link
                    to="/admin/design/c/$id"
                    params={{ id }}
                    className="min-w-0 truncate font-[550] text-foreground after:absolute after:inset-0 after:rounded-lg"
                  >
                    {component.name}
                  </Link>
                  {open > 0 && (
                    <Badge variant="warning" className="shrink-0">
                      {open === 1 ? "Asked" : `${open} asked`}
                    </Badge>
                  )}
                  {component.hasUnpublishedChanges && (
                    <Badge variant="neutral" className="shrink-0">
                      Draft changes
                    </Badge>
                  )}
                </div>
                <LiveFrame
                  key={`${component.id}:${component.updatedAt}`}
                  id={id}
                  width={drawnAt}
                  scale={scale}
                  theme="light"
                  maxHeight={1600}
                  title={`${component.name}, Current`}
                  interactive={false}
                  keepLoaded={false}
                  className="rounded-md ring-1 ring-(--fr-card-border)"
                />
                <p className="text-[11px] text-muted-foreground">
                  {component.variants.length
                    ? plural(component.variants.length, "variant")
                    : "No variants yet"}
                  {" · "}
                  {component.usage.length
                    ? `on ${plural(component.usage.length, "page")}`
                    : "on no page yet"}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
