/*
 * Admin → Design (PRD 107, part A): the whole product on a canvas.
 * Components draws every app route, site block and UI kit component from
 * the design manifest the server build writes, filtered by kind and
 * searched as you type. Pages draws one site page (from the database, with
 * its state) or one app route, with everything it renders: a block used
 * twice is drawn twice. The view, filter, search and page are in the URL.
 * Part B adds the Map, feature components and the local developer extras.
 */
import {
  type DesignKind,
  type DesignManifest,
  type DesignPage,
  type DesignRecord,
  designKinds,
} from "@repo/contracts";
import {
  Badge,
  Button,
  SearchField,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { PenLine } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { DesignCanvas } from "./canvas";
import { DesignCard, MissingCard } from "./card";
import {
  blockUses,
  componentColumns,
  type DesignColumn,
  type DrawnPage,
  matchRecords,
  pageOptions,
  pickPage,
  routeParents,
  shownOf,
  siteBlocks,
  usesLabel,
} from "./layout";
import { designManifestOptions, designPagesOptions } from "./queries";
import type { DesignSearch, DesignView } from "./search";

const kindTitles: Record<DesignKind, string> = {
  route: "App routes",
  block: "Site blocks",
  ui: "UI kit",
};

const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Uses = ReturnType<typeof blockUses>;

// The return type is written out: inferring it reads the router's types, which
// include this page, and the loop leaves other routes' search untyped.
export default function AdminDesignPage(): ReactNode {
  const search = useSearch({ from: "/admin/design" });
  const manifest = useQuery(designManifestOptions);
  const pages = useQuery(designPagesOptions);
  const view = search.view ?? "components";

  if (manifest.isPending || (view === "pages" && pages.isPending))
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
  if (view === "pages" && pages.isError)
    return (
      <Shell view={view}>
        <Problem>
          <QueryError error={pages.error} retry={() => pages.refetch()} />
        </Problem>
      </Shell>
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

function Problem({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-180 px-5 pt-10">{children}</div>;
}

/** The toolbar over every view: the title, the view switch and its controls. */
function Shell({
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
              search: (prev) => ({
                ...prev,
                view:
                  value === "components" ? undefined : (value as DesignView),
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
        </Segmented>
        <div className="flex-1 max-sm:hidden" />
        {controls}
      </div>
      {children}
    </div>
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
  const [query, setQuery] = useState(search.q ?? "");
  // The search this box last put in the URL. Only a change from elsewhere
  // (Back, a link) rewrites the box, so what's typed meanwhile isn't lost.
  const pushed = useRef(search.q);
  useEffect(() => {
    if (search.q !== pushed.current) {
      pushed.current = search.q;
      setQuery(search.q ?? "");
    }
  }, [search.q]);
  // The search filters as you type; the URL follows after a pause.
  useEffect(() => {
    const next = query.trim() || undefined;
    if (next === search.q) return;
    const timer = setTimeout(() => {
      pushed.current = next;
      void navigate({
        search: (prev) => ({ ...prev, q: next }),
        replace: true,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [query, search.q, navigate]);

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
            <SelectTrigger aria-label="Kind" className="w-38 shrink-0">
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
  // Open from state, so ⌘K opens it however it was last opened.
  const [picking, setPicking] = useState(false);
  const byId = useMemo(
    () => new Map(manifest.records.map((record) => [record.id, record])),
    [manifest],
  );
  const options = useMemo(
    () => pageOptions(manifest.records, pages),
    [manifest, pages],
  );
  const drawn = pickPage(search.page, manifest.records, pages);
  const value = drawn
    ? drawn.kind === "site"
      ? `site:${drawn.page.slug}`
      : drawn.route.id
    : undefined;
  const pick = (page: string) =>
    void navigate({ search: (prev) => ({ ...prev, page }) });

  return (
    <Shell
      view="pages"
      controls={
        <Select
          value={value}
          onValueChange={pick}
          open={picking}
          onOpenChange={setPicking}
        >
          <SelectTrigger
            aria-label="Page to draw"
            className="w-80 min-w-0 max-sm:w-full"
          >
            <SelectValue placeholder="Pick a page" />
          </SelectTrigger>
          <SelectContent className="max-h-[min(480px,70dvh)]">
            {options.site.length > 0 && (
              <SelectGroup>
                <SelectLabel>Site pages</SelectLabel>
                {options.site.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            {options.parts.length > 0 && (
              <SelectGroup>
                <SelectLabel>Site header and footer</SelectLabel>
                {options.parts.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            <SelectGroup>
              <SelectLabel>App routes</SelectLabel>
              {options.routes.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      }
    >
      <DesignCanvas
        label={drawn ? `Page: ${pageTitle(drawn)}` : "Page"}
        resetKey={`pages:${value ?? ""}`}
        start="width"
        onFind={() => setPicking(true)}
      >
        {drawn?.kind === "site" ? (
          <SitePage page={drawn.page} byId={byId} pages={pages} />
        ) : drawn?.kind === "route" ? (
          <RoutePage route={drawn.route} byId={byId} onPick={pick} />
        ) : (
          <p className="w-80 text-muted-foreground">
            There's no page to draw yet.
          </p>
        )}
      </DesignCanvas>
    </Shell>
  );
}

const pageTitle = (drawn: DrawnPage) =>
  drawn.kind === "site" ? drawn.page.title : (drawn.route.path ?? "");

/** The card a drawn page starts with: what it is and its state. */
function Head({
  title,
  detail,
  badges,
  action,
}: {
  title: string;
  detail: ReactNode;
  badges: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header
      data-card=""
      className="grid w-110 gap-2 rounded-xl border border-(--fr-card-border) bg-card p-3.25 shadow-card"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="grid min-w-0 gap-0.5">
          <h2 className="truncate font-[550] text-[16px] text-foreground">
            {title}
          </h2>
          <p className="truncate font-mono text-(--fr-text-muted) text-[11px]">
            {detail}
          </p>
        </div>
        {action}
      </div>
      <div className="flex flex-wrap gap-1.25">{badges}</div>
    </header>
  );
}

function SitePage({
  page,
  byId,
  pages,
}: {
  page: DesignPage;
  byId: ReadonlyMap<string, DesignRecord>;
  pages: DesignPage[];
}) {
  const blocks = siteBlocks(page, byId);
  const uses = useMemo(() => blockUses(pages), [pages]);
  const kinds = new Set(blocks.map((block) => block.block)).size;
  return (
    <div className="grid w-max gap-5">
      <Head
        title={page.title}
        detail={page.path}
        action={
          <Button asChild variant="secondary" className="shrink-0">
            <Link to="/admin/pages/$pageId/edit" params={{ pageId: page.id }}>
              <PenLine />
              Edit page
            </Link>
          </Button>
        }
        badges={
          <>
            {page.part && <Badge variant="outline">Header or footer</Badge>}
            {page.status === "published" ? (
              <Badge variant="success">Published</Badge>
            ) : (
              <Badge variant="neutral">Draft</Badge>
            )}
            {page.hasUnpublishedChanges && page.status === "published" && (
              <Badge variant="warning">Unpublished changes</Badge>
            )}
            {page.publishAt && (
              <Badge variant="tint">
                Publishes {dateTime.format(new Date(page.publishAt))}
              </Badge>
            )}
            {page.unpublishAt && (
              <Badge variant="tint">
                Unpublishes {dateTime.format(new Date(page.unpublishAt))}
              </Badge>
            )}
            {page.locked && <Badge variant="neutral">Members only</Badge>}
            {page.password && <Badge variant="neutral">Password</Badge>}
            {page.experiments > 0 && (
              <Badge variant="component">
                In {page.experiments}{" "}
                {page.experiments === 1 ? "experiment" : "experiments"}
              </Badge>
            )}
            <Badge variant="label">
              {blocks.length} {blocks.length === 1 ? "block" : "blocks"},{" "}
              {kinds} {kinds === 1 ? "kind" : "kinds"}
            </Badge>
          </>
        }
      />
      {blocks.length === 0 ? (
        <p className="text-muted-foreground">This page has no blocks yet.</p>
      ) : (
        <ol
          aria-label={`Blocks on ${page.title}`}
          className="grid gap-2.5 border-(--fr-card-border) border-l pl-5"
        >
          {blocks.map((block) => {
            const style = { marginLeft: block.depth * 28 };
            return block.record ? (
              <DesignCard
                key={block.key}
                record={block.record}
                name={block.label}
                uses={usesLabel(block.record, uses)}
                style={style}
                className="w-60"
              />
            ) : (
              <MissingCard key={block.key} block={block.block} style={style} />
            );
          })}
        </ol>
      )}
    </div>
  );
}

function RoutePage({
  route,
  byId,
  onPick,
}: {
  route: DesignRecord;
  byId: ReadonlyMap<string, DesignRecord>;
  onPick: (page: string) => void;
}) {
  const parents = routeParents(route, byId).filter((parent) => parent.path);
  const renders = route.renders
    .map((id) => byId.get(id))
    .filter((record): record is DesignRecord => Boolean(record));
  return (
    <div className="grid w-max gap-5">
      <Head
        title={route.path ?? route.name}
        detail={route.module ?? route.file}
        badges={
          <>
            <Badge variant="neutral">App route</Badge>
            <Badge variant="outline">{route.group}</Badge>
            <Badge variant="label">{route.code}</Badge>
            {route.props.map((prop) => (
              <Badge key={prop.name} variant="label">
                ${prop.name}
              </Badge>
            ))}
          </>
        }
      />
      {parents.length > 0 && (
        <nav
          aria-label="Inside"
          className="flex flex-wrap items-center gap-1.25"
        >
          <span className="text-muted-foreground">Inside</span>
          {parents.map((parent) => (
            <Button
              key={parent.id}
              variant="ghost"
              className="h-6 px-1.5 font-mono text-[11px]"
              onClick={() => onPick(parent.id)}
            >
              {parent.path}
            </Button>
          ))}
        </nav>
      )}
      {renders.length === 0 ? (
        <p className="text-muted-foreground">
          This route uses no UI kit components itself.
        </p>
      ) : (
        <div className="grid gap-2.5">
          <h3 className="font-[550] text-(--fr-text-muted) text-[12px]">
            UI kit it uses · {renders.length}
          </h3>
          <ul
            aria-label={`Components ${route.path} uses`}
            className="grid grid-cols-3 gap-2.5"
          >
            {renders.map((record) => (
              <DesignCard
                key={record.id}
                record={record}
                uses={usesLabel(record, emptyUses)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
