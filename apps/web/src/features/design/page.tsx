/*
 * Admin → Design (PRD 107): the whole product on a canvas.
 * Components draws every app route, site block and UI kit component from
 * the design manifest the server build writes, filtered by kind and
 * searched as you type. Pages (part B) is the site's pages table from
 * Admin → Pages, each page a live preview, in a list or a grid, with the
 * app's own screens under them; opening one draws its map. The Map (part
 * C, graph.tsx) is all of it at once, joined by what renders and links to
 * what. Explore (PRD 109) is the reusable components and the design tasks
 * asked of the admin's agent. The view, filter, search, page and selected
 * block are in the URL.
 */
import {
  type DesignKind,
  type DesignManifest,
  type DesignPage,
  designKinds,
} from "@repo/contracts";
import {
  Badge,
  Button,
  SearchField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { MapPin, X } from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { PagesList } from "../admin/pages";
import { DesignCanvas } from "./canvas";
import { DesignCard } from "./card";
import { ExploreView } from "./explore/explore-view";
import { MapGraph } from "./graph";
import {
  blockUses,
  componentColumns,
  type DesignColumn,
  findPage,
  matchRecords,
  screenRoutes,
  shownOf,
  usesLabel,
  usesOf,
} from "./layout";
import { PageMap } from "./page-map";
import { designManifestOptions, designPagesOptions } from "./queries";
import {
  type Screen,
  ScreenGrid,
  ScreenRows,
  screensMatching,
} from "./screens";
import type { DesignSearch } from "./search";
import { Problem, Shell, useSearchBox } from "./shell";
import { ReviewsView } from "./ship/reviews-view";

const kindTitles: Record<DesignKind, string> = {
  route: "App routes",
  block: "Site blocks",
  ui: "UI kit",
  feature: "Feature components",
};

type Uses = ReturnType<typeof blockUses>;

// The return type is written out: inferring it reads the router's types, which
// include this page, and the loop leaves other routes' search untyped.
export default function AdminDesignPage(): ReactNode {
  const search = useSearch({ from: "/admin/design" });
  const view = search.view ?? "components";
  // Explore (PRD 109) reads neither: it draws reusable components and tasks.
  // Nor does Reviews (PRD 112): it lists the review boards.
  const explore = view === "explore" || view === "reviews";
  const manifest = useQuery({ ...designManifestOptions, enabled: !explore });
  const pages = useQuery({ ...designPagesOptions, enabled: !explore });
  // Pages and the Map draw the site's pages; Components only counts uses.
  const needsPages = view === "pages" || view === "map";

  if (explore)
    return (
      <Shell view={view}>
        {view === "reviews" ? <ReviewsView /> : <ExploreView />}
      </Shell>
    );
  if (manifest.isPending || (needsPages && pages.isPending))
    return (
      <Shell view={view}>
        <Loading />
      </Shell>
    );
  if (manifest.isError)
    return (
      <Shell view={view}>
        <Problem>
          <QueryError error={manifest.error} retry={() => manifest.refetch()} />
        </Problem>
      </Shell>
    );
  if (needsPages && pages.isError)
    return (
      <Shell view={view}>
        <Problem>
          <QueryError error={pages.error} retry={() => pages.refetch()} />
        </Problem>
      </Shell>
    );
  if (view === "map")
    return (
      <MapGraph
        key={search.scope ?? "all"}
        manifest={manifest.data}
        pages={pages.data?.pages ?? []}
        search={search}
      />
    );
  return view === "pages" ? (
    <PagesView
      manifest={manifest.data}
      pages={pages.data?.pages ?? []}
      search={search}
    />
  ) : (
    <ComponentsView
      manifest={manifest.data}
      pages={pages.data?.pages}
      search={search}
    />
  );
}

function ComponentsView({
  manifest,
  pages,
  search,
}: {
  manifest: DesignManifest;
  /** Undefined while they load: blocks' use counts wait for them. */
  pages: DesignPage[] | undefined;
  search: DesignSearch;
}) {
  const navigate = useNavigate({ from: "/admin/design" });
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useSearchBox(search.q);

  const columns = useMemo(
    () => componentColumns(manifest.records, search.kind),
    [manifest, search.kind],
  );
  const matched = useMemo(
    () => matchRecords(manifest.records, query),
    [manifest, query],
  );
  const uses = useMemo(() => (pages ? blockUses(pages) : null), [pages]);
  const counts = useMemo(() => {
    const byKind = new Map<DesignKind, number>();
    for (const record of manifest.records)
      byKind.set(record.kind, (byKind.get(record.kind) ?? 0) + 1);
    return byKind;
  }, [manifest]);
  const shownIn = (column: DesignColumn) =>
    column.groups.reduce(
      (sum, group) => sum + shownOf(group.records, matched),
      0,
    );
  const shown = columns.reduce((sum, column) => sum + shownIn(column), 0);
  const total = columns.reduce((sum, column) => sum + column.total, 0);

  return (
    <Shell
      view="components"
      controls={
        <div className="flex min-w-0 items-center gap-2.5 max-sm:w-full">
          <Select
            value={search.kind ?? "all"}
            onValueChange={(value) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  kind: value === "all" ? undefined : (value as DesignKind),
                }),
              })
            }
          >
            <SelectTrigger aria-label="Kind" className="w-44 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                All kinds · {manifest.records.length}
              </SelectItem>
              {designKinds.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {kindTitles[kind]} · {counts.get(kind) ?? 0}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SearchField
            ref={input}
            aria-label="Search components"
            placeholder="Search… ⌘K"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setQuery("");
                event.currentTarget.blur();
              }
            }}
            className="w-56 min-w-0 max-sm:flex-1"
          />
          <span
            role="status"
            className="whitespace-nowrap text-muted-foreground tabular-nums max-md:sr-only"
          >
            {query.trim() ? `${shown} of ${total}` : `${total} components`}
          </span>
        </div>
      }
    >
      <DesignCanvas
        label="Components"
        resetKey={`components:${search.kind ?? "all"}`}
        onFind={() => input.current?.focus()}
      >
        <div className="flex items-start gap-15">
          {columns.map((column) => {
            const inColumn = shownIn(column);
            return (
              <section
                key={column.kind}
                aria-label={kindTitles[column.kind]}
                className="grid w-155 gap-5"
              >
                <h2 className="flex items-center gap-2 font-[550] text-[20px] text-foreground">
                  {kindTitles[column.kind]}
                  <Badge variant="count">
                    {matched ? `${inColumn} of ${column.total}` : column.total}
                  </Badge>
                </h2>
                {matched && inColumn === 0 && (
                  <p className="text-muted-foreground">
                    Nothing here matches “{query.trim()}”.
                  </p>
                )}
                {column.groups.map((group) => {
                  const inGroup = shownOf(group.records, matched);
                  return (
                    <div
                      key={group.name}
                      hidden={inGroup === 0}
                      className="grid gap-2.5"
                    >
                      <h3 className="font-[550] text-(--fr-text-muted) text-[12px]">
                        {group.name} · {inGroup}
                      </h3>
                      <ul
                        aria-label={`${kindTitles[column.kind]}: ${group.name}`}
                        className="grid grid-cols-3 gap-2.5"
                      >
                        {group.records.map((record) => (
                          <DesignCard
                            key={record.id}
                            record={record}
                            hidden={matched ? !matched.has(record.id) : false}
                            uses={
                              record.kind === "block" && !uses
                                ? undefined
                                : usesLabel(record, uses ?? emptyUses)
                            }
                          />
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </DesignCanvas>
    </Shell>
  );
}

const emptyUses: Uses = new Map();

function PagesView({
  manifest,
  pages,
  search,
}: {
  manifest: DesignManifest;
  pages: DesignPage[];
  search: DesignSearch;
}) {
  const navigate = useNavigate({ from: "/admin/design" });
  const byId = useMemo(
    () => new Map(manifest.records.map((record) => [record.id, record])),
    [manifest],
  );
  if (!search.page)
    return <PagesIndex manifest={manifest} pages={pages} search={search} />;
  const drawn = findPage(search.page, manifest.records, pages);
  if (!drawn)
    return (
      <Shell view="pages">
        <Problem>
          <div className="grid justify-items-start gap-3">
            <p className="text-muted-foreground">
              There's no page or screen at this address any more. It may have
              been renamed or deleted.
            </p>
            <Button
              variant="secondary"
              onClick={() =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    page: undefined,
                    node: undefined,
                  }),
                })
              }
            >
              Back to pages
            </Button>
          </div>
        </Problem>
      </Shell>
    );
  return <PageMap drawn={drawn} byId={byId} search={search} />;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The pages table (or grid), with the app's screens after the pages. */
function PagesIndex({
  manifest,
  pages,
  search,
}: {
  manifest: DesignManifest;
  pages: DesignPage[];
  search: DesignSearch;
}) {
  const navigate = useNavigate({ from: "/admin/design" });
  const [screensOpen, setScreensOpen] = useState(true);
  const [screensClosed, setScreensClosed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const screens = useMemo(() => screenRoutes(manifest.records), [manifest]);
  // A folder shown alone has no app screens in it.
  const shown = search.folder ? [] : screensMatching(screens, search.q);
  const uses = useMemo(
    () => (search.uses ? usesOf(search.uses, manifest.records, pages) : null),
    [search.uses, manifest, pages],
  );
  const used = search.uses
    ? manifest.records.find((record) => record.id === search.uses)
    : undefined;
  const open = (page: string) =>
    void navigate({
      search: (prev) => ({ ...prev, page, node: undefined, uses: undefined }),
    });
  const openScreen = (route: Screen) => open(route.id);

  return (
    <Shell view="pages">
      <PagesList
        view={{ q: search.q, layout: search.layout, folder: search.folder }}
        onView={({ selected: _, ...patch }) =>
          void navigate({
            search: (prev) => ({ ...prev, ...patch }),
            viewTransition: false,
          })
        }
        onOpen={(page) => open(`site:${page.slug}`)}
        marked={
          uses
            ? {
                ids: uses.pages,
                note: (
                  <p
                    role="status"
                    className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
                  >
                    <MapPin
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-tint"
                    />
                    <span>
                      <span className="font-[550] text-foreground">
                        {used?.name ?? search.uses}
                      </span>{" "}
                      is on {plural(uses.pages.size, "page")} and{" "}
                      {plural(uses.screens.size, "app screen")}
                    </span>
                    <Button
                      variant="ghost"
                      className="h-6 px-1.5"
                      onClick={() =>
                        void navigate({
                          search: (prev) => ({ ...prev, uses: undefined }),
                        })
                      }
                    >
                      <X />
                      Clear
                    </Button>
                  </p>
                ),
              }
            : undefined
        }
        screens={{
          rows: (
            <ScreenRows
              groups={shown}
              open={screensOpen}
              onToggle={(next) => setScreensOpen((now) => next ?? !now)}
              onOpen={openScreen}
              marked={uses?.screens}
            />
          ),
          grid: (
            <ScreenGrid
              groups={shown}
              closed={screensClosed}
              onToggle={(group) =>
                setScreensClosed((now) => {
                  const next = new Set(now);
                  if (next.has(group)) next.delete(group);
                  else next.add(group);
                  return next;
                })
              }
              onOpen={openScreen}
              marked={uses?.screens}
            />
          ),
        }}
      />
    </Shell>
  );
}
