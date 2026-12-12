/*
 * Admin → Emails (PRD 146, part B): every email the product sends in one
 * list, as Admin → Pages lists pages: rows grouped by stream, or a grid
 * where each is drawn as it arrives. Each group says in a line what it is
 * and when it sends; each row or card says who it goes to, whether it's on
 * and when it last went, and opens the email. Campaigns and Templates are
 * views of the list, kept in its address with the search and the layout.
 * The demo login reads it all and changes nothing.
 */
import {
  type EmailListItem,
  type EmailListState,
  type EmailListStream,
  emailListBlockedNote,
  emailListStateLabels,
  emailListStreamLabels,
  emailListStreams,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
  tabTriggerClass,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import {
  ChevronRight,
  Info,
  LayoutGrid,
  List,
  Megaphone,
  Plus,
} from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import { useReadOnly } from "../../admin/export-link";
import { ListToolbar, withIds } from "../../admin/list";
import { GridCard, GridSection } from "../../admin/pages-grid";
import { plural } from "../../experiments/queries";
import { count, SendingAlert, when } from "../../newsletter/admin/shared";
import { NewCampaignDialog } from "../campaigns/new-campaign";
import {
  EmailRowMenu,
  hasEmailActions,
  type NewEmail,
  NewEmailMenu,
  NewTemplateDialog,
} from "./list-actions";
import { EmailListPreview } from "./list-preview";
import { emailHref, emailListOptions } from "./list-queries";
import { keepListSearch } from "./list-search";

type BadgeVariant = ComponentProps<typeof Badge>["variant"];

/** The streams sending's health holds back: everything but account mail. */
const marketing = new Set<EmailListStream>([
  "newsletter",
  "campaigns",
  "automations",
]);

/** What the sending alert holds to the test list, in a stream's own view. */
const heldBack: Partial<Record<EmailListStream, string>> = {
  newsletter: "Newsletter emails",
  campaigns: "Campaign emails",
  automations: "Automation emails",
};

/** Why a stream's emails are all off, when it's one reason for them all. */
const streamOff = (emails: EmailListItem[]) => {
  const note = emails[0]?.note;
  return emails.length > 1 &&
    note &&
    emails.every((email) => email.note === note && email.state === "off")
    ? note
    : null;
};

/**
 * Why a whole stream is off, said under its heading: one reason for each of
 * its emails ("the recipe is off" is each automation's own). Sending held
 * back for the newsletter's streams is the sending alert's to say.
 */
function OffLine({
  off,
  className,
}: {
  off: string | null;
  className?: string;
}) {
  if (!off || off === emailListBlockedNote) return null;
  const why = /^[A-Z][a-z]/.test(off)
    ? off.charAt(0).toLowerCase() + off.slice(1)
    : off;
  return (
    <span data-email-off="" className={cn("flex min-w-0 gap-1.5", className)}>
      <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
      <span>
        Each one is off: {why}
        {/[.!?]$/.test(why) ? "" : "."}
      </span>
    </span>
  );
}

/** What a stream is, whole at every width, and why it's all off. */
function StreamLine({
  stream,
  off,
  className,
}: {
  stream: EmailListStream;
  off: string | null;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid gap-0.5 whitespace-normal text-(--fr-text-muted) text-[12px] leading-snug",
        className,
      )}
    >
      <span>{emailListStreamLabels[stream].description}</span>
      <OffLine off={off} />
    </span>
  );
}

const stateBadges: Record<EmailListState, BadgeVariant> = {
  on: "success",
  off: "neutral",
  draft: "neutral",
  scheduled: "tint",
  sending: "tint",
  paused: "warning",
  sent: "outline",
  starter: "outline",
  saved: "tint",
};

function StateBadge({ email }: { email: EmailListItem }) {
  return (
    <Badge variant={stateBadges[email.state]} className="shrink-0">
      {emailListStateLabels[email.state]}
    </Badge>
  );
}

/** Its subject when that says more than its name; else where it sits. */
const secondLine = (email: EmailListItem) =>
  email.subject && email.subject !== email.name ? email.subject : email.context;

/** When it last went, or why that can't be said. */
function lastSent(email: EmailListItem) {
  if (email.stream === "templates")
    return email.state === "saved" && email.updatedAt
      ? `Edited ${relativeTime(email.updatedAt)}`
      : "Never";
  if (!email.logged) return "Not tracked";
  return email.lastSentAt ? relativeTime(email.lastSentAt) : "Never";
}
const notTracked =
  "Each goes the moment someone needs it, and sends aren't kept one by one, so there's no last send to show.";

/** What the stream's rows say when there are none, and what to do. */
const emptyStreams: Record<
  EmailListStream,
  { title: string; body: string; create?: NewEmail; href?: string }
> = {
  account: {
    title: "No account emails",
    body: "Account emails come with the product: sign-in links, receipts, password resets.",
  },
  newsletter: {
    title: "No newsletter emails yet",
    body: "Posts sent by email and the welcome emails new subscribers get show here.",
    href: "/admin/newsletter",
  },
  campaigns: {
    title: "Send your first campaign",
    body: "A campaign is one email to a segment of people: a launch to trial users, an offer to people who haven't bought. It reaches only the people in it who agreed to marketing email, and says how many it leaves out and why before it goes.",
    create: "campaign",
  },
  automations: {
    title: "No automation sends email yet",
    body: "An automation emails people when they sign up, buy or go quiet. Its emails show here.",
    href: "/admin/automations/people",
  },
  templates: {
    title: "No templates yet",
    body: "Templates are what new posts, campaigns and automation emails start from.",
    create: "template",
  },
};

const emailCol = createDataTableColumnHelper<EmailListItem>();

function buildEmailColumns({
  isTemplatesView,
  quiet,
  actions,
}: {
  isTemplatesView: boolean;
  quiet: boolean;
  actions: (email: EmailListItem) => ReactNode;
}) {
  return [
    emailCol.accessor("name", {
      header: "Email",
      cell: ({ row }) => {
        const email = row.original;
        return (
          <div data-email={email.id} className="grid min-w-0 max-w-88 gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-[550] text-foreground">
                {email.name}
              </span>
              {email.edited && (
                <Badge variant="tint" className="shrink-0">
                  Your words
                </Badge>
              )}
            </span>
            {/* Two lines before it cuts off: a phone has no hover to read the rest. */}
            <span
              className="line-clamp-2 whitespace-normal text-(--fr-text-muted) text-[12px]"
              title={secondLine(email)}
            >
              {secondLine(email)}
            </span>
            {/* On a phone, who it goes to sits under its name. */}
            {email.stream !== "templates" && (
              <span
                className="line-clamp-2 whitespace-normal text-(--fr-text-muted) text-[12px] md:hidden"
                title={email.to}
              >
                To: {email.to}
              </span>
            )}
          </div>
        );
      },
    }),
    emailCol.accessor("to", {
      header: "Goes to",
      cell: ({ row }) => {
        const email = row.original;
        return (
          <span
            className="line-clamp-2 max-w-64 whitespace-normal text-(--fr-text-muted)"
            title={email.to}
          >
            {email.to}
          </span>
        );
      },
    }),
    emailCol.accessor("state", {
      header: "Status",
      cell: ({ row }) => {
        const email = row.original;
        return (
          <span className="grid min-w-0 justify-items-start gap-0.5">
            <StateBadge email={email} />
            {email.state === "scheduled" && email.scheduledAt ? (
              <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px]">
                {when(email.scheduledAt)}
              </span>
            ) : email.note && !quiet ? (
              <span
                className={cn(
                  "max-w-52 truncate text-[11px]",
                  email.state === "paused"
                    ? "text-(--fr-warning)"
                    : "text-(--fr-text-muted)",
                )}
                title={email.note}
              >
                {email.note}
              </span>
            ) : null}
            {/* On a phone, when it last went sits under its state. */}
            {email.logged && email.lastSentAt && (
              <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px] sm:hidden">
                Sent {relativeTime(email.lastSentAt)}
              </span>
            )}
          </span>
        );
      },
    }),
    emailCol.accessor((row) => row.lastSentAt ?? row.updatedAt ?? "", {
      id: "lastSent",
      header: isTemplatesView ? "Edited" : "Last sent",
      cell: ({ row }) => {
        const email = row.original;
        const sent = lastSent(email);
        return (
          <span className="grid gap-0.5">
            <span
              className={cn(
                "whitespace-normal lg:whitespace-nowrap",
                (sent === "Never" || sent === "Not tracked") &&
                  "text-(--fr-text-muted)",
              )}
              title={sent === "Not tracked" ? notTracked : undefined}
            >
              {sent}
            </span>
            {email.results && (
              <span className="whitespace-normal text-(--fr-text-muted) text-[11px] tabular-nums lg:whitespace-nowrap">
                {count(email.results.recipients)} people ·{" "}
                {count(email.results.opens)} opened ·{" "}
                {count(email.results.clicks)} clicked
              </span>
            )}
          </span>
        );
      },
    }),
    emailCol.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => (
        // biome-ignore lint/a11y/noStaticElementInteractions: prevents row navigation when using the action menu
        // biome-ignore lint/a11y/useKeyWithClickEvents: buttons inside handle keyboard interaction
        <div
          className="flex justify-end"
          onClick={(event) => event.stopPropagation()}
        >
          {actions(row.original)}
        </div>
      ),
    }),
  ];
}

// Folded groups outlast a visit to an email, so Back finds the list as it
// was left and its scroll lands on the same rows.
let keptClosed: ReadonlySet<string> = new Set();
// The email opened from here, to stand on again on the way back.
let left: { id: string; label: string } | null = null;

export default function AdminEmailsPage() {
  const search = useSearch({ from: "/admin/email" });
  const navigate = useNavigate({ from: "/admin/email" });
  const onView = (patch: Partial<typeof search>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }) });
  const router = useRouter();
  const readOnly = useReadOnly();
  const list = useQuery(emailListOptions);
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => keptClosed);
  useEffect(() => {
    keptClosed = closed;
  }, [closed]);
  useEffect(() => keepListSearch(search), [search]);
  const [creating, setCreating] = useState<NewEmail | null>(null);
  const all = list.data?.emails ?? [];
  const grid = search.layout === "grid";
  const term = search.q?.trim().toLowerCase() ?? "";
  const matching = term
    ? all.filter((email) =>
        [email.name, email.subject, email.context, email.to].some((text) =>
          text.toLowerCase().includes(term),
        ),
      )
    : all;
  const shown = search.view
    ? matching.filter((email) => email.stream === search.view)
    : matching;
  const streams = (search.view ? [search.view] : emailListStreams)
    .map((stream) => {
      const emails = shown.filter((email) => email.stream === stream);
      // Off as a whole only if all of the stream is, not just what matches.
      const off = streamOff(all.filter((email) => email.stream === stream));
      return { stream, emails, off };
    })
    .filter(({ emails }) => emails.length > 0);
  // Searching opens every group with a match, and a stream shown alone is
  // open; neither folds.
  const folds = !term && !search.view;
  const isOpen = (stream: string) => !folds || !closed.has(stream);
  const toggle = (stream: string) => {
    if (folds)
      setClosed((current) => withIds(current, [stream], !current.has(stream)));
  };
  const openLabel = (email: EmailListItem) => `Open ${email.name}`;
  const open = useCallback(
    (email: EmailListItem) => {
      left = { id: email.id, label: `Open ${email.name}` };
      void router.navigate({ href: emailHref(email.ref) });
    },
    [router],
  );
  // Back from an email: the focus is on its row or card again, not the page.
  useEffect(() => {
    if (!left || !list.data) return;
    const { id, label } = left;
    left = null;
    const mark =
      document
        .querySelector<HTMLElement>(`[data-email="${CSS.escape(id)}"]`)
        ?.closest<HTMLElement>("tr") ??
      document.querySelector<HTMLElement>(
        `[data-grid-section] button[aria-label="${CSS.escape(label)}"]`,
      );
    if (mark && document.activeElement === document.body)
      mark.focus({ preventScroll: true });
  }, [list.data]);
  const actions = useCallback(
    (email: EmailListItem) =>
      !readOnly && hasEmailActions(email) ? (
        <EmailRowMenu email={email} />
      ) : null,
    [readOnly],
  );
  const activeColumns = useMemo(
    () =>
      buildEmailColumns({
        isTemplatesView: search.view === "templates",
        quiet: Boolean(search.view && streams[0]?.off),
        actions,
      }),
    [search.view, streams, actions],
  );
  const groupedColumns = useMemo(
    () =>
      buildEmailColumns({
        isTemplatesView: false,
        quiet: false,
        actions,
      }),
    [actions],
  );
  const quietGroupedColumns = useMemo(
    () =>
      buildEmailColumns({
        isTemplatesView: false,
        quiet: true,
        actions,
      }),
    [actions],
  );
  const morePosts = list.data?.morePosts ?? 0;
  const more =
    morePosts > 0 ? (
      <p className="text-(--fr-text-muted) text-[12px]">
        And {plural(morePosts, "older post")}:{" "}
        <Link to="/admin/newsletter" className="text-tint hover:underline">
          see every post in Newsletter
        </Link>
        .
      </p>
    ) : null;
  const empty = (stream: EmailListStream) => {
    if (term) return <>No emails match “{search.q}”.</>;
    const { title, body, create, href } = emptyStreams[stream];
    return (
      <span className="mx-auto grid max-w-115 justify-items-center gap-2 py-6">
        {stream === "campaigns" && (
          <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
            <Megaphone className="size-4 text-(--fr-component)" />
          </span>
        )}
        <span className="font-[550] text-[14px] text-foreground">{title}</span>
        <span className="leading-[1.6]">{body}</span>
        {create ? (
          !readOnly && (
            <Button className="mt-1" onClick={() => setCreating(create)}>
              <Plus />
              New {create}
            </Button>
          )
        ) : href ? (
          <Button className="mt-1" variant="secondary" asChild>
            <a
              href={href}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                void router.navigate({ href });
              }}
            >
              Open {emailListStreamLabels[stream].label}
            </a>
          </Button>
        ) : null}
      </span>
    );
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Emails"
        titleOnPhones={false}
        total={list.data ? all.length : undefined}
        search={search.q}
        onSearch={(q) => onView({ q: q || undefined })}
        searchLabel="Search emails"
      >
        <Segmented
          type="single"
          aria-label="Show emails as"
          value={grid ? "grid" : "list"}
          className="w-auto shrink-0"
          onValueChange={(value) =>
            value && onView({ layout: value === "grid" ? "grid" : undefined })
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
            title="Grid"
            className="w-8 flex-none"
          >
            <LayoutGrid />
          </SegmentedItem>
        </Segmented>
        {!readOnly && <NewEmailMenu view={search.view} onNew={setCreating} />}
      </ListToolbar>
      <ViewTabs
        current={search.view}
        counts={list.data ? countByStream(matching) : undefined}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {(!search.view || marketing.has(search.view)) && (
          <div
            // As far from the table as from the toolbar; the grid has its own.
            className={cn(
              "grid gap-3 px-5 pt-4 empty:hidden max-sm:px-3",
              !grid && "pb-2",
            )}
          >
            <SendingAlert
              what={
                search.view
                  ? heldBack[search.view]
                  : "Newsletter, campaign and automation emails"
              }
            />
          </div>
        )}
        {search.view && (
          <div className="grid gap-1 px-5 pt-4 text-muted-foreground max-sm:px-3">
            <p>{emailListStreamLabels[search.view].description}</p>
            <OffLine off={streams[0]?.off ?? null} />
          </div>
        )}
        {list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : grid ? (
          !list.data ? (
            <Loading />
          ) : shown.length === 0 ? (
            <div className="p-5 text-center text-muted-foreground">
              {empty(search.view ?? "account")}
            </div>
          ) : (
            <div
              data-emails-grid=""
              className="grid gap-8 px-5 pt-4 pb-10 max-sm:px-3"
            >
              {streams.map(({ stream, emails, off }) => (
                <GridSection
                  key={stream}
                  id={stream}
                  title={emailListStreamLabels[stream].label}
                  total={emails.length}
                  open={isOpen(stream)}
                  onToggle={folds ? () => toggle(stream) : undefined}
                  description={
                    search.view ? undefined : (
                      <StreamLine stream={stream} off={off} />
                    )
                  }
                >
                  {emails.map((email) => (
                    <GridCard
                      key={email.id}
                      title={email.name}
                      detail={
                        // Cut short in its own face, not the detail's mono.
                        <span className="block truncate font-sans text-[12px]">
                          {email.to}
                        </span>
                      }
                      status={<StateBadge email={email} />}
                      label={openLabel(email)}
                      onOpen={() => open(email)}
                      preview={<EmailListPreview email={email} />}
                      menu={actions(email)}
                    />
                  ))}
                  {stream === "newsletter" && more && (
                    <li className="col-span-full">{more}</li>
                  )}
                </GridSection>
              ))}
            </div>
          )
        ) : (
          <div className="grid gap-5 p-5 pb-10 max-sm:p-3">
            {!list.data ? (
              <DataTable
                data={[]}
                columns={activeColumns}
                loading
                loadingRows={6}
                ariaLabel="Emails"
              />
            ) : search.view ? (
              <div className="grid gap-3">
                <DataTable
                  data={shown}
                  columns={activeColumns}
                  getRowId={(email) => email.id}
                  pageSize={10}
                  ariaLabel={emailListStreamLabels[search.view].label}
                  onRowClick={open}
                  emptyState={empty(search.view)}
                />
                {search.view === "newsletter" && more}
              </div>
            ) : shown.length === 0 ? (
              <DataTable
                data={[]}
                columns={groupedColumns}
                ariaLabel="Emails"
                emptyState={empty("account")}
              />
            ) : (
              streams.map(({ stream, emails, off }) => {
                const { label } = emailListStreamLabels[stream];
                const expanded = isOpen(stream);
                const heading = (
                  <>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <ChevronRight
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 shrink-0 text-(--fr-text-muted) transition-transform",
                          expanded && "rotate-90",
                          !folds && "invisible",
                        )}
                      />
                      <span className="shrink-0 font-[550] text-[13px] text-foreground">
                        {label}
                      </span>
                      <Badge variant="count">{count(emails.length)}</Badge>
                    </span>
                    <StreamLine
                      stream={stream}
                      off={off}
                      className="mt-0.5 pl-5"
                    />
                  </>
                );
                return (
                  <section key={stream} className="grid gap-2.5">
                    {folds ? (
                      <button
                        type="button"
                        data-stream={stream}
                        aria-expanded={expanded}
                        onClick={() => toggle(stream)}
                        className="flex w-full flex-col items-start rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-(--fr-input)/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--fr-input-border-active)"
                      >
                        {heading}
                      </button>
                    ) : (
                      <div
                        data-stream={stream}
                        className="flex flex-col items-start px-2 py-1"
                      >
                        {heading}
                      </div>
                    )}
                    {expanded && (
                      <>
                        <DataTable
                          data={emails}
                          columns={off ? quietGroupedColumns : groupedColumns}
                          getRowId={(email) => email.id}
                          pageSize={10}
                          hideFooterWhenSinglePage
                          ariaLabel={label}
                          onRowClick={open}
                        />
                        {stream === "newsletter" && more}
                      </>
                    )}
                  </section>
                );
              })
            )}
          </div>
        )}
      </div>
      <NewCampaignDialog
        open={creating === "campaign"}
        onOpenChange={(next) => setCreating(next ? "campaign" : null)}
      />
      <NewTemplateDialog
        open={creating === "template"}
        onOpenChange={(next) => setCreating(next ? "template" : null)}
      />
    </div>
  );
}

const countByStream = (emails: EmailListItem[]) => {
  const counts = new Map<EmailListStream | undefined, number>([
    [undefined, emails.length],
  ]);
  for (const email of emails)
    counts.set(email.stream, (counts.get(email.stream) ?? 0) + 1);
  return counts;
};

/** All the emails, or one stream's: Campaigns and Templates among them. */
function ViewTabs({
  current,
  counts,
}: {
  current?: EmailListStream;
  counts?: Map<EmailListStream | undefined, number>;
}) {
  const views = [undefined, ...emailListStreams] as const;
  const nav = useRef<HTMLElement>(null);
  // On a phone the chosen tab can sit past the edge: bring it in, again
  // once the counts have widened the tabs. Not on every render, or it would
  // undo the scroll that brings a focused tab into view.
  const counted = counts !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: again as the view changes or the counts arrive
  useEffect(() => {
    const strip = nav.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !tab) return;
    const edge = strip.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    // Clear of the strip's fade on the right.
    if (box.right > edge.right - 40)
      strip.scrollLeft += box.right - edge.right + 40;
    else if (box.left < edge.left) strip.scrollLeft -= edge.left - box.left;
  }, [current, counted]);
  return (
    <nav
      ref={nav}
      aria-label="Streams"
      className="flex h-11 shrink-0 items-center gap-0.5 overflow-x-auto border-border border-b px-2.5 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_right,black_85%,transparent)]"
    >
      {views.map((view) => (
        <Link
          key={view ?? "all"}
          to="/admin/email"
          search={(prev) => ({ ...prev, view })}
          // Only the view shown is current: by default "All" (no view) would
          // match every view's address too.
          activeOptions={{ exact: true, includeSearch: true }}
          aria-current={view === current ? "page" : undefined}
          className={cn(tabTriggerClass, "shrink-0")}
        >
          {view ? emailListStreamLabels[view].label : "All"}
          {counts && (
            <Badge
              variant="count"
              // On the current tab's fill, a step up so it still reads.
              className={cn("tabular-nums", view === current && "bg-button")}
            >
              {count(counts.get(view) ?? 0)}
            </Badge>
          )}
        </Link>
      ))}
    </nav>
  );
}
