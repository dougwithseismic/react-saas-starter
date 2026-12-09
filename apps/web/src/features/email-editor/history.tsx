/*
 * An email's history (PRD 146, part C), as a page's: a version for each
 * stretch of one person's saves, each publish, send and restore. A
 * version opens drawn as it would arrive, beside the email as it is now,
 * and Restore puts it back on the canvas, kept as a version of its own.
 * Nothing goes out from a restore: an account email's draft changes, and
 * a campaign stays unsent.
 */
import {
  type EmailVersionSummary,
  emailVersionListSchema,
  emailVersionRestoredSchema,
  emailVersionSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Segmented,
  SegmentedItem,
  Skeleton,
  Tooltip,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { History, Link2, RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { QueryError } from "../../components/query-state";
import { api, post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { ShareDialog } from "../admin/page-share";
import { adminKey } from "../admin/queries";
import { useVariantChrome } from "../editor/editor";

const emailApi = (key: string) =>
  `/api/admin/emails/${encodeURIComponent(key)}`;

const versionsOptions = (key: string) => ({
  queryKey: [...adminKey, "email-versions", key],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api(`${emailApi(key)}/versions`, emailVersionListSchema, signal),
});

const eventLabels: Record<EmailVersionSummary["event"], string> = {
  saved: "Edited",
  published: "Published",
  sent: "Sent",
  restored: "Restored",
};

/** A drawn email, shut: no scripts, links open nowhere. */
function Drawn({ html, title }: { html: string; title: string }) {
  return (
    <iframe
      title={title}
      srcDoc={html}
      sandbox=""
      className="h-full min-h-[420px] w-full rounded-md border border-(--fr-card-border) bg-white"
    />
  );
}

function VersionRow({
  version,
  chosen,
  onChoose,
}: {
  version: EmailVersionSummary;
  chosen: boolean;
  onChoose: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={chosen}
        onClick={onChoose}
        className="grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-(--fr-hover) focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-(--fr-selected)"
      >
        <span className="flex items-center gap-1.5">
          <span className="font-[550] text-foreground tabular-nums">
            {version.number}
          </span>
          <span className="truncate text-foreground">
            {eventLabels[version.event]}
          </span>
          {version.event !== "saved" && (
            <Badge variant="outline">{eventLabels[version.event]}</Badge>
          )}
        </span>
        <span className="truncate text-(--fr-text-muted)">
          {version.author?.name ?? "Someone"}, {relativeTime(version.createdAt)}
        </span>
        {version.summary && (
          <span className="line-clamp-2 text-(--fr-text-muted)">
            {version.summary}
          </span>
        )}
      </button>
    </li>
  );
}

function HistoryBody({
  emailKey,
  readOnly,
  now,
  flush,
  onRestored,
}: {
  emailKey: string;
  readOnly: boolean;
  /** The email as it is now, drawn: beside a version to compare. */
  now?: () => Promise<string>;
  /** Saves what's waiting first, so the restore isn't saved over. */
  flush: () => Promise<void>;
  onRestored: () => Promise<void>;
}) {
  const id = useId();
  const list = useQuery(versionsOptions(emailKey));
  const [chosen, setChosen] = useState<string | null>(null);
  const [side, setSide] = useState<"version" | "compare">("version");
  const versionId = chosen ?? list.data?.versions[0]?.id ?? null;
  const version = useQuery({
    queryKey: [...adminKey, "email-versions", emailKey, versionId],
    queryFn: ({ signal }) =>
      api(
        `${emailApi(emailKey)}/versions/${encodeURIComponent(versionId ?? "")}`,
        emailVersionSchema,
        signal,
      ),
    enabled: !!versionId,
  });
  const current = useQuery({
    queryKey: [...adminKey, "email-now", emailKey],
    queryFn: () => (now as NonNullable<typeof now>)(),
    enabled: side === "compare" && !!now,
    staleTime: 0,
  });
  const restore = useMutation({
    mutationFn: async (versionId: string) => {
      await flush();
      return post(
        `${emailApi(emailKey)}/versions/${encodeURIComponent(versionId)}/restore`,
        emailVersionRestoredSchema,
        {},
      );
    },
    onSuccess: async () => {
      await onRestored();
      void list.refetch();
      toast.success("Restored. It's on the canvas, and kept as a version.");
    },
    onError: (error) => toast.error(error.message),
  });
  const versions = list.data?.versions ?? [];
  const open = version.data;
  return (
    <div className="grid h-full min-h-0 gap-3 md:grid-cols-[220px_1fr]">
      <section
        aria-labelledby={`${id}-list`}
        className="grid min-h-0 content-start gap-1"
      >
        <h3 id={`${id}-list`} className="sr-only">
          Versions
        </h3>
        {list.isPending ? (
          <Skeleton className="h-24" />
        ) : list.isError ? (
          <QueryError error={list.error} retry={() => list.refetch()} />
        ) : versions.length === 0 ? (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            No versions yet. One is kept as you edit, and each time it's
            published or sent.
          </p>
        ) : (
          <ul
            aria-label="Versions"
            className="m-0 grid max-h-[min(60vh,520px)] list-none gap-0.5 overflow-y-auto p-0 max-md:max-h-40"
          >
            {versions.map((each) => (
              <VersionRow
                key={each.id}
                version={each}
                chosen={each.id === versionId}
                onChoose={() => setChosen(each.id)}
              />
            ))}
          </ul>
        )}
      </section>
      <section className="grid min-h-0 grid-rows-[auto_1fr] gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {now ? (
            <Segmented
              type="single"
              aria-label="Show"
              className="w-auto"
              value={side}
              onValueChange={(next) => {
                if (next) setSide(next as typeof side);
              }}
            >
              <SegmentedItem value="version">This version</SegmentedItem>
              <SegmentedItem value="compare">Beside now</SegmentedItem>
            </Segmented>
          ) : (
            <span />
          )}
          {!readOnly && open && (
            <Tooltip
              content={
                open.snapshot.design
                  ? "Puts this version on the canvas. Nothing is sent."
                  : "Written in words, before it was built on the canvas: it can't be restored here."
              }
            >
              <span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!open.snapshot.design || restore.isPending}
                  loading={restore.isPending}
                  onClick={() => restore.mutate(open.id)}
                >
                  <RotateCcw />
                  Restore version {open.number}
                </Button>
              </span>
            </Tooltip>
          )}
        </div>
        {!versionId ? null : version.isPending ? (
          <Skeleton className="h-[420px]" />
        ) : version.isError ? (
          <QueryError error={version.error} retry={() => version.refetch()} />
        ) : open ? (
          <div
            className={
              side === "compare"
                ? "grid min-h-0 gap-2 md:grid-cols-2"
                : "grid min-h-0"
            }
          >
            <figure className="m-0 grid min-h-0 grid-rows-[auto_1fr] gap-1">
              <figcaption className="truncate text-(--fr-text-muted)">
                Version {open.number}: {open.snapshot.subject || "No subject"}
              </figcaption>
              <Drawn html={open.html} title={`Version ${open.number}`} />
            </figure>
            {side === "compare" && (
              <figure className="m-0 grid min-h-0 grid-rows-[auto_1fr] gap-1">
                <figcaption className="text-(--fr-text-muted)">Now</figcaption>
                {current.data ? (
                  <Drawn html={current.data} title="Now" />
                ) : current.isError ? (
                  <QueryError
                    error={current.error}
                    retry={() => current.refetch()}
                  />
                ) : (
                  <Skeleton className="h-[420px]" />
                )}
              </figure>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}

/** The top bar's History and Share, for an email kept under `emailKey`. */
export function EmailHistoryActions({
  emailKey,
  readOnly,
  canShare,
  now,
}: {
  emailKey: string;
  readOnly: boolean;
  canShare: boolean;
  now?: () => Promise<string>;
}) {
  const chrome = useVariantChrome();
  const [history, setHistory] = useState(false);
  const [share, setShare] = useState(false);
  return (
    <>
      <Dialog open={history} onOpenChange={setHistory}>
        {/* The dialog's trigger, so closing it hands the focus back. */}
        <Tooltip content="Versions of this email: compare and restore">
          <DialogTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="History"
              className="max-md:hidden"
            >
              <History />
            </Button>
          </DialogTrigger>
        </Tooltip>
        <DialogContent className="grid h-[min(760px,calc(100dvh-32px))] w-[min(1080px,calc(100%-32px))] max-w-none grid-rows-[auto_1fr] gap-3">
          <div className="grid gap-1 pr-6">
            <DialogTitle>History</DialogTitle>
            <DialogDescription>
              A version is kept for each stretch of edits, and each time it's
              published or sent.
            </DialogDescription>
          </div>
          {history && (
            <HistoryBody
              emailKey={emailKey}
              readOnly={readOnly}
              now={
                now
                  ? async () => {
                      await chrome.save();
                      return now();
                    }
                  : undefined
              }
              flush={() => chrome.save()}
              onRestored={async () => {
                await chrome.reload();
                setHistory(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      {canShare && (
        <Tooltip content="Share a link to this email, to see it signed out">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Share"
            className="max-md:hidden"
            onClick={() => setShare(true)}
          >
            <Link2 />
          </Button>
        </Tooltip>
      )}
      {canShare && (
        <ShareDialog
          pageId={emailKey}
          open={share}
          onOpenChange={setShare}
          readOnly={readOnly}
          beforeCreate={() => chrome.save()}
        />
      )}
    </>
  );
}
