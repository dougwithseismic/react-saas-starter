/*
 * Admin → Audience (PRD 35): who signed up, who wrote in and who asked for a
 * download. Thirty-day figures on top, then one tab per list with its
 * filters, a CSV export and an inspector for the selected row. Tab, filters,
 * page and selection live in the URL.
 */
import {
  type AudienceOverview,
  type Download,
  downloadDetailSchema,
  downloadInputSchema,
  downloadSchema,
  type Enquiry,
  enquirySchema,
  type Subscriber,
  subscriberStatuses,
  subscriberStatusLabels,
  templateDownload,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  EmptyState,
  Feedback,
  Field,
  Input,
  PanelSection,
  Segmented,
  SegmentedItem,
  Sparkline,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ChevronDown,
  Copy,
  Download as DownloadIcon,
  ExternalLink,
  FileDown,
  Plus,
  Reply,
} from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { ExportLink } from "../admin/export-link";
import {
  EmptyRow,
  Fact,
  Inspector,
  ListToolbar,
  Pager,
  SelectableRow,
  Tile,
} from "../admin/list";
import { formatDate } from "../billing/copy";
import { count, percent, shortDay } from "../experiments/queries";
import {
  audienceKey,
  audienceOverviewOptions,
  audiencePath,
  downloadOptions,
  downloadsOptions,
  enquiriesOptions,
  enquiryOptions,
  subscribersOptions,
} from "./queries";
import type { AudienceSearch, AudienceTab } from "./search";

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const formatWhen = (value: string | null) =>
  value ? when.format(new Date(value)) : "—";

function copy(text: string, what: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast.success(`${what} copied`),
    () => toast.error(`Couldn't copy the ${what.toLowerCase()}`),
  );
}

/* ------------------------------------------------------------------ */
/* Figures */

function EmailWarning({ email }: { email: AudienceOverview["email"] }) {
  const missing = [
    !email.confirmation && {
      what: "Signups can't be confirmed",
      env: "LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID",
    },
    !email.download && {
      what: "Download links aren't emailed",
      env: "LOOPS_DOWNLOAD_TEMPLATE_ID",
    },
    !email.enquiry && {
      what: "Enquiries are stored but not emailed to you",
      env: "LOOPS_ENQUIRY_TEMPLATE_ID",
    },
    !email.paywallLink && {
      what: "Paywalls can't email a confirmed address the link that opens another browser",
      env: "LOOPS_PAYWALL_LINK_TEMPLATE_ID",
    },
  ].filter(Boolean) as { what: string; env: string }[];
  if (missing.length === 0) return null;
  return (
    <Alert
      tone="warning"
      title="Email isn't fully set up"
      className="mx-5 mt-5"
    >
      <ul className="grid gap-0.5">
        {missing.map((item) => (
          <li key={item.env}>
            {item.what}: set <code>LOOPS_API_KEY</code> and{" "}
            <code>{item.env}</code> on the server.
          </li>
        ))}
      </ul>
      <p className="mt-1">
        In development the links are written to the server log instead, so you
        can still test every flow.
      </p>
    </Alert>
  );
}

function Figures({ data }: { data: AudienceOverview }) {
  const { totals, daily } = data;
  const labels = daily.map((item) => shortDay(item.day));
  const sum = (key: "confirmed" | "enquiries" | "downloads") =>
    daily.reduce((total, item) => total + item[key], 0);
  return (
    <div className="grid grid-cols-3 gap-2.5 px-5 pt-5 max-lg:grid-cols-1">
      <Tile
        label="Subscribers"
        value={count(totals.confirmed)}
        hint={`${count(totals.pending)} waiting to confirm · ${count(totals.unsubscribed)} unsubscribed`}
      >
        <Sparkline
          label="Confirmed each day"
          values={daily.map((item) => item.confirmed)}
          labels={labels}
          index={0}
        />
        <span className="mt-1 block text-(--fr-text-muted)">
          {count(sum("confirmed"))} confirmed in 30 days
        </span>
      </Tile>
      <Tile
        label="Enquiries"
        value={count(totals.enquiries)}
        hint={
          totals.newEnquiries
            ? `${count(totals.newEnquiries)} waiting for a reply`
            : "All handled"
        }
      >
        <Sparkline
          label="Enquiries each day"
          values={daily.map((item) => item.enquiries)}
          labels={labels}
          index={1}
        />
        <span className="mt-1 block text-(--fr-text-muted)">
          {count(sum("enquiries"))} in 30 days
        </span>
      </Tile>
      <Tile
        label="Download requests"
        value={count(totals.downloadRequests)}
        hint={
          totals.downloadRequests
            ? `${percent(totals.downloadsOpened / totals.downloadRequests, 0)} opened the link`
            : "None yet"
        }
      >
        <Sparkline
          label="Download requests each day"
          values={daily.map((item) => item.downloads)}
          labels={labels}
          index={2}
        />
        <span className="mt-1 block text-(--fr-text-muted)">
          {count(sum("downloads"))} in 30 days
        </span>
      </Tile>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Filters */

function Filter<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: [T, string][];
  onChange: (value: T | undefined) => void;
}) {
  const current = options.find(([key]) => key === value)?.[1];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="gap-1 px-2">
          {current ?? label}
          <ChevronDown className="size-2! text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-[min(420px,70dvh)] w-52 overflow-y-auto"
      >
        <DropdownMenuRadioGroup
          value={value ?? ""}
          onValueChange={(next) =>
            onChange((next || undefined) as T | undefined)
          }
        >
          <DropdownMenuRadioItem value="">{label}</DropdownMenuRadioItem>
          {options.map(([key, text]) => (
            <DropdownMenuRadioItem key={key} value={key}>
              {text}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ExportButton({ href }: { href: string }) {
  return (
    <ExportLink href={href} buttonClassName="gap-1.5 px-2">
      <FileDown />
      Export CSV
    </ExportLink>
  );
}

/* ------------------------------------------------------------------ */
/* Subscribers */

const statusBadge: Record<
  Subscriber["status"],
  "success" | "warning" | "neutral"
> = {
  confirmed: "success",
  pending: "warning",
  unsubscribed: "neutral",
};

/** A saved answer's key as a label: "heard_from" reads "Heard from". */
const propertyLabel = (key: string) => {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function SubscriberInspector({
  subscriber,
  onClose,
}: {
  subscriber: Subscriber;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const erase = useMutation({
    mutationFn: () =>
      remove(
        `/api/admin/audience/subscribers/${encodeURIComponent(subscriber.id)}`,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: audienceKey });
      toast.success(`${subscriber.email} was deleted`);
      onClose();
    },
  });
  const utm = (
    [
      ["Source", subscriber.utmSource],
      ["Medium", subscriber.utmMedium],
      ["Campaign", subscriber.utmCampaign],
      ["Term", subscriber.utmTerm],
      ["Content", subscriber.utmContent],
    ] as const
  ).filter(([, value]) => value);
  const told = Object.entries(subscriber.properties ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return (
    <Inspector title={subscriber.email} onClose={onClose}>
      <PanelSection title="Subscription">
        <Fact label="Status">
          <Badge variant={statusBadge[subscriber.status]}>
            {subscriberStatusLabels[subscriber.status]}
          </Badge>
        </Fact>
        <Fact label="Signed up">{formatWhen(subscriber.createdAt)}</Fact>
        <Fact label="Confirmed">{formatWhen(subscriber.confirmedAt)}</Fact>
        {subscriber.unsubscribedAt && (
          <Fact label="Unsubscribed">
            {formatWhen(subscriber.unsubscribedAt)}
          </Fact>
        )}
        <Fact label="Downloads">{count(subscriber.downloads)}</Fact>
      </PanelSection>
      <PanelSection title="Where from">
        <Fact label="Source">{subscriber.source}</Fact>
        <Fact label="First page">{subscriber.firstPage ?? "—"}</Fact>
        <Fact label="Referrer">{subscriber.referrer ?? "Direct"}</Fact>
        {utm.map(([label, value]) => (
          <Fact key={label} label={`UTM ${label.toLowerCase()}`}>
            {value}
          </Fact>
        ))}
      </PanelSection>
      {told.length > 0 && (
        <PanelSection title="What they told us">
          {told.map(([key, property]) => (
            <Fact key={key} label={propertyLabel(key)}>
              <span title={`Answered ${formatWhen(property.at)}`}>
                {property.label}
              </span>
            </Fact>
          ))}
        </PanelSection>
      )}
      <PanelSection title="Consent">
        <div className="grid gap-1.5 px-2.5 pb-1">
          <p className="text-foreground leading-[1.55]">
            {subscriber.consentText ? (
              <>“{subscriber.consentText}”</>
            ) : (
              "Asked for a download only. Nothing else is sent to this address."
            )}
          </p>
          {subscriber.consentAt && (
            <p className="text-(--fr-text-muted)">
              Agreed {formatWhen(subscriber.consentAt)}
            </p>
          )}
        </div>
      </PanelSection>
      <div className="grid gap-2.5 p-2.5">
        <Button
          variant="secondary"
          onClick={() => copy(subscriber.email, "Email")}
        >
          <Copy />
          Copy email
        </Button>
        <ConfirmAction
          title={`Delete ${subscriber.email}?`}
          description="The address, its consent record, its download requests and the answers saved to its record are removed for good. Use this for erasure requests; to stop emails, they can unsubscribe."
          confirmLabel="Delete subscriber"
          disabled={erase.isPending}
          onConfirm={() => erase.mutate()}
        >
          Delete
        </ConfirmAction>
        <Feedback error={erase.error?.message} />
      </div>
    </Inspector>
  );
}

function SubscribersTab({
  search,
  sources,
  select,
  filter,
}: TabProps & { sources: string[] }) {
  const list = useQuery(subscribersOptions(search));
  const selected = list.data?.subscribers.find(
    (item) => item.id === search.selected,
  );
  const filtered = Boolean(search.q || search.status || search.source);
  return (
    <TabFrame
      bar={
        <>
          {sources.length > 0 && (
            <Filter
              label="All sources"
              value={search.source}
              options={sources.map((source) => [source, source])}
              onChange={(source) => filter({ source })}
            />
          )}
          <Filter
            label="All statuses"
            value={search.status as Subscriber["status"] | undefined}
            options={subscriberStatuses.map((status) => [
              status,
              subscriberStatusLabels[status],
            ])}
            onChange={(status) => filter({ status })}
          />
          <ExportButton href={audiencePath("subscribers", search, "/export")} />
        </>
      }
      error={list.isError ? list.error : undefined}
      retry={() => list.refetch()}
      pager={
        list.data && (
          <Pager
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={(page) => filter({ page }, true)}
          />
        )
      }
      inspector={
        selected && (
          <SubscriberInspector
            key={selected.id}
            subscriber={selected}
            onClose={() => select(undefined)}
          />
        )
      }
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Email</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="max-md:hidden">Source</TableHead>
            <TableHead className="max-sm:hidden">Signed up</TableHead>
            <TableHead className="text-right max-lg:hidden">
              Downloads
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.data?.subscribers.length === 0 && (
            <EmptyRow columns={5}>
              {filtered
                ? "No subscribers match these filters."
                : "No subscribers yet. Signups from the footer and the Email signup block land here."}
            </EmptyRow>
          )}
          {list.data?.subscribers.map((item) => (
            <SelectableRow
              key={item.id}
              selected={search.selected === item.id}
              onSelect={() => select(item.id)}
            >
              <TableCell className="max-w-64 truncate text-foreground">
                {item.email}
              </TableCell>
              <TableCell>
                <Badge variant={statusBadge[item.status]}>
                  {subscriberStatusLabels[item.status]}
                </Badge>
              </TableCell>
              <TableCell className="max-md:hidden">{item.source}</TableCell>
              <TableCell className="whitespace-nowrap max-sm:hidden">
                {formatDate(item.createdAt)}
              </TableCell>
              <TableCell className="text-right tabular-nums max-lg:hidden">
                {item.downloads || "—"}
              </TableCell>
            </SelectableRow>
          ))}
        </TableBody>
      </Table>
    </TabFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Enquiries */

function EnquiryInspector({
  enquiry,
  next,
  onClose,
  onNext,
}: {
  enquiry: Enquiry;
  /** The next enquiry waiting for a reply, to open after marking this one. */
  next?: Enquiry;
  onClose: () => void;
  onNext: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: (status: Enquiry["status"]) =>
      post(
        `/api/admin/audience/enquiries/${encodeURIComponent(enquiry.id)}`,
        enquirySchema,
        { status },
        "PATCH",
      ),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: audienceKey });
      if (saved.status === "handled") {
        toast.success("Marked handled");
        if (next) onNext(next.id);
      }
    },
  });
  const subject = `Re: ${enquiry.topic ?? "your message"}`;
  return (
    <Inspector title={enquiry.name} onClose={onClose}>
      <PanelSection title="Message">
        <div className="grid gap-2 px-2.5 pb-1">
          {enquiry.topic && (
            <Badge variant="neutral" className="justify-self-start">
              {enquiry.topic}
            </Badge>
          )}
          <p className="whitespace-pre-wrap break-words text-foreground leading-[1.6]">
            {enquiry.message}
          </p>
        </div>
      </PanelSection>
      <PanelSection title="From">
        <Fact label="Name">{enquiry.name}</Fact>
        <Fact label="Email">{enquiry.email}</Fact>
        {enquiry.company && <Fact label="Company">{enquiry.company}</Fact>}
        {enquiry.website && <Fact label="Website">{enquiry.website}</Fact>}
        <Fact label="Sent from">{enquiry.page ?? "—"}</Fact>
        <Fact label="Received">{formatWhen(enquiry.createdAt)}</Fact>
        {enquiry.handledAt && (
          <Fact label="Handled">{formatWhen(enquiry.handledAt)}</Fact>
        )}
      </PanelSection>
      <div className="grid gap-2.5 p-2.5">
        <Button asChild>
          <a
            href={`mailto:${enquiry.email}?subject=${encodeURIComponent(subject)}`}
          >
            <Reply />
            Reply by email
          </a>
        </Button>
        <Button
          variant="secondary"
          disabled={update.isPending}
          onClick={() =>
            update.mutate(enquiry.status === "new" ? "handled" : "new")
          }
        >
          {enquiry.status === "handled"
            ? "Mark as new"
            : next
              ? "Mark handled and open the next"
              : "Mark handled"}
        </Button>
        <Feedback error={update.error?.message} />
      </div>
    </Inspector>
  );
}

function EnquiriesTab({ search, select, filter }: TabProps) {
  const list = useQuery(enquiriesOptions(search));
  const items = list.data?.enquiries ?? [];
  const index = items.findIndex((item) => item.id === search.selected);
  // A link from the owner's email may point past this page or filter.
  const linked = useQuery({
    ...enquiryOptions(search.selected ?? ""),
    enabled: Boolean(search.selected) && list.isSuccess && index < 0,
    retry: false,
  });
  const selected = items[index] ?? linked.data;
  const next = [
    ...items.slice(index + 1),
    ...items.slice(0, Math.max(index, 0)),
  ].find((item) => item.status === "new" && item.id !== search.selected);
  const filtered = Boolean(search.q || search.status);
  return (
    <TabFrame
      bar={
        <>
          <Filter
            label="All enquiries"
            value={search.status as Enquiry["status"] | undefined}
            options={[
              ["new", "Waiting for a reply"],
              ["handled", "Handled"],
            ]}
            onChange={(status) => filter({ status })}
          />
          <ExportButton href={audiencePath("enquiries", search, "/export")} />
        </>
      }
      error={list.isError ? list.error : undefined}
      retry={() => list.refetch()}
      pager={
        list.data && (
          <Pager
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={(page) => filter({ page }, true)}
          />
        )
      }
      inspector={
        selected && (
          <EnquiryInspector
            key={selected.id}
            enquiry={selected}
            next={next}
            onClose={() => select(undefined)}
            onNext={select}
          />
        )
      }
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>From</TableHead>
            <TableHead className="max-md:hidden">Message</TableHead>
            <TableHead className="max-sm:hidden">Received</TableHead>
            <TableHead className="text-right">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.length === 0 && list.data && (
            <EmptyRow columns={4}>
              {filtered
                ? "No enquiries match."
                : "No enquiries yet. Messages from the contact form land here and are emailed to you."}
            </EmptyRow>
          )}
          {items.map((item) => (
            <SelectableRow
              key={item.id}
              selected={search.selected === item.id}
              onSelect={() => select(item.id)}
            >
              <TableCell className="max-w-56">
                <span
                  className={`block truncate ${item.status === "new" ? "font-[550] text-foreground" : "text-foreground"}`}
                >
                  {item.name}
                </span>
                <span className="block truncate text-(--fr-text-muted)">
                  {item.email}
                </span>
              </TableCell>
              <TableCell className="max-w-96 max-md:hidden">
                <span className="line-clamp-2 text-muted-foreground">
                  {item.topic && (
                    <span className="text-foreground">{item.topic} · </span>
                  )}
                  {item.message}
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap max-sm:hidden">
                {formatWhen(item.createdAt)}
              </TableCell>
              <TableCell className="text-right">
                {item.status === "new" ? (
                  <Badge variant="tint">New</Badge>
                ) : (
                  <Badge variant="neutral">Handled</Badge>
                )}
              </TableCell>
            </SelectableRow>
          ))}
        </TableBody>
      </Table>
    </TabFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Downloads */

const slugify = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

type DownloadDraft = {
  title: string;
  slug: string;
  description: string;
  url: string;
};

/** Title, slug, description and address; the slug follows the title until edited. */
function DownloadFields({
  draft,
  onChange,
  slugLocked,
}: {
  draft: DownloadDraft;
  onChange: (draft: DownloadDraft) => void;
  slugLocked?: boolean;
}) {
  const [slugEdited, setSlugEdited] = useState(Boolean(draft.slug));
  return (
    <>
      <Field label="Title">
        <Input
          autoFocus={!slugLocked}
          value={draft.title}
          onChange={(event) =>
            onChange({
              ...draft,
              title: event.target.value,
              ...(slugEdited || slugLocked
                ? {}
                : { slug: slugify(event.target.value) }),
            })
          }
        />
      </Field>
      <Field
        label="Slug"
        hint="The GatedDownload block names the download by this."
      >
        <Input
          value={draft.slug}
          disabled={slugLocked}
          onChange={(event) => {
            setSlugEdited(true);
            onChange({ ...draft, slug: event.target.value });
          }}
        />
      </Field>
      <Field
        label="Description"
        optional
        hint="Shown on the page the emailed link opens."
      >
        <Textarea
          rows={3}
          value={draft.description}
          onChange={(event) =>
            onChange({ ...draft, description: event.target.value })
          }
        />
      </Field>
      <Field
        label="File or page"
        hint="An https:// address (a PDF in your storage) or a path on this site, like /downloads/guide.pdf."
      >
        <Input
          value={draft.url}
          placeholder="https://"
          onChange={(event) => onChange({ ...draft, url: event.target.value })}
        />
      </Field>
    </>
  );
}

const emptyDraft: DownloadDraft = {
  title: "",
  slug: "",
  description: "",
  url: "",
};

function NewDownloadDialog({
  open,
  onOpenChange,
  initial,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: DownloadDraft;
  onCreated: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (input: DownloadDraft) =>
      post("/api/admin/audience/downloads", downloadSchema, input),
    onSuccess: (download) => {
      void queryClient.invalidateQueries({ queryKey: audienceKey });
      toast.success(`${download.title} is ready to use`);
      onOpenChange(false);
      onCreated(download.id);
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = downloadInputSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the download");
      return;
    }
    setError(null);
    create.mutate(parsed.data);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setError(null);
          create.reset();
        }
      }}
    >
      <DialogContent>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1">
            <DialogTitle>New download</DialogTitle>
            <DialogDescription>
              Visitors who ask for it get a link by email. Put its slug in a
              Gated download block to offer it on a page.
            </DialogDescription>
          </div>
          <DownloadFields draft={draft} onChange={setDraft} />
          <Feedback error={error ?? create.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              Create download
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DownloadInspector({
  download,
  onClose,
}: {
  download: Download;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery(downloadOptions(download.id));
  const path = `/api/admin/audience/downloads/${encodeURIComponent(download.id)}`;
  const [draft, setDraft] = useState<DownloadDraft>({
    title: download.title,
    slug: download.slug,
    description: download.description,
    url: download.url,
  });
  const [error, setError] = useState<string | null>(null);
  const changed =
    draft.title !== download.title ||
    draft.description !== download.description ||
    draft.url !== download.url;
  const save = useMutation({
    mutationFn: (input: Partial<DownloadDraft>) =>
      post(path, downloadDetailSchema, input, "PATCH"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: audienceKey });
      toast.success("Download saved");
    },
  });
  const destroy = useMutation({
    mutationFn: () => remove(path),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: audienceKey });
      toast.success(`${download.title} was deleted`);
      onClose();
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = downloadInputSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the download");
      return;
    }
    setError(null);
    const { title, description, url } = parsed.data;
    save.mutate({ title, description, url });
  }
  const recent = detail.data?.recent ?? [];
  return (
    <Inspector title={download.title} onClose={onClose}>
      <PanelSection title="Use it">
        <Fact label="Slug">
          <span className="flex items-center gap-1">
            <code className="truncate">{download.slug}</code>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Copy the slug"
              onClick={() => copy(download.slug, "Slug")}
            >
              <Copy />
            </Button>
          </span>
        </Fact>
        <Fact label="Requests">{count(download.requests)}</Fact>
        <Fact label="Opened">
          {download.requests
            ? `${count(download.opened)} (${percent(download.opened / download.requests, 0)})`
            : "—"}
        </Fact>
        <div className="px-2.5 pt-1">
          <Button asChild variant="secondary" className="w-full">
            <a href={download.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink />
              Open the file
            </a>
          </Button>
        </div>
      </PanelSection>
      <PanelSection title="Details">
        <form className="grid gap-3 px-2.5" onSubmit={submit}>
          <DownloadFields draft={draft} onChange={setDraft} slugLocked />
          <Feedback error={error ?? save.error?.message} />
          <Button type="submit" disabled={!changed || save.isPending}>
            Save changes
          </Button>
        </form>
      </PanelSection>
      <PanelSection title="Recent requests">
        {recent.length === 0 ? (
          <p className="px-2.5 text-(--fr-text-muted)">
            {detail.isPending ? "Loading…" : "Nobody has asked for it yet."}
          </p>
        ) : (
          <ul className="grid gap-0.5 px-2.5">
            {recent.map((item) => (
              <li
                key={item.id}
                className="flex min-h-8 items-center justify-between gap-2"
              >
                <span className="min-w-0 truncate text-foreground">
                  {item.email}
                </span>
                <span className="flex-none text-(--fr-text-muted)">
                  {item.firstOpenedAt ? (
                    <Badge variant="success">Opened</Badge>
                  ) : item.sentAt ? (
                    formatDate(item.createdAt)
                  ) : (
                    <Badge variant="warning">Not sent</Badge>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>
      <div className="grid gap-2.5 p-2.5">
        <ConfirmAction
          title={`Delete ${download.title}?`}
          description="Links already emailed stop working, and blocks that offer it show an error to visitors. Its request history goes too."
          confirmLabel="Delete download"
          disabled={destroy.isPending}
          onConfirm={() => destroy.mutate()}
        >
          Delete
        </ConfirmAction>
        <Feedback error={destroy.error?.message} />
      </div>
    </Inspector>
  );
}

function DownloadsTab({ search, select }: TabProps) {
  const list = useQuery(downloadsOptions);
  const [dialog, setDialog] = useState<{ draft: DownloadDraft } | null>(null);
  const items = list.data?.downloads ?? [];
  const selected = items.find((item) => item.id === search.selected);
  const templateMissing =
    list.data && !items.some((item) => item.slug === templateDownload.slug);
  const queryClient = useQueryClient();
  const addTemplate = useMutation({
    mutationFn: () =>
      post("/api/admin/audience/downloads", downloadSchema, templateDownload),
    onSuccess: (download) => {
      void queryClient.invalidateQueries({ queryKey: audienceKey });
      toast.success(`${download.title} added. The guides page offers it now.`);
      select(download.id);
    },
  });
  return (
    <TabFrame
      bar={
        <Button
          className="gap-1.5"
          onClick={() => setDialog({ draft: emptyDraft })}
        >
          <Plus />
          New download
        </Button>
      }
      error={list.isError ? list.error : undefined}
      retry={() => list.refetch()}
      inspector={
        selected && (
          <DownloadInspector
            key={selected.id}
            download={selected}
            onClose={() => select(undefined)}
          />
        )
      }
    >
      {templateMissing && (
        <Alert
          tone="info"
          title={`The guides page offers “${templateDownload.title}”`}
          className="mx-5 mt-4"
          action={
            <Button
              variant="secondary"
              disabled={addTemplate.isPending}
              onClick={() => addTemplate.mutate()}
            >
              Add it
            </Button>
          }
        >
          It isn't a download yet, so its form tells visitors it's unavailable.
          Add it as the template has it (pointing at {templateDownload.url}),
          then change the file whenever you like.
        </Alert>
      )}
      <Feedback error={addTemplate.error?.message} />
      {list.data && items.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={<DownloadIcon />}
            title="No downloads yet"
            description="A download is a file or page visitors get by email. Offer it with the Gated download block."
            action={
              <Button onClick={() => setDialog({ draft: emptyDraft })}>
                <Plus />
                New download
              </Button>
            }
          />
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Download</TableHead>
              <TableHead className="text-right">Requests</TableHead>
              <TableHead className="text-right max-sm:hidden">Opened</TableHead>
              <TableHead className="max-md:hidden">Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <SelectableRow
                key={item.id}
                selected={search.selected === item.id}
                onSelect={() => select(item.id)}
              >
                <TableCell className="max-w-72">
                  <span className="block truncate text-foreground">
                    {item.title}
                  </span>
                  <code className="block truncate text-(--fr-text-muted)">
                    {item.slug}
                  </code>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {count(item.requests)}
                </TableCell>
                <TableCell className="text-right tabular-nums max-sm:hidden">
                  {item.requests
                    ? percent(item.opened / item.requests, 0)
                    : "—"}
                </TableCell>
                <TableCell className="whitespace-nowrap max-md:hidden">
                  {formatDate(item.createdAt)}
                </TableCell>
              </SelectableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {dialog && (
        <NewDownloadDialog
          open
          initial={dialog.draft}
          onOpenChange={(open) => !open && setDialog(null)}
          onCreated={select}
        />
      )}
    </TabFrame>
  );
}

/* ------------------------------------------------------------------ */
/* The page */

type TabProps = {
  search: AudienceSearch;
  select: (id: string | undefined) => void;
  filter: (next: Partial<AudienceSearch>, keepPage?: boolean) => void;
};

/** A tab's filter bar, list, pager and inspector. */
function TabFrame({
  bar,
  error,
  retry,
  pager,
  inspector,
  children,
}: {
  bar: ReactNode;
  error?: unknown;
  retry: () => void;
  pager?: ReactNode;
  inspector?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <TabBar>{bar}</TabBar>
      <div className="flex flex-[1_0_auto] items-start">
        <div className="flex min-w-0 flex-1 flex-col self-stretch">
          <div className="flex-1">
            {error ? (
              <div className="p-5">
                <QueryError error={error as Error} retry={retry} />
              </div>
            ) : (
              children
            )}
          </div>
          {pager}
        </div>
        {/* The page scrolls as a whole; the inspector stays in view. Below
            1100px it's a fixed sheet, and a sticky wrapper would trap it
            under the top bar. */}
        {inspector && (
          <div className="min-[1100px]:sticky min-[1100px]:top-0 min-[1100px]:flex min-[1100px]:max-h-[calc(100dvh-3.1875rem)] min-[1100px]:self-start">
            {inspector}
          </div>
        )}
      </div>
    </>
  );
}

function TabBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 px-5 pt-3 pb-2.5">
      {children}
    </div>
  );
}

const tabLabels: Record<AudienceTab, string> = {
  subscribers: "Subscribers",
  enquiries: "Enquiries",
  downloads: "Downloads",
};

export default function AdminAudiencePage() {
  const search = useSearch({ from: "/admin/audience" });
  const navigate = useNavigate({ from: "/admin/audience" });
  const tab: AudienceTab = search.tab ?? "subscribers";
  const overview = useQuery(audienceOverviewOptions);
  const select = (selected: string | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, selected }) });
  const filter = (next: Partial<AudienceSearch>, keepPage = false) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        ...next,
        ...(keepPage ? {} : { page: undefined }),
        selected: undefined,
      }),
    });
  const totals = overview.data?.totals;
  const tabCount: Record<AudienceTab, number | undefined> = {
    subscribers: totals && totals.confirmed + totals.pending,
    enquiries: totals?.newEnquiries || undefined,
    downloads: undefined,
  };
  const props = { search: { ...search, tab }, select, filter };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
      <ListToolbar
        title="Audience"
        search={tab === "downloads" ? undefined : search.q}
        searchLabel={`Search ${tabLabels[tab].toLowerCase()}`}
        onSearch={
          tab === "downloads" ? undefined : (q) => filter({ q: q || undefined })
        }
      />
      {overview.isError ? (
        <div className="p-5">
          <QueryError error={overview.error} retry={() => overview.refetch()} />
        </div>
      ) : (
        overview.data && (
          <>
            <EmailWarning email={overview.data.email} />
            <Figures data={overview.data} />
          </>
        )
      )}
      <div className="flex items-center gap-2.5 px-5 pt-5">
        <Segmented
          type="single"
          aria-label="List"
          value={tab}
          className="w-auto"
          onValueChange={(value) =>
            value &&
            void navigate({
              search: {
                tab:
                  value === "subscribers" ? undefined : (value as AudienceTab),
              },
            })
          }
        >
          {(Object.keys(tabLabels) as AudienceTab[]).map((key) => (
            <SegmentedItem key={key} value={key} className="gap-1.5 px-2.5">
              {tabLabels[key]}
              {tabCount[key] !== undefined && (
                <Badge variant={key === "enquiries" ? "tint" : "count"}>
                  {tabCount[key]}
                </Badge>
              )}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      {tab === "subscribers" && (
        <SubscribersTab {...props} sources={overview.data?.sources ?? []} />
      )}
      {tab === "enquiries" && <EnquiriesTab {...props} />}
      {tab === "downloads" && <DownloadsTab {...props} />}
    </div>
  );
}
