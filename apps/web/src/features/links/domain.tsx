/*
 * Admin → Links → Short domain (PRD 148, part C): the site's own domain for
 * short links, like go.example.com. Saving it adds it at the host (Railway's
 * API when the server has a token) and shows the DNS record to add; "Check
 * again" asks the domain whether it reaches this site. Links and QR codes
 * use it once it's live. Viewers see it and can't change it.
 */
import {
  type ShortDomainStatus,
  setShortDomainSchema,
  shortDomainStatusSchema,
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
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { useId, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { refreshLinks, shortDomainOptions } from "./queries";
import { CopyIcon, useReadOnly } from "./shared";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The toolbar's way in: the domain and whether it's live, or an offer. */
export function ShortDomainButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const status = useQuery(shortDomainOptions);
  const domain = status.data?.domain;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-short-domain={domain?.state ?? "none"}
        className={className}
        onClick={() => setOpen(true)}
      >
        <Globe />
        {domain ? (
          <>
            <span className="max-w-48 truncate font-mono">{domain.host}</span>
            <Badge variant={domain.state === "live" ? "success" : "warning"}>
              {domain.state === "live" ? "Live" : "Waiting"}
            </Badge>
          </>
        ) : (
          "Short domain"
        )}
      </Button>
      <ShortDomainDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

export function ShortDomainDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const readOnly = useReadOnly();
  const id = useId();
  const status = useQuery({ ...shortDomainOptions, enabled: open });
  const [changing, setChanging] = useState(false);
  const [host, setHost] = useState("");
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState(false);
  const data = status.data;
  const domain = data?.domain ?? null;
  const editing = !domain || changing;

  const settled = (next: ShortDomainStatus) => {
    queryClient.setQueryData(shortDomainOptions.queryKey, next);
    void refreshLinks();
  };
  const save = useMutation({
    mutationFn: (value: string) =>
      post(
        "/api/admin/links/domain",
        shortDomainStatusSchema,
        { host: value },
        "PUT",
      ),
    onSuccess: (next) => {
      settled(next);
      setChanging(false);
      setHost("");
      toast.success(
        next.domain?.state === "live"
          ? `${next.domain.host} is live`
          : "Saved. Add the record below, then check again.",
      );
    },
    onError: (failure) => setError(failure.message),
  });
  const check = useMutation({
    mutationFn: () =>
      post("/api/admin/links/domain/check", shortDomainStatusSchema),
    onSuccess: (next) => {
      settled(next);
      if (next.domain?.state === "live")
        toast.success(`${next.domain.host} is live`);
    },
    onError: (failure) => toast.error(failure.message),
  });
  const drop = useMutation({
    mutationFn: () =>
      remove("/api/admin/links/domain", shortDomainStatusSchema),
    onSuccess: (next) => {
      settled(next);
      setRemoving(false);
      toast.success("Links use /go/ on this site again");
    },
    onError: (failure) => toast.error(failure.message),
  });

  const submit = () => {
    const parsed = setShortDomainSchema.safeParse({ host });
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message ?? "Check the domain");
    setError(undefined);
    save.mutate(parsed.data.host);
  };
  const example = `go.${(data?.siteHost ?? "example.com").replace(/^www\./, "")}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setChanging(false);
          setRemoving(false);
          setError(undefined);
          setHost("");
        }
      }}
    >
      <DialogContent className="max-w-xl" data-short-domain-dialog="">
        <DialogTitle>Short domain</DialogTitle>
        <DialogDescription>
          Your own domain for short links, like {example}. Once it's live, new
          links, copies and QR codes use it. Addresses with /go/ on this site
          keep working, so codes already printed still open.
        </DialogDescription>
        {status.isError ? (
          <QueryError error={status.error} retry={() => status.refetch()} />
        ) : !data ? (
          <p className="text-(--fr-text-muted)">Loading…</p>
        ) : editing ? (
          readOnly ? (
            <p>No short domain yet. An admin can add one.</p>
          ) : (
            <form
              id={`${id}-form`}
              noValidate
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              <Field
                label="Domain"
                htmlFor={`${id}-host`}
                hint="A subdomain you don't use for anything else. You'll add one DNS record for it."
                error={error}
              >
                <Input
                  id={`${id}-host`}
                  value={host}
                  placeholder={example}
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={error ? true : undefined}
                  onChange={(event) => {
                    setHost(event.target.value);
                    setError(undefined);
                  }}
                />
              </Field>
            </form>
          )
        ) : (
          <div className="grid gap-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-md bg-(--fr-input) px-3 py-2.5">
              <span className="min-w-0 truncate font-[550] font-mono text-[13px] text-foreground">
                {domain.host}
              </span>
              <Badge variant={domain.state === "live" ? "success" : "warning"}>
                {domain.state === "live" ? "Live" : "Waiting for DNS"}
              </Badge>
              {domain.checkedAt && (
                <span className="ml-auto text-(--fr-text-muted) text-xs">
                  Checked {when(domain.checkedAt)}
                </span>
              )}
            </div>
            {domain.state === "live" ? (
              <Alert tone="success" title="Live">
                https://{domain.host}/&lt;key&gt; opens each link
                {domain.liveAt ? `, since ${when(domain.liveAt)}` : ""}. Keep
                the record below in place: if it goes, codes printed with this
                domain stop opening.
              </Alert>
            ) : (
              <Alert tone="warning" title="Not live yet">
                {domain.reason ??
                  "Add the record below. DNS can take a few minutes, sometimes hours, to reach everyone."}{" "}
                Links keep using /go/ on this site until it is.
              </Alert>
            )}
            <div className="grid gap-2">
              <p className="font-[550] text-foreground">
                {data.host === "railway"
                  ? "Add this record at your domain's DNS provider. This site has added the domain to its web service on Railway for you."
                  : "Add the domain to the site's web service at your host (on Railway: the web service, Settings, Networking, Custom domain), then add this record at your domain's DNS provider. If the host shows a different record, use the host's."}
              </p>
              <ul
                className="m-0 grid list-none gap-2 p-0"
                aria-label="DNS records"
              >
                {domain.records.map((record) => (
                  <li
                    key={`${record.type}-${record.name}-${record.value}`}
                    data-dns-record={record.type}
                    className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-[10px] border border-(--fr-card-border) p-2.5 text-xs"
                  >
                    <span className="text-(--fr-text-muted)">Type</span>
                    <span className="font-mono">{record.type}</span>
                    <span className="text-(--fr-text-muted)">Name</span>
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="truncate font-mono">{record.name}</span>
                      <CopyIcon
                        text={record.name}
                        label="Copy the name"
                        className="size-5"
                      />
                    </span>
                    <span className="text-(--fr-text-muted)">Value</span>
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="truncate font-mono">{record.value}</span>
                      <CopyIcon
                        text={record.value}
                        label="Copy the value"
                        className="size-5"
                      />
                    </span>
                    <span className="text-(--fr-text-muted)">Found</span>
                    <span>
                      {record.state === "ok"
                        ? "Yes"
                        : record.state === "waiting"
                          ? "Not yet"
                          : "Can't tell yet: check again once it's added"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {removing && (
              <Alert tone="danger" title="Stop using it?">
                Links and QR codes go back to /go/ on this site. Codes already
                printed with {domain.host} stop opening once its DNS record
                goes.
              </Alert>
            )}
          </div>
        )}
        <DialogFooter>
          {readOnly || !data ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : editing ? (
            <>
              <Button
                variant="ghost"
                onClick={() =>
                  domain ? setChanging(false) : onOpenChange(false)
                }
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form={`${id}-form`}
                loading={save.isPending}
              >
                Save
              </Button>
            </>
          ) : removing ? (
            <>
              <Button variant="ghost" onClick={() => setRemoving(false)}>
                Keep it
              </Button>
              <Button
                variant="danger-solid"
                loading={drop.isPending}
                onClick={() => drop.mutate()}
              >
                Stop using it
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setRemoving(true)}>
                Remove
              </Button>
              <Button variant="secondary" onClick={() => setChanging(true)}>
                Change
              </Button>
              <Button loading={check.isPending} onClick={() => check.mutate()}>
                Check again
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
