/*
 * Admin → Store → Feeds (PRD 103, part A): the product feeds Meta fetches,
 * each at its own private address, with what's in, what's held back and
 * when Meta last fetched it; whether Meta's pixel, Conversions API and
 * catalogue are connected; and a new feed.
 */
import {
  type Feed,
  feedInputSchema,
  feedSchema,
  type MetaStatus,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Activity, Plus, Rss } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ListToolbar } from "../../admin/list";
import { CopyButton } from "../../affiliates/links";
import { StoreTabs, useReadOnly } from "../../store/admin/shared";
import { feedsOptions, refreshFeeds } from "../queries";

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
  const [name, setName] = useState("Meta catalogue");
  const parsed = feedInputSchema.shape.name.safeParse(name);
  const [attempted, setAttempted] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      post("/api/admin/store/feeds", feedSchema, { name: name.trim() }),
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
      <DialogContent className="w-[min(480px,calc(100%-32px))]">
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
              Every product on sale, one row per variant, at a private address.
              Digital products stay out until you opt them in. Choose what goes
              in once it's made.
            </DialogDescription>
          </div>
          <Field
            label="Name"
            htmlFor={id}
            hint="For you, and for Meta's links: utm_campaign takes it."
            error={attempted && !parsed.success ? "Give it a name" : null}
          >
            <Input
              id={id}
              autoFocus
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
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
        Put your products in Meta's catalogue
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        A feed lists every product for Facebook and Instagram ads and shops: one
        row per size and colour, kept up to date. Paste its address into
        Commerce Manager and Meta fetches it on a schedule.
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

function FeedRow({ feed }: { feed: Feed }) {
  return (
    <TableRow>
      <TableCell className="font-[550] text-foreground">
        <Link
          to="/admin/store/feeds/$feedId"
          params={{ feedId: feed.id }}
          className="hover:underline"
        >
          {feed.name}
        </Link>
        {feed.push && (
          <Badge variant="tint" className="ml-2">
            Sends changes
          </Badge>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">{feed.rows}</TableCell>
      <TableCell className="text-right tabular-nums">
        {feed.held ? <Badge variant="warning">{feed.held}</Badge> : feed.held}
      </TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums max-md:hidden">
        {feed.excluded}
      </TableCell>
      <TableCell className="text-muted-foreground max-md:hidden">
        {when(feed.lastFetchedAt)}
      </TableCell>
      <TableCell className="text-right">
        {!feed.urls.hidden && (
          <CopyButton
            text={feed.urls.xml}
            label="Copy address"
            variant="ghost"
          />
        )}
      </TableCell>
    </TableRow>
  );
}

export default function AdminFeedsPage() {
  const readOnly = useReadOnly();
  const query = useQuery(feedsOptions);
  const [making, setMaking] = useState(false);
  const data = query.data;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Store"
        total={data?.feeds.length || undefined}
        titleOnPhones={false}
      >
        <StoreTabs current="/admin/store/feeds" />
        <Button asChild variant="ghost" aria-label="Meta's events">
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
      <div className="min-h-0 flex-1 overflow-auto">
        {data && (
          <div className="grid gap-3 px-5 pt-4 empty:hidden">
            <MetaConnection status={data.meta} />
          </div>
        )}
        {query.isError ? (
          <div className="p-5">
            <QueryError error={query.error} retry={() => query.refetch()} />
          </div>
        ) : query.isPending ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : query.data.feeds.length === 0 ? (
          <EmptyState onNew={() => setMaking(true)} canMake={!readOnly} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Feed</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Held back</TableHead>
                <TableHead className="text-right max-md:hidden">
                  Left out
                </TableHead>
                <TableHead className="max-md:hidden">Meta fetched</TableHead>
                <TableHead className="w-32 text-right">
                  <span className="sr-only">Address</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.feeds.map((feed) => (
                <FeedRow key={feed.id} feed={feed} />
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {!readOnly && (
        <NewFeedDialog open={making} onClose={() => setMaking(false)} />
      )}
    </div>
  );
}
