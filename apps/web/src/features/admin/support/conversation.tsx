/*
 * One support conversation in Admin → Support (PRD 140): its header (the
 * subject, status, who it's assigned to, Resolve or Reopen, Block), the
 * messages, the Reply and Note composer, and the customer beside it.
 * Opening it marks it read for the team. Status and assignee change on
 * screen at once and go back if the server says no; a reply shows once
 * it's saved, and what was typed stays until then.
 */
import {
  isSampleConversation,
  type SupportConversation,
  type SupportReply,
  type SupportStatus,
  type SupportUpdate,
  supportConversationSchema,
  supportStatuses,
  supportStatusLabels,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Avatar,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Ellipsis,
  PanelRight,
  RotateCcw,
  UserRound,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SampleDataBadge } from "../../../components/sample-data";
import { problemOf } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { laterTime } from "../../support/format";
import { Composer } from "./composer";
import { CustomerPanel } from "./customer-panel";
import { DraftStrip } from "./draft-strip";
import { customerName, surfaceLabels } from "./format";
import { useMe, useReadOnly, useTeam } from "./inbox";
import { MakeAnswerItem } from "./make-answer";
import { MessageList } from "./messages";
import {
  blockContact,
  conversationKey,
  conversationOptions,
  patchConversation,
  patchRows,
  readConversation,
  refreshSupport,
  sendReply,
  sendTeamTyping,
  unblockContact,
  updateConversation,
} from "./queries";
import { RatingStrip } from "./rating";
import type { AdminSupportSearch } from "./search";
import { SnoozeDialog, SnoozeMenu } from "./snooze";
import { useCustomerTyping } from "./typing";

const statusDots: Record<SupportStatus, string> = {
  open: "bg-tint",
  waiting: "bg-warning",
  snoozed: "bg-muted-foreground",
  resolved: "bg-success",
};
// Snoozing takes a time, so it's its own submenu.
const choosable = supportStatuses.filter((each) => each !== "snoozed");

const readOnlyNote =
  "The read-only demo can't reply, add notes, assign, resolve or block.";

export default function SupportConversationPane() {
  const { conversationId } = useParams({
    from: "/admin/support/$conversationId",
  });
  const query = useQuery(conversationOptions(conversationId));
  if (query.isPending)
    return (
      <div className="flex min-w-0 flex-1 flex-col" aria-busy="true">
        <div className="h-12.75 shrink-0 border-border border-b" />
        <div className="grid flex-1 content-end gap-3 p-4">
          {[44, 64, 36].map((width, index) => (
            <div
              key={width}
              className={cn(
                "h-10 animate-pulse rounded-2xl bg-muted/70",
                index === 1 && "justify-self-end",
              )}
              style={{ width: `${width}%` }}
            />
          ))}
        </div>
        <span className="sr-only">Opening the conversation</span>
      </div>
    );
  if (query.isError) {
    const gone = query.error instanceof ApiError && query.error.status === 404;
    return (
      <Problem
        text={
          gone
            ? "This conversation isn't here. It may have gone with the customer's account."
            : problemOf(query.error)
        }
        retry={gone ? undefined : () => void query.refetch()}
      />
    );
  }
  // A conversation of its own starts at its newest message.
  return <Loaded key={conversationId} data={query.data} />;
}

function BackToList() {
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className="@min-[700px]/support:hidden"
    >
      <Link
        to="/admin/support"
        search={(prev: AdminSupportSearch) => ({ ...prev, panel: undefined })}
        aria-label="Back to conversations"
      >
        <ChevronLeft />
      </Link>
    </Button>
  );
}

function Problem({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center border-border border-b px-2">
        <BackToList />
      </div>
      <div
        role="alert"
        className="m-auto grid max-w-80 justify-items-center gap-3 p-6 text-center"
      >
        <p className="text-muted-foreground leading-[1.5]">{text}</p>
        <div className="flex gap-2">
          {retry && (
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          )}
          <Button asChild variant="secondary">
            <Link
              to="/admin/support"
              search={(prev: AdminSupportSearch) => ({
                ...prev,
                panel: undefined,
              })}
            >
              Back to conversations
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Marks the conversation read for the team when it has something unread. */
function useMarkRead(data: SupportConversation, readOnly: boolean) {
  const client = useQueryClient();
  const marked = useRef<string | null>(null);
  const { id, unread, lastMessageAt } = data.conversation;
  useEffect(() => {
    if (readOnly || !unread) return;
    const mark = () => {
      const key = `${id}:${lastMessageAt}`;
      if (document.visibilityState !== "visible" || marked.current === key)
        return;
      marked.current = key;
      patchRows(client, id, (row) => ({ ...row, unread: false }));
      patchConversation(client, id, (current) => ({
        ...current,
        conversation: { ...current.conversation, unread: false },
      }));
      readConversation(id)
        .then(() =>
          client.invalidateQueries({ queryKey: ["admin", "overview"] }),
        )
        .catch(() => {
          marked.current = null;
        });
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [client, id, unread, lastMessageAt, readOnly]);
}

function Loaded({ data }: { data: SupportConversation }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/support/$conversationId" });
  const readOnly = useReadOnly();
  const me = useMe();
  const team = useTeam(search);
  const { conversation, panel, messages } = data;
  const id = conversation.id;
  const name = customerName(conversation.customer);
  useMarkRead(data, readOnly);
  // The messages stay at the newest unless someone has scrolled up to read.
  const scroller = useRef<HTMLElement>(null);
  const stick = useRef(true);

  const update = useMutation({
    mutationFn: (input: SupportUpdate) => updateConversation(id, input),
    onMutate: async (input) => {
      await client.cancelQueries({ queryKey: conversationKey(id) });
      const before = client.getQueryData<SupportConversation>(
        conversationKey(id),
      );
      const assignee =
        input.assigneeId === undefined
          ? undefined
          : input.assigneeId === null
            ? null
            : (team.find((each) => each.id === input.assigneeId) ?? null);
      const change = <T extends SupportConversation["conversation"]>(
        row: T,
      ) => ({
        ...row,
        status: input.status ?? row.status,
        snoozedUntil: input.status
          ? (input.snoozeUntil ?? null)
          : row.snoozedUntil,
        assignee: assignee === undefined ? row.assignee : assignee,
      });
      patchConversation(client, id, (current) => ({
        ...current,
        conversation: change(current.conversation),
      }));
      patchRows(client, id, change);
      return { before };
    },
    onError: (failure, _input, context) => {
      if (context?.before)
        client.setQueryData(conversationKey(id), context.before);
      toast.error(problemOf(failure));
    },
    onSuccess: (result, input, context) => {
      const saved = supportConversationSchema.safeParse(result);
      if (saved.success) client.setQueryData(conversationKey(id), saved.data);
      const was = context?.before?.conversation.status;
      // Undone, a snooze comes back with its time, or as open once it's past.
      const undo = (): SupportUpdate => {
        const until = context?.before?.conversation.snoozedUntil;
        if (was !== "snoozed") return { status: was };
        return until && Date.parse(until) > Date.now()
          ? { status: "snoozed", snoozeUntil: until }
          : { status: "open" };
      };
      if (input.status === "resolved" && was && was !== "resolved")
        toast.success("Resolved", {
          action: { label: "Undo", onClick: () => update.mutate(undo()) },
        });
      if (input.snoozeUntil)
        toast.success(`Snoozed until ${laterTime(input.snoozeUntil)}`);
    },
    onSettled: () => refreshSupport(client, id),
  });

  const block = useMutation({
    mutationFn: (on: boolean) =>
      on
        ? blockContact(conversation.customer.contactId)
        : unblockContact(conversation.customer.contactId),
    onSuccess: (_result, on) => {
      toast.success(
        on ? `${name} is blocked from support` : `${name} can write again`,
      );
      refreshSupport(client, id);
    },
    onError: (failure) => toast.error(problemOf(failure)),
  });

  const onSend = async (input: SupportReply) => {
    const result = await sendReply(id, input);
    stick.current = true;
    const parsed = supportConversationSchema.safeParse(result);
    if (parsed.success) client.setQueryData(conversationKey(id), parsed.data);
    else await client.refetchQueries({ queryKey: conversationKey(id) });
    refreshSupport(client);
    if (input.resolve) toast.success("Replied and resolved");
  };

  const newest = messages.at(-1)?.id;
  const typing = useCustomerTyping(id);
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new message, or "Typing…"
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [newest, typing]);

  const status = conversation.status;
  const assignee = conversation.assignee;
  const showPanel = search.panel === "customer";
  const setPanel = (open: boolean) =>
    void navigate({
      to: ".",
      search: (prev: AdminSupportSearch) => ({
        ...prev,
        panel: open ? "customer" : undefined,
      }),
    });
  const [blocking, setBlocking] = useState(false);
  const [picking, setPicking] = useState(false);
  const snooze = (until: Date) =>
    update.mutate({ status: "snoozed", snoozeUntil: until.toISOString() });
  const statusLabel =
    status === "snoozed" && conversation.snoozedUntil
      ? `Snoozed until ${laterTime(conversation.snoozedUntil)}`
      : supportStatusLabels[status];
  const locked = readOnly || update.isPending;

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-border border-b py-2 pr-2.5 pl-2 @min-[700px]/support:min-h-12.75 @min-[700px]/support:pl-4">
          <BackToList />
          <div className="grid min-w-0 flex-1 basis-40 leading-[1.3]">
            <h2 className="flex min-w-0 items-center gap-1.5 font-[550] text-[13px] text-foreground">
              <span className="truncate">{conversation.subject}</span>
              {isSampleConversation(conversation.id) && (
                <SampleDataBadge className="h-4 shrink-0 text-[10px]" />
              )}
            </h2>
            <span className="truncate text-[11px] text-muted-foreground">
              {name} · {surfaceLabels[conversation.surface]}
              {conversation.customer.blocked && " · Blocked"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 @max-[699px]/support:w-full">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  disabled={locked}
                  aria-label={`Status: ${statusLabel}`}
                  className="gap-1.5"
                >
                  <span
                    aria-hidden
                    className={cn("size-2 rounded-full", statusDots[status])}
                  />
                  <span className="max-w-36 truncate">{statusLabel}</span>
                  <ChevronDown className="size-2.5! text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup
                  value={status}
                  onValueChange={(value) =>
                    value !== status &&
                    update.mutate({ status: value as SupportStatus })
                  }
                >
                  {choosable.map((each) => (
                    <DropdownMenuRadioItem key={each} value={each}>
                      <span
                        aria-hidden
                        className={cn("size-2 rounded-full", statusDots[each])}
                      />
                      {supportStatusLabels[each]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                {/* A resolved conversation can't be snoozed: the server would
                    refuse it, since the customer would see it reopen. */}
                {status !== "resolved" && (
                  <>
                    <DropdownMenuSeparator />
                    <SnoozeMenu
                      onSnooze={snooze}
                      onPick={() => setPicking(true)}
                    />
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  disabled={locked}
                  aria-label={
                    assignee ? `Assigned to ${assignee.name}` : "Assign someone"
                  }
                  className="min-w-0 gap-1.5"
                >
                  {assignee ? (
                    <Avatar
                      name={assignee.name}
                      src={assignee.image}
                      size="xs"
                    />
                  ) : (
                    <UserRound className="text-muted-foreground" />
                  )}
                  <span className="max-w-28 truncate">
                    {assignee
                      ? assignee.id === me
                        ? "You"
                        : assignee.name
                      : "Unassigned"}
                  </span>
                  <ChevronDown className="size-2.5! text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                {me && assignee?.id !== me && (
                  <>
                    <DropdownMenuItem
                      onSelect={() => update.mutate({ assigneeId: me })}
                    >
                      Assign to me
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuLabel>The team</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={assignee?.id ?? ""}
                  onValueChange={(value) =>
                    value !== (assignee?.id ?? "") &&
                    update.mutate({ assigneeId: value || null })
                  }
                >
                  <DropdownMenuRadioItem value="">
                    Unassigned
                  </DropdownMenuRadioItem>
                  {team.map((teammate) => (
                    <DropdownMenuRadioItem
                      key={teammate.id}
                      value={teammate.id}
                    >
                      <Avatar
                        name={teammate.name}
                        src={teammate.image}
                        size="xs"
                      />
                      <span className="truncate">
                        {teammate.name}
                        {teammate.id === me ? " (you)" : ""}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {status === "resolved" ? (
              <Button
                variant="secondary"
                disabled={locked}
                onClick={() => update.mutate({ status: "open" })}
              >
                <RotateCcw />
                Reopen
              </Button>
            ) : (
              <Button
                variant="secondary"
                disabled={locked}
                onClick={() => update.mutate({ status: "resolved" })}
              >
                <Check />
                Resolve
              </Button>
            )}
            <span className="flex-1 @min-[700px]/support:hidden" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="More">
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {conversation.customer.blocked ? (
                  <DropdownMenuItem
                    disabled={readOnly || block.isPending}
                    onSelect={() => block.mutate(false)}
                  >
                    Unblock {name}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={readOnly || block.isPending}
                    onSelect={() => setBlocking(true)}
                  >
                    Block {name}…
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() =>
                    void navigator.clipboard
                      ?.writeText(window.location.href)
                      .then(() => toast.success("Link copied"))
                  }
                >
                  Copy link
                </DropdownMenuItem>
                {status === "resolved" && (
                  <MakeAnswerItem conversationId={id} disabled={readOnly} />
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Customer details"
              aria-pressed={showPanel}
              className="@min-[1000px]/support:hidden"
              onClick={() => setPanel(!showPanel)}
            >
              <PanelRight />
            </Button>
          </div>
        </header>
        {conversation.customer.blocked && (
          <p className="shrink-0 border-border border-b bg-(--fr-destructive-dimmed) px-4 py-1.5 text-[11.5px] text-destructive">
            {name} is blocked: what they send is dropped, and they aren't told.
          </p>
        )}
        {data.rating && <RatingStrip rating={data.rating} me={me} />}
        <section
          ref={scroller}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region takes focus for the keyboard
          tabIndex={0}
          aria-label={`Conversation with ${name}`}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pt-2 pb-3 outline-none max-sm:px-3"
          onScroll={(event) => {
            const element = event.currentTarget;
            stick.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              80;
          }}
        >
          <div className="mt-auto" />
          <MessageList
            messages={messages}
            customer={name}
            customerReadAt={data.customerReadAt}
            typing={typing}
          />
        </section>
        <DraftStrip
          conversationId={id}
          customer={name}
          readOnly={readOnly}
          onSent={() => {
            stick.current = true;
          }}
        />
        <Composer
          key={id}
          draftKey={id}
          customer={name}
          firstName={conversation.customer.name}
          canResolve={status !== "resolved"}
          disabled={readOnly ? readOnlyNote : null}
          onSend={onSend}
          onTyping={readOnly ? null : () => sendTeamTyping(id)}
        />
      </div>
      <aside
        aria-label="Customer"
        className={cn(
          "flex-col overflow-y-auto overscroll-contain border-border border-l bg-panel",
          "@min-[1000px]/support:static @min-[1000px]/support:flex @min-[1000px]/support:w-[280px] @min-[1200px]/support:w-[300px] @min-[1000px]/support:shrink-0 @min-[1000px]/support:shadow-none",
          showPanel
            ? "absolute inset-y-0 right-0 z-20 flex w-[340px] shadow-popover @max-[699px]/support:w-full @max-[699px]/support:border-l-0"
            : "hidden",
        )}
        onKeyDown={(event) => {
          if (event.key === "Escape" && showPanel) setPanel(false);
        }}
      >
        <div className="sticky top-0 z-[1] flex h-12.75 shrink-0 items-center gap-1 border-border border-b bg-panel px-2 @min-[1000px]/support:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to the conversation"
            onClick={() => setPanel(false)}
          >
            <ChevronLeft />
          </Button>
          <span className="font-[550] text-[12px] text-foreground">
            Customer
          </span>
        </div>
        <CustomerPanel panel={panel} conversation={conversation} />
      </aside>
      <SnoozeDialog
        open={picking}
        onOpenChange={setPicking}
        onSnooze={snooze}
      />
      <AlertDialog open={blocking} onOpenChange={setBlocking}>
        <AlertDialogContent>
          <AlertDialogTitle>Block {name} from support?</AlertDialogTitle>
          <AlertDialogDescription>
            What they send from the chat is accepted and dropped, and they
            aren't told. Their conversations stay here. You can unblock them
            from this menu.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => block.mutate(true)}>
              Block
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
