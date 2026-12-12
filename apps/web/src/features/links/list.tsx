/*
 * Admin → Links (PRD 148): every short link with where it goes and its
 * last 30 days (clicks, scans, revenue), searched and filtered by tag and
 * archived in the address. Shown as the Pages list's table or its grid,
 * where each card is the link's QR code. New link asks where it goes and
 * opens the link; Import makes many from a CSV or another link tool, and
 * Export downloads every link with its numbers (part B2). Short domain sets
 * the site's own domain for links (part C). Affiliates' links are among
 * them, marked, with a filter to them or to the site's own (part C2).
 */
import {
  type LinkDetail,
  linkDestinationSchema,
  linkDetailSchema,
  type ShortLink,
  type ShortLinkKind,
  shortLinkKeySchema,
  shortLinkKinds,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  PrefixedInput,
  Segmented,
  SegmentedItem,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  AlertTriangle,
  CalendarClock,
  Download,
  LayoutGrid,
  List,
  Plus,
  Upload,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { ExportLink } from "../admin/export-link";
import { ListToolbar } from "../admin/list";
import { GridCard, GridSection } from "../admin/pages-grid";
import { count } from "../experiments/queries";
import { DestinationPicker } from "./destination";
import { ShortDomainButton } from "./domain";
import { ImportLinksDialog } from "./import";
import { linkListOptions, linkOptions, qrFile, refreshLinks } from "./queries";
import {
  AffiliateBadge,
  CopyIcon,
  keyPrefix,
  LinkState,
  linkName,
  linkPath,
  moneyText,
  shortText,
  useReadOnly,
} from "./shared";

const kindOf = (value: string): ShortLinkKind | undefined =>
  shortLinkKinds.find((kind) => kind === value);

function NewLinkDialog({
  open,
  onOpenChange,
  shortDomain,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortDomain?: string | null;
}) {
  const navigate = useNavigate();
  const ids = { destination: useId(), key: useId(), title: useId() };
  const [destination, setDestination] = useState("");
  const [key, setKey] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<{ field: string; message: string }>();
  const reset = (next: boolean) => {
    if (!next) {
      setDestination("");
      setKey("");
      setTitle("");
      setError(undefined);
    }
    onOpenChange(next);
  };
  const create = useMutation({
    mutationFn: () =>
      post("/api/admin/links", linkDetailSchema, {
        destination,
        key: key.trim(),
        title: title.trim(),
      }),
    onSuccess: (made: LinkDetail) => {
      queryClient.setQueryData(linkOptions(made.link.id).queryKey, made);
      void refreshLinks(made.link.id);
      reset(false);
      toast.success(`Made ${shortText(made.link.url)}`);
      void navigate({
        to: "/admin/links/$linkId",
        params: { linkId: made.link.id },
      });
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status === 409
        ? setError({ field: "key", message: failure.message })
        : toast.error(failure.message),
  });
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const where = linkDestinationSchema.safeParse(destination);
            if (!where.success)
              return setError({
                field: "destination",
                message: where.error.issues[0]?.message ?? "Pick a page",
              });
            if (key.trim()) {
              const keyed = shortLinkKeySchema.safeParse(key);
              if (!keyed.success)
                return setError({
                  field: "key",
                  message: keyed.error.issues[0]?.message ?? "Check the key",
                });
            }
            create.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New link</DialogTitle>
            <DialogDescription>
              A short link and a QR code. Change where it goes whenever you
              like; the link and its printed codes stay the same.
            </DialogDescription>
          </div>
          <Field
            label="Where it goes"
            htmlFor={ids.destination}
            error={error?.field === "destination" ? error.message : undefined}
          >
            <DestinationPicker
              id={ids.destination}
              value={destination}
              invalid={error?.field === "destination"}
              onChange={(value) => {
                setDestination(value);
                setError(undefined);
              }}
            />
          </Field>
          <Field
            label="Short link"
            htmlFor={ids.key}
            hint="Leave it blank for a random one. It can't change once used."
            error={error?.field === "key" ? error.message : undefined}
          >
            <PrefixedInput
              id={ids.key}
              prefix={keyPrefix(shortDomain)}
              value={key}
              placeholder="spring-menu"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={error?.field === "key" || undefined}
              onChange={(event) => {
                setKey(event.target.value.toLowerCase());
                setError(undefined);
              }}
            />
          </Field>
          <Field label="Name" htmlFor={ids.title} hint="Only you see it.">
            <Input
              id={ids.title}
              value={title}
              maxLength={120}
              placeholder="Table cards, spring"
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => reset(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Make link
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Where a link goes, as the list shows it. */
function Destination({ link }: { link: ShortLink }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {link.swaps > 0 && (
        <CalendarClock
          aria-label="A change is scheduled"
          className="size-3.5 shrink-0 text-(--fr-text-muted)"
        />
      )}
      <span className="truncate font-mono text-[11px]">
        {link.expired ? (link.fallback ?? "/") : link.destination}
      </span>
    </span>
  );
}

/** The editor opens with its data already here on a hover. */
const prefetch = (linkId: string) =>
  void queryClient.prefetchQuery(linkOptions(linkId));

const linkCol = createDataTableColumnHelper<ShortLink>();

export default function AdminLinksPage() {
  const search = useSearch({ from: "/admin/links" });
  const go = useNavigate({ from: "/admin/links" });
  const navigate: typeof go = (options) =>
    go({ ...options, viewTransition: false });
  const readOnly = useReadOnly();
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [gridOpen, setGridOpen] = useState(true);
  const archived = search.archived === true;
  const list = useQuery(
    linkListOptions({
      q: search.q,
      tag: search.tag,
      archived,
      kind: search.kind,
    }),
  );
  const links = list.data?.links ?? [];
  const grid = search.layout === "grid";
  const filtered = Boolean(search.q || search.tag);
  // Affiliates' links (part C2): the filter shows once there are some.
  const affiliates = list.data?.counts.affiliates ?? 0;
  const empty =
    search.kind === "affiliates"
      ? archived
        ? "No archived affiliates' links."
        : "No affiliates' links yet. Each approved affiliate's links show here."
      : archived
        ? "No archived links."
        : null;
  const open = (link: ShortLink) =>
    void go({ to: "/admin/links/$linkId", params: { linkId: link.id } });
  const broken = links.filter((link) => link.health.state === "broken").length;
  // Links whose variant pin opens the page as published now (PRD 149).
  const stalePins = links.filter((link) => link.pinProblem).length;
  const columns = useMemo(
    () => [
      linkCol.accessor((link) => linkName(link), {
        id: "link",
        header: "Link",
        cell: ({ row }) => {
          const link = row.original;
          return (
            <span
              ref={(el) => {
                const tr = el?.closest("tr");
                if (!tr) return;
                tr.setAttribute("data-link-row", link.key);
                const onEnter = () => prefetch(link.id);
                tr.addEventListener("mouseenter", onEnter);
                return () => tr.removeEventListener("mouseenter", onEnter);
              }}
              className="grid min-w-0 max-w-80 gap-0.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-foreground">
                  {linkName(link)}
                </span>
                <AffiliateBadge link={link} />
                <LinkState link={link} />
                {link.tags.slice(0, 2).map((tag) => (
                  <Badge key={tag} variant="neutral" className="max-lg:hidden">
                    {tag}
                  </Badge>
                ))}
              </span>
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
                  {shortText(link.url)}
                </span>
                <CopyIcon
                  text={link.url}
                  label={`Copy ${shortText(link.url)}`}
                  className="size-5"
                />
              </span>
              {/* On a phone, where it goes sits under the link. */}
              <span className="text-(--fr-text-muted) md:hidden">
                <Destination link={link} />
              </span>
            </span>
          );
        },
      }),
      linkCol.accessor("destination", {
        header: "Goes to",
        cell: ({ row }) => (
          <span className="block max-w-64 text-muted-foreground">
            <Destination link={row.original} />
          </span>
        ),
      }),
      linkCol.accessor((link) => link.recent.clicks, {
        id: "clicks",
        header: () => <span className="block text-right">Clicks</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      linkCol.accessor((link) => link.recent.scans, {
        id: "scans",
        header: () => <span className="block text-right">Scans</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      linkCol.accessor((link) => link.recent.revenue, {
        id: "revenue",
        header: () => <span className="block text-right">Revenue</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {moneyText(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Links"
        titleOnPhones={false}
        total={list.data ? links.length : undefined}
        search={search.q}
        searchLabel="Search links"
        onSearch={(q) =>
          void navigate({ search: (prev) => ({ ...prev, q: q || undefined }) })
        }
      >
        <Segmented
          type="single"
          aria-label="Show links as"
          value={grid ? "grid" : "list"}
          className="w-auto shrink-0"
          onValueChange={(value) =>
            value &&
            void navigate({
              search: (prev) => ({
                ...prev,
                layout: value === "grid" ? "grid" : undefined,
              }),
            })
          }
        >
          <SegmentedItem
            value="list"
            aria-label="List"
            title="List"
            className="w-8 flex-none"
          >
            <List />
          </SegmentedItem>
          <SegmentedItem
            value="grid"
            aria-label="Grid"
            title="Grid of QR codes"
            className="w-8 flex-none"
          >
            <LayoutGrid />
          </SegmentedItem>
        </Segmented>
        {!readOnly && (
          <Button
            variant="secondary"
            aria-label="Import links"
            title="Import links from a CSV"
            onClick={() => setImporting(true)}
          >
            <Upload />
            <span className="max-lg:hidden">Import</span>
          </Button>
        )}
        <ExportLink
          href="/api/admin/links/export.csv"
          hint="Every short link and its numbers, as CSV (not affiliates')"
        >
          <Download />
          <span className="max-lg:hidden">Export</span>
          <span className="sr-only lg:hidden">Export links</span>
        </ExportLink>
        {!readOnly && (
          <Button data-find="new.link" onClick={() => setCreating(true)}>
            <Plus />
            <span className="max-sm:sr-only">New link</span>
          </Button>
        )}
      </ListToolbar>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-border border-b px-5 py-2 max-sm:px-3">
        <Segmented
          type="single"
          aria-label="Which links"
          value={archived ? "archived" : "live"}
          className="w-auto"
          onValueChange={(value) =>
            value &&
            void navigate({
              search: (prev) => ({
                ...prev,
                archived: value === "archived" ? true : undefined,
              }),
            })
          }
        >
          <SegmentedItem value="live" className="flex-none gap-1.5 px-2.5">
            Live
            {list.data && (
              <Badge variant="count">{count(list.data.counts.live)}</Badge>
            )}
          </SegmentedItem>
          <SegmentedItem value="archived" className="flex-none gap-1.5 px-2.5">
            Archived
            {list.data && (
              <Badge variant="count">{count(list.data.counts.archived)}</Badge>
            )}
          </SegmentedItem>
        </Segmented>
        {(affiliates > 0 || search.kind) && (
          <Segmented
            type="single"
            aria-label="Whose links"
            value={search.kind ?? "all"}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({ ...prev, kind: kindOf(value) }),
              })
            }
          >
            <SegmentedItem value="all" className="flex-none px-2.5">
              All
            </SegmentedItem>
            <SegmentedItem value="links" className="flex-none px-2.5">
              Short links
            </SegmentedItem>
            <SegmentedItem
              value="affiliates"
              className="flex-none gap-1.5 px-2.5"
            >
              Affiliates
              {list.data && <Badge variant="count">{count(affiliates)}</Badge>}
            </SegmentedItem>
          </Segmented>
        )}
        {(list.data?.tags.length ?? 0) > 0 && (
          <fieldset className="flex min-w-0 flex-wrap items-center gap-1">
            <legend className="sr-only">Tag</legend>
            {list.data?.tags.map((tag) => {
              const on = search.tag === tag;
              return (
                <Button
                  key={tag}
                  type="button"
                  size="sm"
                  variant={on ? "secondary" : "ghost"}
                  aria-pressed={on}
                  className={cn(on && "text-foreground")}
                  onClick={() =>
                    void navigate({
                      search: (prev) => ({
                        ...prev,
                        tag: on ? undefined : tag,
                      }),
                    })
                  }
                >
                  {tag}
                </Button>
              );
            })}
          </fieldset>
        )}
        {broken > 0 && (
          <span className="ml-auto flex items-center gap-1.5 text-destructive">
            <AlertTriangle aria-hidden className="size-3.5" />
            {broken === 1
              ? "1 link goes somewhere broken"
              : `${broken} links go somewhere broken`}
          </span>
        )}
        {stalePins > 0 && (
          <span
            data-stale-pins=""
            className={cn(
              "flex items-center gap-1.5 text-(--fr-warning)",
              broken === 0 && "ml-auto",
            )}
          >
            <AlertTriangle aria-hidden className="size-3.5" />
            {stalePins === 1
              ? "1 link's variant test ended"
              : `${stalePins} links' variant tests ended`}
          </span>
        )}
        <ShortDomainButton
          className={cn(
            "min-w-0 max-w-full",
            broken === 0 && stalePins === 0 && "ml-auto",
          )}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : grid ? (
          <div className="grid gap-8 p-5 max-sm:p-3">
            {list.data && links.length === 0 ? (
              <p className="text-muted-foreground">
                {filtered ? "No links match." : (empty ?? "No links yet.")}
              </p>
            ) : (
              <GridSection
                id="links"
                title={archived ? "Archived links" : "Links"}
                total={links.length}
                open={gridOpen}
                onToggle={() => setGridOpen((open) => !open)}
              >
                {links.map((link) => (
                  <GridCard
                    key={link.id}
                    title={linkName(link)}
                    detail={
                      list.data?.shortDomain
                        ? `${list.data.shortDomain}/${link.key}`
                        : linkPath(link)
                    }
                    status={
                      <span className="flex items-center gap-1">
                        <AffiliateBadge link={link} />
                        <LinkState link={link} />
                      </span>
                    }
                    label={`Open ${linkName(link)}`}
                    onOpen={() => open(link)}
                    preview={
                      <div className="grid aspect-square place-items-center bg-white p-6">
                        <img
                          src={qrFile(link.id, "qr.svg", { v: link.updatedAt })}
                          alt={`QR code for ${shortText(link.url)}`}
                          loading="lazy"
                          className="size-full object-contain"
                        />
                      </div>
                    }
                  />
                ))}
              </GridSection>
            )}
          </div>
        ) : (
          <div className="p-5 max-sm:p-3">
            <DataTable
              data={links}
              columns={columns}
              getRowId={(link) => link.id}
              pageSize={10}
              ariaLabel="Short links"
              loading={list.isPending || list.isFetching}
              onRowClick={open}
              emptyState={
                filtered ? (
                  "No links match."
                ) : empty ? (
                  empty
                ) : (
                  <span className="grid justify-items-center gap-3">
                    Short links you can print, share and change later. Each has
                    a QR code, and counts what it brings in.
                    {!readOnly && (
                      <Button onClick={() => setCreating(true)}>
                        <Plus />
                        New link
                      </Button>
                    )}
                  </span>
                )
              }
            />
          </div>
        )}
        {list.data && links.length > 0 && (
          <p className="px-5 py-3 text-(--fr-text-muted)">
            Clicks, scans and revenue from the last 30 days. Revenue is what
            people paid within 30 days of following a link, less refunds.
          </p>
        )}
      </div>
      <NewLinkDialog
        open={creating}
        onOpenChange={setCreating}
        shortDomain={list.data?.shortDomain}
      />
      <ImportLinksDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
