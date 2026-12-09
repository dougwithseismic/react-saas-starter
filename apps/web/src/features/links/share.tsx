/*
 * The Share button (PRD 148, part B): on a page or post's editor and a
 * product, course or event's admin screen. One click makes (or reuses) a
 * short link for the thing, with its slug as the key and campaign tag, and
 * shows its QR code with Copy and Download. The link follows the thing: a
 * new address later keeps it working. A viewer sees the link if there is
 * one and makes nothing.
 */
import {
  type LinkPin,
  type LinkSubjectKind,
  linkDetailSchema,
  linkSubjectLabels,
  shareLinkSchema,
} from "@repo/contracts";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Spinner,
  toast,
} from "@repo/ui";
import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Check,
  Copy,
  Download,
  Printer,
  Settings2,
  Share,
  Share2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, post } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { qrFile, refreshLinks } from "./queries";
import { shortText, useReadOnly } from "./shared";
import { VariantSelect } from "./variant";

/**
 * The thing and its short link, if it has one. Outside the links' key, so
 * refreshing them doesn't read it again mid-open.
 */
const shareOptions = (kind: LinkSubjectKind, id: string) =>
  queryOptions({
    queryKey: ["admin", "link-share", kind, id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/links/share?kind=${kind}&id=${encodeURIComponent(id)}`,
        shareLinkSchema,
        signal,
      ),
    staleTime: 30_000,
    retry: false,
  });

/** The short link, copied with one click. */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      onClick={() =>
        void navigator.clipboard
          ?.writeText(url)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => toast.error("Couldn't copy. Select the link instead."))
      }
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

/** A link's QR code as an SVG, a PNG and a printable sheet. */
export function QrDownloads({ linkId }: { linkId: string }) {
  return (
    <>
      <Button asChild variant="ghost" size="sm">
        <a href={qrFile(linkId, "qr.svg", { download: 1 })} download>
          <Download />
          SVG
        </a>
      </Button>
      <Button asChild variant="ghost" size="sm">
        <a href={qrFile(linkId, "qr.png", { size: 1024 })} download>
          <Download />
          PNG
        </a>
      </Button>
      <Button asChild variant="ghost" size="sm">
        <a href={qrFile(linkId, "qr.pdf", { paper: "a5" })} download>
          <Printer />
          Print sheet
        </a>
      </Button>
    </>
  );
}

function ShareBody({
  kind,
  id,
  readOnly,
}: {
  kind: LinkSubjectKind;
  id: string;
  readOnly: boolean;
}) {
  const options = shareOptions(kind, id);
  const shared = useQuery(options);
  // An admin's first open makes the link, once; later opens find it.
  const make = useMutation({
    mutationFn: () =>
      post("/api/admin/links/share", shareLinkSchema, { kind, id }),
    onSuccess: (made) => {
      queryClient.setQueryData(options.queryKey, made);
      void refreshLinks();
    },
  });
  const { mutate } = make;
  // Which variant of the page's test the link opens (PRD 149), saved at once.
  const pin = useMutation({
    mutationFn: ({
      linkId,
      value,
    }: {
      linkId: string;
      value: LinkPin | null;
    }) =>
      post(
        `/api/admin/links/${encodeURIComponent(linkId)}`,
        linkDetailSchema,
        { pin: value },
        "PATCH",
      ),
    onSuccess: (next) => {
      queryClient.setQueryData(options.queryKey, (current) =>
        current ? { ...current, link: next.link } : current,
      );
      void refreshLinks();
      toast.success(
        next.link.pin
          ? `It opens variant ${next.link.pin.variantKey.toUpperCase()} now`
          : "It opens whatever the test shows",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const asked = useRef(false);
  const missing = shared.data !== undefined && shared.data.link === null;
  useEffect(() => {
    if (readOnly || !missing || asked.current) return;
    asked.current = true;
    mutate();
  }, [readOnly, missing, mutate]);
  const noun = linkSubjectLabels[kind];
  if (make.isError)
    return (
      <Alert tone="danger" title="Couldn't make its link">
        {make.error.message}
      </Alert>
    );
  if (shared.isPending || (missing && !readOnly))
    return (
      <div className="grid h-40 place-items-center">
        <Spinner />
      </div>
    );
  if (shared.isError)
    return (
      <Alert tone="danger" title="Couldn't share it">
        {shared.error.message}
      </Alert>
    );
  const { link, subject } = shared.data;
  if (!link)
    return (
      <p className="text-muted-foreground">
        No short link for this {noun} yet. An admin makes one with Share.
      </p>
    );
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-start gap-4 max-sm:grid-cols-1">
      <a
        href={qrFile(link.id, "qr.svg")}
        target="_blank"
        rel="noreferrer"
        className="block rounded-md border border-border bg-white p-2 max-sm:mx-auto max-sm:w-40"
        aria-label="Open the QR code"
      >
        <img
          src={qrFile(link.id, "qr.svg")}
          alt={`QR code for ${shortText(link.url)}`}
          width={136}
          height={136}
          className="block size-full"
        />
      </a>
      <div className="grid min-w-0 gap-3">
        <div className="grid gap-1">
          <span
            data-share-url=""
            className="min-w-0 break-all rounded-md bg-(--fr-input) px-2.5 py-2 font-[550] font-mono text-[13px] text-foreground"
          >
            {shortText(link.url)}
          </span>
          <span className="text-(--fr-text-muted)">
            Goes to {subject.path ?? link.destination}
            {link.follows
              ? `. If the ${noun}'s address changes, the link follows it.`
              : "."}
          </span>
        </div>
        <VariantSelect
          label="Opens"
          destination={link.destination}
          pin={link.pin}
          problem={link.pinProblem}
          disabled={readOnly || pin.isPending}
          onChange={(value) => pin.mutate({ linkId: link.id, value })}
        />
        <div className="flex flex-wrap gap-2">
          <CopyLink url={link.url} />
          {canShare && (
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void navigator
                  .share({ title: subject.title, url: link.url })
                  .catch(() => undefined)
              }
            >
              <Share />
              Share…
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <QrDownloads linkId={link.id} />
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/links/$linkId" params={{ linkId: link.id }}>
              <Settings2 />
              {readOnly ? "Open link" : "Edit link"}
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Share: a short link and QR code for this page, post, product, course or
 * event, made on the first click. Its label hides on narrow screens;
 * `className` lets a crowded header hide it there too.
 */
export function ShareButton({
  kind,
  id,
  title,
  disabled,
  className,
}: {
  kind: LinkSubjectKind;
  id: string;
  title: string;
  disabled?: boolean;
  className?: string;
}) {
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const noun = linkSubjectLabels[kind];
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={className}
        disabled={disabled}
        aria-label="Share"
        title={`A short link and QR code for this ${noun}`}
        data-share-button=""
        onClick={() => setOpen(true)}
      >
        <Share2 />
        <span className="max-sm:hidden">Share</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[34rem]">
          <div className="grid gap-1 pr-8">
            <DialogTitle className="truncate">Share {title}</DialogTitle>
            <DialogDescription>
              A short link on your own domain and its QR code. Scans and clicks
              are counted apart, with what they led to.
            </DialogDescription>
          </div>
          {open && <ShareBody kind={kind} id={id} readOnly={readOnly} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
