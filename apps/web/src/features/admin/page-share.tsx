/*
 * Preview links (PRD 81, part B): a link that shows a page's draft to anyone
 * who has it, signed out, until it expires or is revoked. The full link is
 * shown once, as it's made; only its hash is kept. Made from the editor's
 * publish menu and from Admin → Pages.
 */
import {
  type PagePreviewLink,
  type PagePreviewLinkCreated,
  type PreviewExpiryDays,
  pagePreviewLinkCreatedSchema,
  previewExpiryCopy,
  previewLinkLimits,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CopyField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  PanelSection,
  Segmented,
  SegmentedItem,
  Skeleton,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Link2 } from "lucide-react";
import { useId, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { siteOrigin } from "../../lib/ssr";
import { relativeTime } from "../account/shared";
import { previewLinksOptions, previewLinksPath } from "./queries";

const expiryLabels: Record<PreviewExpiryDays, string> = {
  1: "1 day",
  7: "7 days",
  30: "30 days",
};

/** A page's preview links, and making and revoking them. */
function usePreviewLinks(pageId: string) {
  const queryClient = useQueryClient();
  const options = previewLinksOptions(pageId);
  const query = useQuery(options);
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: options.queryKey });
  const create = useMutation({
    mutationFn: (expiresInDays: PreviewExpiryDays) =>
      post(previewLinksPath(pageId), pagePreviewLinkCreatedSchema, {
        expiresInDays,
      }),
    onSuccess: (made) => {
      queryClient.setQueryData(
        options.queryKey,
        (current) =>
          current && { ...current, links: [made.link, ...current.links] },
      );
      refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (linkId: string) =>
      remove(`${previewLinksPath(pageId)}/${encodeURIComponent(linkId)}`),
    onSuccess: (_, linkId) => {
      queryClient.setQueryData(
        options.queryKey,
        (current) =>
          current && {
            ...current,
            links: current.links.filter((link) => link.id !== linkId),
          },
      );
      refresh();
    },
  });
  return { query, create, revoke };
}

function LinkRow({
  link,
  fresh,
  readOnly,
  revoking,
  onRevoke,
}: {
  link: PagePreviewLink;
  fresh: boolean;
  readOnly: boolean;
  revoking: boolean;
  onRevoke: () => void;
}) {
  return (
    <li className="flex min-h-10 items-center gap-2.5 rounded-md py-1 pr-1 pl-1.5">
      <Link2 aria-hidden className="size-3 shrink-0 text-(--fr-text-muted)" />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-[550] text-foreground">
            {previewExpiryCopy(link.expiresAt)}
          </span>
          {fresh && <Badge variant="tint">New</Badge>}
        </span>
        <span className="truncate text-(--fr-text-muted)">
          {link.createdBy?.name ?? "A former admin"},{" "}
          {relativeTime(link.createdAt)}
        </span>
      </span>
      {!readOnly && (
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          loading={revoking}
          aria-label={`Revoke the link that ${previewExpiryCopy(link.expiresAt).toLowerCase()}`}
          onClick={onRevoke}
        >
          Revoke
        </Button>
      )}
    </li>
  );
}

function ShareBody({
  pageId,
  readOnly,
  beforeCreate,
}: {
  pageId: string;
  readOnly: boolean;
  beforeCreate?: () => Promise<void>;
}) {
  const id = useId();
  const { query, create, revoke } = usePreviewLinks(pageId);
  const [days, setDays] = useState<PreviewExpiryDays>(
    previewLinkLimits.defaultDays as PreviewExpiryDays,
  );
  const [made, setMade] = useState<PagePreviewLinkCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const links = query.data?.links ?? [];
  const limit = query.data?.limit ?? previewLinkLimits.livePerPage;
  const full = links.length >= limit;
  const url = made ? `${siteOrigin()}${made.path}` : "";
  async function make() {
    try {
      await beforeCreate?.();
    } catch {
      /* The link shows the draft as saved when it's opened. */
    }
    create.mutate(days, {
      onSuccess: async (result) => {
        setMade(result);
        setCopied(false);
        try {
          await navigator.clipboard.writeText(`${siteOrigin()}${result.path}`);
          setCopied(true);
          toast.success("Link copied");
        } catch {
          /* The copy button is there. */
        }
      },
    });
  }
  return (
    <div className="grid gap-4">
      <div className="grid gap-1 pr-6">
        <DialogTitle>Share a preview</DialogTitle>
        <DialogDescription>
          Anyone with the link sees this page's draft, as it is when they open
          it, without signing in. Search engines never list it.
        </DialogDescription>
      </div>
      {!readOnly && (
        <div className="grid gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span id={`${id}-days`} className="text-label">
              Link lasts
            </span>
            <Segmented
              type="single"
              aria-labelledby={`${id}-days`}
              className="w-auto flex-1"
              value={String(days)}
              onValueChange={(next) => {
                if (next) setDays(Number(next) as PreviewExpiryDays);
              }}
            >
              {previewLinkLimits.expiryDays.map((value) => (
                <SegmentedItem key={value} value={String(value)}>
                  {expiryLabels[value]}
                </SegmentedItem>
              ))}
            </Segmented>
            <Button
              loading={create.isPending}
              disabled={full || query.isPending}
              onClick={() => void make()}
            >
              <Link2 />
              Create link
            </Button>
          </div>
          {full && (
            <p className="text-(--fr-text-muted) leading-[1.6]">
              {limit} links are live, the most a page can have. Revoke one to
              make another.
            </p>
          )}
          {create.error && (
            <p role="alert" className="text-destructive leading-[1.6]">
              {create.error.message}
            </p>
          )}
          {made && (
            <div
              className="grid gap-2 rounded-lg border border-(--fr-card-border) bg-panel p-2.5"
              aria-live="polite"
            >
              <CopyField value={url} aria-label="Preview link" autoFocus />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-(--fr-text-muted) leading-[1.5]">
                  {copied ? "Copied. " : ""}It's shown only now, so copy it
                  before you close this.
                </p>
                <Button asChild variant="secondary" size="sm">
                  <a href={made.path} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    Open
                  </a>
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <section aria-labelledby={`${id}-live`} className="grid gap-1">
        <div className="flex items-center justify-between gap-2">
          <h3
            id={`${id}-live`}
            className="m-0 font-[550] text-[12px] text-foreground"
          >
            Live links
          </h3>
          {links.length > 0 && (
            <span className="text-(--fr-text-muted) tabular-nums">
              {links.length} of {limit}
            </span>
          )}
        </div>
        {query.isPending ? (
          <Skeleton className="h-10" />
        ) : query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : links.length === 0 ? (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            {readOnly
              ? "No live links."
              : "No live links yet. Make one to show the draft to someone without an account."}
          </p>
        ) : (
          <ul
            aria-label="Live preview links"
            className="m-0 -mx-1.5 grid max-h-64 list-none overflow-y-auto p-0"
          >
            {links.map((link) => (
              <LinkRow
                key={link.id}
                link={link}
                fresh={link.id === made?.link.id}
                readOnly={readOnly}
                revoking={revoke.isPending && revoke.variables === link.id}
                onRevoke={() =>
                  revoke.mutate(link.id, {
                    onSuccess: () => {
                      if (link.id === made?.link.id) setMade(null);
                      toast.success("Link revoked. It no longer opens.");
                    },
                  })
                }
              />
            ))}
          </ul>
        )}
        {revoke.error && (
          <p role="alert" className="text-destructive leading-[1.6]">
            {revoke.error.message}
          </p>
        )}
      </section>
    </div>
  );
}

/** Makes, copies, lists and revokes a page's preview links. */
export function ShareDialog({
  pageId,
  open,
  onOpenChange,
  readOnly = false,
  beforeCreate,
}: {
  pageId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readOnly?: boolean;
  /** Saves the draft first, from the editor. */
  beforeCreate?: () => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(460px,calc(100%-32px))]">
        <ShareBody
          pageId={pageId}
          readOnly={readOnly}
          beforeCreate={beforeCreate}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Admin → Pages: the page's live preview links, in the inspector. */
export function PreviewLinksSection({
  pageId,
  readOnly,
}: {
  pageId: string;
  readOnly: boolean;
}) {
  const query = useQuery(previewLinksOptions(pageId));
  const [sharing, setSharing] = useState(false);
  const links = query.data?.links ?? [];
  return (
    <PanelSection title="Preview links">
      <div className="grid gap-1 pl-1">
        {query.isPending ? (
          <Skeleton className="mx-1.5 h-10" />
        ) : query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : links.length === 0 ? (
          <p className="px-1.5 text-(--fr-text-muted) leading-[1.6]">
            {readOnly
              ? "No live links."
              : "Show the draft to someone without an account, with a link that expires."}
          </p>
        ) : (
          <ul
            aria-label="Live preview links"
            className="m-0 grid list-none p-0"
          >
            {links.slice(0, 3).map((link) => (
              <li
                key={link.id}
                className="flex items-center gap-2 px-1.5 py-1.5"
              >
                <Link2
                  aria-hidden
                  className="size-3 shrink-0 text-(--fr-text-muted)"
                />
                <span className="truncate text-foreground">
                  {previewExpiryCopy(link.expiresAt)}
                </span>
                <span className="ml-auto shrink-0 truncate text-(--fr-text-muted)">
                  {link.createdBy?.name ?? "A former admin"}
                </span>
              </li>
            ))}
            {links.length > 3 && (
              <li className="px-1.5 py-1 text-(--fr-text-muted)">
                and {links.length - 3} more
              </li>
            )}
          </ul>
        )}
        {(!readOnly || links.length > 0) && (
          <div className="pt-1 pl-1.5">
            <Button variant="secondary" onClick={() => setSharing(true)}>
              <Link2 />
              {readOnly ? "See links" : "Share preview"}
            </Button>
          </div>
        )}
      </div>
      <ShareDialog
        pageId={pageId}
        open={sharing}
        onOpenChange={setSharing}
        readOnly={readOnly}
      />
    </PanelSection>
  );
}
