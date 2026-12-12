/*
 * Admin → Store → Feeds (PRD 103, parts A and C1): the product feeds Meta,
 * Google Merchant Center, Pinterest and TikTok fetch, each at its own
 * private address, with what's in, what's held back and when it was last
 * fetched; whether Meta's pixel, Conversions API and catalogue are
 * connected; and a new feed for one of them.
 */
import {
  type Feed,
  type FeedDestination,
  feedInputSchema,
  feedSchema,
  type MetaStatus,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  RadioCards,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Activity, Plus, Rss } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ListToolbar } from "../../admin/list";
import { CopyButton } from "../../affiliates/links";
import { StoreTabs, useReadOnly } from "../../store/admin/shared";
import { feedsOptions, refreshFeeds } from "../queries";
import {
  defaultFeedName,
  destinationCopy,
  destinationOptions,
  mainUrl,
} from "./destinations";

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Never";

/** What Meta still needs, in words, with the server's variable names. */
export function MetaConnection({ status }: { status: MetaStatus }) {
  if (status.pixel && status.events && status.catalog) return null;
  return (
    <Alert
      tone="info"
      title={
        status.pixel || status.events || status.catalog
          ? "Meta is partly connected"
          : "Meta isn't connected yet"
      }
    >
      Feeds work by their address either way: paste one into Commerce Manager.
      The pixel, server events and sending changes to Meta's catalogue need{" "}
      {status.missing.join(", ")} set on the server. See{" "}
      <Link to="/admin/store/feeds/events" className="underline">
        Events
      </Link>{" "}
      for what each does.
    </Alert>
  );
}

function NewFeedDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const id = useId();
  const navigate = useNavigate();
  const [destination, setDestination] = useState<FeedDestination>("meta");
  // The name follows the platform until the admin types their own.
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? defaultFeedName[destination];
  const parsed = feedInputSchema.shape.name.safeParse(name);
  const [attempted, setAttempted] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      post("/api/admin/store/feeds", feedSchema, {
        name: name.trim(),
        destination,
      }),
    onSuccess: (feed) => {
      void refreshFeeds();
      toast.success(`Made ${feed.name}`);
      onClose();
      void navigate({
        to: "/admin/store/feeds/$feedId",
        params: { feedId: feed.id },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-32px)] w-[min(560px,calc(100%-32px))] overflow-y-auto">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (parsed.success) create.mutate();
          }}
        >
          <div className="grid gap-1 pr-8">
            <DialogTitle>New feed</DialogTitle>
            <DialogDescription>
              Every product on sale, one row per variant, at a private address,
              in the platform's own format and fields. Digital products stay out
              until you opt them in. Choose what goes in once it's made.
            </DialogDescription>
          </div>
          <div className="grid gap-2">
            <span id={`${id}-where`} className="font-[550] text-foreground">
              Where it goes
            </span>
            <RadioCards
              aria-labelledby={`${id}-where`}
              value={destination}
              onValueChange={(value) =>
                setDestination(value as FeedDestination)
              }
              options={destinationOptions}
            />
          </div>
          <Field
            label="Name"
            htmlFor={id}
            hint="For you, and for the links: utm_campaign takes it."
            error={attempted && !parsed.success ? "Give it a name" : null}
          >
            <Input
              id={id}
              value={name}
              maxLength={80}
              onChange={(event) => setTyped(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Make feed
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EmptyState({
  onNew,
  canMake,
}: {
  onNew: () => void;
  canMake: boolean;
}) {
  return (
    <div className="mx-auto grid max-w-[460px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <Rss className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Put your products on Meta, Google, Pinterest and TikTok
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        A feed lists every product for a platform's ads and shopping: one row
        per size and colour, kept up to date. Paste its address into the
        platform and it fetches it on a schedule.
      </p>
      {canMake && (
        <Button onClick={onNew}>
          <Plus />
          New feed
        </Button>
      )}
    </div>
  );
}

const feedCol = createDataTableColumnHelper<Feed>();

export default function AdminFeedsPage() {
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const query = useQuery(feedsOptions);
  const [making, setMaking] = useState(false);
  const data = query.data;

  const columns = useMemo(
    () => [
      feedCol.accessor("name", {
        header: "Feed",
        cell: ({ row }) => {
          const feed = row.original;
          return (
            <span className="flex flex-wrap items-center gap-2 font-[550] text-foreground">
              <Link
                to="/admin/store/feeds/$feedId"
                params={{ feedId: feed.id }}
                onClick={(event) => event.stopPropagation()}
                className="hover:underline"
              >
                {feed.name}
              </Link>
              <Badge variant="neutral">
                {destinationCopy[feed.destination].name}
              </Badge>
              {feed.push && <Badge variant="tint">Sends changes</Badge>}
            </span>
          );
        },
      }),
      feedCol.accessor("rows", {
        header: "Rows",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      feedCol.accessor("held", {
        header: "Held back",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue() ? (
              <Badge variant="warning">{info.getValue()}</Badge>
            ) : (
              info.getValue()
            )}
          </span>
        ),
      }),
      feedCol.accessor("excluded", {
        header: "Left out",
        cell: (info) => (
          <span className="block text-right text-muted-foreground tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      feedCol.accessor("lastFetchedAt", {
        header: "Last fetched",
        cell: (info) => (
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">
            {when(info.getValue())}
          </span>
        ),
      }),
      feedCol.display({
        id: "address",
        enableSorting: false,
        header: () => <span className="sr-only">Address</span>,
        cell: ({ row }) => {
          const feed = row.original;
          if (feed.urls.hidden) return null;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: stop copy click from opening feed page
            <div
              className="flex justify-end"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <CopyButton
                text={mainUrl(feed) ?? ""}
                label="Copy address"
                variant="ghost"
              />
            </div>
          );
        },
      }),
    ],
    [],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Store"
        total={data?.feeds.length || undefined}
        titleOnPhones={false}
      >
        <StoreTabs current="/admin/store/feeds" />
        <Button asChild variant="ghost" aria-label="Ad platforms' events">
          <Link to="/admin/store/feeds/events">
            <Activity />
            <span className="max-sm:hidden">Events</span>
          </Link>
        </Button>
        {!readOnly && (
          <Button onClick={() => setMaking(true)} aria-label="New feed">
            <Plus />
            <span className="max-sm:hidden">New feed</span>
          </Button>
        )}
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
        <div className="grid gap-4">
          {data && (
            <div className="grid gap-3 empty:hidden">
              <MetaConnection status={data.meta} />
            </div>
          )}
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : !query.isPending && (data?.feeds.length ?? 0) === 0 ? (
            <EmptyState onNew={() => setMaking(true)} canMake={!readOnly} />
          ) : (
            <DataTable
              data={data?.feeds ?? []}
              columns={columns}
              getRowId={(feed) => feed.id}
              ariaLabel="Product feeds"
              pageSize={10}
              hideFooterWhenSinglePage
              loading={query.isPending}
              searchPlaceholder="Search feeds…"
              searchLabel="Search feeds"
              globalFilterFn={(row, q) =>
                row.name.toLowerCase().includes(q) ||
                destinationCopy[row.destination].name.toLowerCase().includes(q)
              }
              onRowClick={(feed) =>
                void navigate({
                  to: "/admin/store/feeds/$feedId",
                  params: { feedId: feed.id },
                })
              }
            />
          )}
        </div>
      </div>
      {!readOnly && (
        <NewFeedDialog open={making} onClose={() => setMaking(false)} />
      )}
    </div>
  );
}
