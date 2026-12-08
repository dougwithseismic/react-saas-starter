/*
 * Admin → Support (PRD 140): every support conversation from the chat
 * bubble on the site and in the app, answered by the whole team. The list
 * (Open, Waiting, Snoozed, Resolved, All; everyone's, mine or unassigned; search)
 * sits beside the open conversation (conversation.tsx) and its customer.
 * The filters and the open conversation are in the address, so Back and
 * Forward walk them. The list stays live over the real-time stream.
 *
 * Wide, it's three columns; narrower, the customer opens over the
 * conversation; on a phone, list, conversation and customer are views one
 * after another, each with a way back.
 */
import {
  isReadOnly,
  isSampleConversation,
  type SupportInbox,
  type SupportListItem,
  type SupportTeammate,
  supportReportDefaultDays,
} from "@repo/contracts";
import { Avatar, Badge, Button, cn, Segmented, SegmentedItem } from "@repo/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { ChartLine, Inbox, MessagesSquare, Settings } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";
import { QueryError } from "../../../components/query-state";
import { SampleDataBadge } from "../../../components/sample-data";
import { sessionOptions } from "../../auth/queries";
import { laterTime, shortTime } from "../../support/format";
import { ListSearch } from "../list";
import { customerName, previewText, surfaceLabels } from "./format";
import { useSupportLive } from "./live";
import { type InboxFilters, inboxOptions } from "./queries";
import type { AdminSupportSearch } from "./search";
import { useCustomerTyping } from "./typing";

/** The list's filters as the API takes them, from the address. */
export function filtersOf(search: AdminSupportSearch): InboxFilters {
  return {
    status: search.status ?? "open",
    assignee: search.assignee || undefined,
    q: search.q?.trim() || undefined,
  };
}

/** The inbox the address asks for: shared by the list and the conversation. */
export function useInbox(search: AdminSupportSearch) {
  return useInfiniteQuery(inboxOptions(filtersOf(search)));
}

/** The team who can be assigned, from the inbox. */
export function useTeam(search: AdminSupportSearch): SupportTeammate[] {
  const inbox = useInbox(search);
  return inbox.data?.pages[0]?.team ?? [];
}

export function useReadOnly() {
  const session = useQuery(sessionOptions);
  return isReadOnly(session.data?.user.role);
}

export function useMe() {
  const session = useQuery(sessionOptions);
  return session.data?.user.id ?? null;
}

export default function AdminSupportPage() {
  const search = useSearch({ from: "/admin/support" });
  const { conversationId } = useParams({ strict: false }) as {
    conversationId?: string;
  };
  useSupportLive(conversationId);
  return (
    <div className="@container/support flex min-h-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1">
        <section
          aria-label="Conversations"
          className={cn(
            "flex w-80 shrink-0 flex-col border-border border-r",
            "@max-[699px]/support:w-full @max-[699px]/support:border-r-0",
            "@min-[1000px]/support:w-[300px] @min-[1200px]/support:w-[340px]",
            conversationId && "@max-[699px]/support:hidden",
          )}
        >
          <ConversationList search={search} openId={conversationId} />
        </section>
        <div
          className={cn(
            "relative flex min-w-0 flex-1",
            !conversationId && "@max-[699px]/support:hidden",
          )}
        >
          {conversationId ? <Outlet /> : <NothingOpen />}
        </div>
      </div>
    </div>
  );
}

function NothingOpen() {
  return (
    <div className="m-auto grid max-w-72 justify-items-center gap-2 p-6 text-center">
      <span className="grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
        <MessagesSquare aria-hidden className="size-4.5" />
      </span>
      <p className="font-[550] text-foreground">Pick a conversation</p>
      <p className="text-muted-foreground leading-[1.5]">
        Replies reach the customer live in the chat bubble, and by email if
        they've left. Notes stay with the team.
      </p>
    </div>
  );
}

const statusTabs = [
  { value: "open", label: "Open" },
  { value: "waiting", label: "Waiting" },
  { value: "snoozed", label: "Snoozed" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
] as const;

function emptyText(filters: InboxFilters) {
  if (filters.q)
    return `No conversations match “${filters.q}”. Try a name, an email or words from a message.`;
  if (filters.assignee === "me")
    return filters.status === "open"
      ? "Nothing open is assigned to you. Assign yourself from a conversation's header."
      : "Nothing here is assigned to you.";
  if (filters.assignee === "none") return "Everything here has someone on it.";
  if (filters.assignee) return "Nothing here is assigned to them.";
  switch (filters.status) {
    case "waiting":
      return "Nothing is waiting on a customer. Set a conversation to Waiting on customer after you've asked them something.";
    case "snoozed":
      return "Nothing is snoozed. Snooze a conversation from its status to put it away until a time.";
    case "resolved":
      return "Nothing resolved yet. Resolve a conversation from its header, or with Reply and resolve.";
    case "all":
      return "No conversations yet. When someone writes from the chat bubble on the site or in the app, it lands here live.";
    default:
      return "No open conversations. New ones from the site and the app land here live.";
  }
}

function ConversationList({
  search,
  openId,
}: {
  search: AdminSupportSearch;
  openId: string | undefined;
}) {
  const navigate = useNavigate();
  const filters = filtersOf(search);
  const inbox = useInbox(search);
  const first: SupportInbox | undefined = inbox.data?.pages[0];
  const rows = inbox.data?.pages.flatMap((page) => page.conversations) ?? [];
  const counts = first?.counts;
  const team = first?.team ?? [];
  const go = (next: Partial<AdminSupportSearch>, replace = false) =>
    void navigate({
      to: ".",
      search: (prev: AdminSupportSearch) => ({
        ...prev,
        ...next,
        panel: undefined,
      }),
      replace,
    });
  const assignee =
    filters.assignee === "me" || filters.assignee === "none"
      ? filters.assignee
      : filters.assignee
        ? "teammate"
        : "everyone";
  const teammate =
    assignee === "teammate"
      ? (team.find((each) => each.id === filters.assignee)?.name ?? "Teammate")
      : null;
  // Rows that arrive live, after a list's first load, slide in.
  const firstSeen = useRef<{ key: string; at: Map<string, number> } | null>(
    null,
  );
  const listKey = JSON.stringify(filters);
  if (firstSeen.current?.key !== listKey) firstSeen.current = null;
  if (inbox.data) {
    if (!firstSeen.current)
      firstSeen.current = {
        key: listKey,
        at: new Map(rows.map((row) => [row.id, 0])),
      };
    else
      for (const row of rows)
        if (!firstSeen.current.at.has(row.id))
          firstSeen.current.at.set(row.id, Date.now());
  }
  const isNew = (id: string) =>
    Date.now() - (firstSeen.current?.at.get(id) ?? 0) < 700;
  const list = useRef<HTMLOListElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
    const step =
      event.key === "ArrowDown" || event.key === "j"
        ? 1
        : event.key === "ArrowUp" || event.key === "k"
          ? -1
          : 0;
    if (!step || event.metaKey || event.ctrlKey || event.altKey) return;
    const links = [
      ...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []),
    ];
    const at = links.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    links[Math.max(0, Math.min(links.length - 1, at + step))]?.focus();
  };
  return (
    <>
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b pr-2 pl-4">
        <h1 className="font-[550] text-[12px] text-foreground">Support</h1>
        {counts && counts.open > 0 && (
          <Badge variant="count" className="text-muted-foreground">
            {counts.open}
          </Badge>
        )}
        <div className="flex-1" />
        <ListSearch
          search={search.q}
          onSearch={(q) => go({ q: q || undefined }, true)}
          label="Search conversations"
          className="w-40 @max-[699px]/support:w-36"
        />
        <Button variant="ghost" size="icon" asChild>
          <Link
            to="/admin/support/reports"
            search={{ days: supportReportDefaultDays }}
            aria-label="Reports"
            title="How the team is doing"
          >
            <ChartLine />
          </Link>
        </Button>
        <Button variant="ghost" size="icon" asChild>
          <Link
            to="/admin/support/settings"
            aria-label="Settings"
            title="Where the chat shows"
          >
            <Settings />
          </Link>
        </Button>
      </div>
      <div className="grid shrink-0 gap-2 border-border border-b px-3 py-2.5">
        <Segmented
          type="single"
          aria-label="Status"
          value={filters.status}
          onValueChange={(value) =>
            value &&
            go({
              status:
                value === "open"
                  ? undefined
                  : (value as AdminSupportSearch["status"]),
            })
          }
        >
          {statusTabs.map((tab) => {
            const count =
              tab.value === "resolved" || tab.value === "all"
                ? undefined
                : counts?.[tab.value];
            return (
              <SegmentedItem
                key={tab.value}
                value={tab.value}
                className="gap-1"
              >
                {tab.label}
                {!!count && (
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    {count}
                  </span>
                )}
              </SegmentedItem>
            );
          })}
        </Segmented>
        <Segmented
          type="single"
          aria-label="Assigned to"
          value={assignee}
          onValueChange={(value) =>
            value &&
            value !== "teammate" &&
            go({ assignee: value === "everyone" ? undefined : value })
          }
        >
          <SegmentedItem value="everyone">Everyone</SegmentedItem>
          <SegmentedItem value="me" className="gap-1">
            Mine
            {!!counts?.mine && (
              <span className="text-[10px] text-muted-foreground tabular-nums">
                {counts.mine}
              </span>
            )}
          </SegmentedItem>
          <SegmentedItem value="none" className="gap-1">
            Unassigned
            {!!counts?.unassigned && (
              <span className="text-[10px] text-muted-foreground tabular-nums">
                {counts.unassigned}
              </span>
            )}
          </SegmentedItem>
          {teammate && (
            <SegmentedItem value="teammate" className="min-w-0 px-1.5">
              <span className="truncate">{teammate}</span>
            </SegmentedItem>
          )}
        </Segmented>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {inbox.isPending ? (
          <ul
            aria-busy="true"
            aria-label="Loading conversations"
            className="grid gap-1 p-1.5"
          >
            {[0, 1, 2, 3, 4].map((each) => (
              <li
                key={each}
                className="h-18 animate-pulse rounded-lg bg-muted/60"
                style={{ animationDelay: `${each * 80}ms` }}
              />
            ))}
          </ul>
        ) : inbox.isError ? (
          <div className="p-4">
            <QueryError error={inbox.error} retry={() => inbox.refetch()} />
          </div>
        ) : rows.length === 0 ? (
          <div className="grid justify-items-center gap-2.5 px-6 py-12 text-center">
            <span className="grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground">
              <Inbox aria-hidden className="size-4" />
            </span>
            <p className="max-w-64 text-muted-foreground leading-[1.5]">
              {emptyText(filters)}
            </p>
            {(filters.q || filters.assignee) && (
              <Button
                variant="secondary"
                onClick={() => go({ q: undefined, assignee: undefined })}
              >
                Show everyone's
              </Button>
            )}
          </div>
        ) : (
          <ol
            ref={list}
            aria-label="Conversations"
            className="grid gap-px p-1.5"
            onKeyDown={onKeyDown}
          >
            {rows.map((row) => (
              <li key={row.id}>
                <ConversationRow
                  item={row}
                  selected={row.id === openId}
                  fresh={isNew(row.id)}
                />
              </li>
            ))}
          </ol>
        )}
        {inbox.hasNextPage && (
          <div className="flex justify-center px-3 pt-1 pb-4">
            <Button
              variant="secondary"
              loading={inbox.isFetchingNextPage}
              onClick={() => void inbox.fetchNextPage()}
            >
              Load more
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

export function ConversationRow({
  item,
  selected = false,
  fresh = false,
}: {
  item: SupportListItem;
  selected?: boolean;
  fresh?: boolean;
}) {
  const name = customerName(item.customer);
  const typing = useCustomerTyping(item.id);
  return (
    <Link
      to="/admin/support/$conversationId"
      params={{ conversationId: item.id }}
      search={(prev: AdminSupportSearch) => ({ ...prev, panel: undefined })}
      data-row=""
      data-unread={item.unread || undefined}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "grid grid-cols-[28px_minmax(0,1fr)] gap-x-2.5 rounded-lg px-2.5 py-2.5 no-underline outline-none transition-colors duration-(--duration-fast) hover:bg-muted hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-tint-dimmed hover:bg-tint-dimmed",
        fresh && "animate-in-rise",
      )}
    >
      <span className="relative mt-0.5 self-start">
        <Avatar name={name} size="md" />
        {item.unread && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-tint ring-2 ring-background"
          />
        )}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              "min-w-0 truncate text-foreground",
              item.unread ? "font-[600]" : "font-[500]",
            )}
          >
            {name}
          </span>
          {item.customer.blocked && (
            <Badge variant="destructive" className="h-4 text-[10px]">
              Blocked
            </Badge>
          )}
          {isSampleConversation(item.id) && (
            <SampleDataBadge className="h-4 text-[10px]" />
          )}
          {item.snoozedUntil && (
            <Badge variant="neutral" className="h-4 shrink-0 text-[10px]">
              Until {laterTime(item.snoozedUntil)}
            </Badge>
          )}
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground tabular-nums">
            <time dateTime={item.lastMessageAt}>
              {shortTime(item.lastMessageAt)}
            </time>
          </span>
        </span>
        <span
          className={cn(
            "truncate",
            item.unread ? "text-foreground" : "text-foreground/85",
          )}
        >
          {item.subject}
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[11.5px]",
              typing
                ? "text-tint"
                : item.previewKind === "note"
                  ? "text-warning"
                  : "text-muted-foreground",
            )}
          >
            {typing ? "Typing…" : previewText(item)}
          </span>
          <Badge variant="outline" className="h-4 px-1 text-[10px]">
            {surfaceLabels[item.surface]}
          </Badge>
          {item.assignee ? (
            <span title={`Assigned to ${item.assignee.name}`}>
              <Avatar
                name={item.assignee.name}
                src={item.assignee.image}
                size="xs"
              />
              <span className="sr-only">Assigned to {item.assignee.name}</span>
            </span>
          ) : null}
        </span>
        {item.unread && <span className="sr-only">Unread</span>}
      </span>
    </Link>
  );
}
