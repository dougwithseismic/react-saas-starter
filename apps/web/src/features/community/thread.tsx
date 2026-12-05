/*
 * A post and its replies (one level deep): quoting a reply, marking one as
 * the answer to a question, editing (free for 15 minutes, then "edited",
 * with every earlier version kept), deleting, and a moderator's pin, close,
 * hide, restore and move. Opening it marks it read for the member.
 */
import {
  type CommunityLink,
  type CommunityOverview,
  type CommunityReply,
  type CommunityThread,
  communityHref,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { CheckCircle2, Quote } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ApiError } from "../../lib/auth-client";
import { sessionOptions } from "../auth/queries";
import { SiteLink, useEditing } from "../site/kit/editable";
import { signInHref } from "../site/paywall/actions";
import {
  AuthorBadge,
  AuthorName,
  Avatar,
  CommunityMarkdown,
  ConfirmButton,
  Popover,
  Reactions,
  When,
} from "./body";
import { useLiveChat } from "./chat";
import { EditComposer, ReplyComposer } from "./composer";
import { PostFlags } from "./feed";
import { ApprovalButtons, MuteButton, ReportButton } from "./moderation";
import { ThreadPoll } from "./poll";
import {
  communityKey,
  historyOptions,
  type ModerationAction,
  markThreadRead,
  moderate,
  movePost,
  problemOf,
  refreshCommunity,
  setAnswer,
  threadOptions,
} from "./queries";

export const actionLabels: Record<ModerationAction, string> = {
  hide: "Hide",
  unhide: "Show again",
  delete: "Delete",
  restore: "Restore",
  pin: "Pin",
  unpin: "Unpin",
  close: "Close",
  reopen: "Reopen",
};

/** Earlier versions of a post or reply, for its author and moderators. */
function History({
  postId,
  names,
}: {
  postId: string;
  names: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const history = useQuery({ ...historyOptions(postId), enabled: open });
  return (
    <details
      className="cm-history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Earlier versions</summary>
      {history.isPending ? (
        <p className="cm-muted">Loading…</p>
      ) : history.isError ? (
        <p className="cm-problem">{problemOf(history.error)}</p>
      ) : history.data.versions.length === 0 ? (
        <p className="cm-muted">It hasn't been edited.</p>
      ) : (
        <ol>
          {history.data.versions.map((version) => (
            <li key={version.id}>
              <p className="cm-muted cm-small">
                Replaced <When at={version.replacedAt} />
              </p>
              {version.title && <p className="cm-strong">{version.title}</p>}
              <CommunityMarkdown body={version.body} names={names} />
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

function LinkCard({ link }: { link: CommunityLink }) {
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      className="cm-link-card"
    >
      <span className="cm-muted cm-small">{link.site}</span>
      <span className="cm-strong">{link.title ?? link.url}</span>
      {link.description && <span className="cm-small">{link.description}</span>}
    </a>
  );
}

export function Removed({
  removed,
}: {
  removed: NonNullable<CommunityReply["removed"]>;
}) {
  return (
    <p className="cm-removed">
      {removed.kind === "held"
        ? "Waiting for a moderator's approval: until then only its author and the moderators see it."
        : removed.kind === "hidden"
          ? "Hidden by a moderator: members don't see it."
          : removed.restoreUntil
            ? `Deleted: members don't see it. A moderator can restore it until ${new Date(removed.restoreUntil).toLocaleDateString(undefined, { day: "numeric", month: "long" })}.`
            : "Deleted: members don't see it."}
    </p>
  );
}

export function useModerate(
  postId: string,
  onDone?: (action: ModerationAction) => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: ModerationAction) => moderate(postId, action),
    onSuccess: (_, action) => {
      void refreshCommunity(client);
      onDone?.(action);
    },
  });
}

export function Edited({ at }: { at: string | null }) {
  if (!at) return null;
  return (
    <>
      <span aria-hidden="true"> · </span>
      <span className="cm-edited" title={new Date(at).toLocaleString()}>
        edited
      </span>
    </>
  );
}

/** Who's reading, for "not your own post" (reports). */
function useViewerId() {
  const session = useQuery(sessionOptions);
  return session.data?.user?.id ?? null;
}

/** The spaces the viewer moderates, to mute someone in. */
function moderatedSpaces(overview: CommunityOverview) {
  return overview.spaces
    .filter((space) => space.moderator)
    .map((space) => ({ id: space.id, name: space.name }));
}

/** Report (a member, not their own) and mute (a moderator, a member's). */
export function MemberActions({
  postId,
  author,
  removed,
  overview,
  spaceId,
  moderator,
}: {
  postId: string;
  author: CommunityReply["author"];
  removed: boolean;
  overview: CommunityOverview;
  spaceId: string;
  moderator: boolean;
}) {
  const me = useViewerId();
  const writable = overview.signedIn && !overview.readOnly;
  const own = !!me && author.id === me;
  return (
    <>
      {/* A moderator acts on it rather than reporting it. */}
      {writable && !own && !removed && !moderator && (
        <ReportButton postId={postId} />
      )}
      {moderator && !own && author.id && author.role === "member" && (
        <MuteButton
          userId={author.id}
          name={author.name}
          spaces={moderatedSpaces(overview)}
          everywhere={false}
          space={spaceId}
        />
      )}
    </>
  );
}

function ReplyItem({
  reply,
  thread,
  space,
  overview,
  canReact,
  onQuote,
}: {
  reply: CommunityReply;
  thread: CommunityThread;
  space: string;
  overview: CommunityOverview;
  canReact: boolean;
  onQuote: (quote: { id: string; author: string }) => void;
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const act = useModerate(reply.id);
  const answer = useMutation({
    mutationFn: (on: boolean) =>
      setAnswer(thread.post.id, on ? reply.id : null),
    onSuccess: () => void refreshCommunity(client),
  });
  const can = reply.can;
  const problem = act.error ?? answer.error;
  return (
    <article
      id={`reply-${reply.id}`}
      className="cm-reply"
      data-answer={reply.answer || undefined}
      data-unread={reply.unread || undefined}
      data-removed={reply.removed?.kind}
    >
      <div className="cm-meta">
        <Avatar author={reply.author} size={28} />
        <span className="cm-meta-text">
          <AuthorName author={reply.author} />
          <AuthorBadge role={reply.author.role} level={reply.author.level} />
          <span aria-hidden="true"> · </span>
          <span className="cm-sr">, </span>
          <When at={reply.createdAt} />
          <Edited at={reply.editedAt} />
        </span>
        {reply.unread && (
          <span className="cm-flag" data-tone="new">
            New
          </span>
        )}
        {reply.answer && (
          <span className="cm-flag" data-tone="good">
            <CheckCircle2 size={12} aria-hidden="true" />
            Answer
          </span>
        )}
      </div>
      {reply.removed && <Removed removed={reply.removed} />}
      {reply.quote && (
        <blockquote className="cm-quote">
          {reply.quote.author && (
            <span className="cm-strong">{reply.quote.author} wrote:</span>
          )}
          <span>{reply.quote.excerpt}</span>
        </blockquote>
      )}
      {editing ? (
        <EditComposer
          postId={reply.id}
          space={space}
          body={reply.body}
          onDone={() => setEditing(false)}
        />
      ) : (
        <CommunityMarkdown body={reply.body} names={thread.names} />
      )}
      <div className="cm-card-foot">
        <Reactions
          postId={reply.id}
          reactions={reply.reactions}
          canReact={canReact && !reply.removed}
        />
        <div className="cm-actions-row">
          {thread.post.can.reply && !reply.removed && (
            <button
              type="button"
              className="cm-action"
              onClick={() =>
                onQuote({ id: reply.id, author: reply.author.name })
              }
            >
              <Quote size={14} aria-hidden="true" />
              Quote
            </button>
          )}
          {thread.post.can.answer && !reply.removed && (
            <button
              type="button"
              className="cm-action"
              disabled={answer.isPending}
              onClick={() => answer.mutate(!reply.answer)}
            >
              {reply.answer ? "Not the answer" : "Mark as answer"}
            </button>
          )}
          {can.edit && !editing && (
            <button
              type="button"
              className="cm-action"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          )}
          {can.moderate && reply.removed?.kind === "held" && (
            <ApprovalButtons postId={reply.id} />
          )}
          {can.moderate && reply.removed?.kind === "hidden" && (
            <button
              type="button"
              className="cm-action"
              disabled={act.isPending}
              onClick={() => act.mutate("unhide")}
            >
              {actionLabels.unhide}
            </button>
          )}
          {can.moderate && !reply.removed && (
            <button
              type="button"
              className="cm-action"
              disabled={act.isPending}
              onClick={() => act.mutate("hide")}
            >
              {actionLabels.hide}
            </button>
          )}
          {can.moderate && reply.removed?.kind === "deleted" && (
            <button
              type="button"
              className="cm-action"
              disabled={act.isPending}
              onClick={() => act.mutate("restore")}
            >
              {actionLabels.restore}
            </button>
          )}
          {can.delete && (
            <ConfirmButton
              label="Delete"
              question="Delete this reply?"
              disabled={act.isPending}
              onConfirm={() => act.mutate("delete")}
            />
          )}
          <MemberActions
            postId={reply.id}
            author={reply.author}
            removed={!!reply.removed}
            overview={overview}
            spaceId={thread.post.space.id}
            moderator={can.moderate}
          />
          {(can.edit || can.moderate) && (
            <History postId={reply.id} names={thread.names} />
          )}
        </div>
      </div>
      {problem && (
        <p role="alert" className="cm-problem">
          {problemOf(problem)}
        </p>
      )}
    </article>
  );
}

/** A moderator's move: to another space they moderate. */
function MoveButton({
  thread,
  overview,
  onMoved,
}: {
  thread: CommunityThread;
  overview: CommunityOverview;
  onMoved: (space: string) => void;
}) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  // A chat message stays in its chat; a post doesn't go into one.
  const targets = overview.spaces.filter(
    (space) =>
      space.moderator &&
      space.type !== "chat" &&
      space.id !== thread.post.space.id,
  );
  const move = useMutation({
    mutationFn: (spaceId: string) => movePost(thread.post.id, spaceId),
    onSuccess: ({ space }) => {
      setOpen(false);
      void refreshCommunity(client);
      onMoved(space);
    },
  });
  if (!targets.length) return null;
  return (
    <Popover
      label="Move to another space"
      open={open}
      onOpenChange={setOpen}
      trigger={(props) => (
        <button type="button" className="cm-action" {...props}>
          Move
        </button>
      )}
    >
      <p className="cm-muted cm-small">Move the post and its replies to:</p>
      <ul className="cm-people">
        {targets.map((space) => (
          <li key={space.id}>
            <button
              type="button"
              disabled={move.isPending}
              onClick={() => move.mutate(space.id)}
            >
              {space.emoji ? `${space.emoji} ` : ""}
              {space.name}
            </button>
          </li>
        ))}
      </ul>
      {move.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(move.error)}
        </p>
      )}
    </Popover>
  );
}

function ThreadMessage({ children }: { children: ReactNode }) {
  return <div className="cm-empty">{children}</div>;
}

export function Thread({
  postId,
  space,
  base,
  overview,
}: {
  postId: string;
  /** The space in the address. */
  space: string;
  base: string;
  overview: CommunityOverview;
}) {
  const editing = useEditing();
  const router = useRouter();
  const client = useQueryClient();
  const thread = useQuery(threadOptions(postId));
  const [quote, setQuote] = useState<{ id: string; author: string } | null>(
    null,
  );
  const [editingPost, setEditingPost] = useState(false);
  const writable = overview.signedIn && !overview.readOnly;
  const go = (href: string, replace = false) => {
    if (!editing) void router.navigate({ href, replace });
  };
  const act = useModerate(postId, (action) => {
    // An author's own delete: the post is gone for them.
    if (action === "delete" && !thread.data?.post.can.moderate)
      go(communityHref.space(base, thread.data?.post.space.slug ?? space));
  });

  // A chat message's thread (PRD 118, part B) is live too.
  const inSpace = thread.data?.post.space.id;
  const chatId =
    inSpace &&
    overview.spaces.find((each) => each.id === inSpace)?.type === "chat"
      ? inSpace
      : null;
  const threadKey = threadOptions(postId).queryKey;
  useLiveChat(chatId, (threadId) => {
    if (!threadId || threadId === postId)
      void client.invalidateQueries({ queryKey: threadKey });
  });

  // Opening the thread marks it read, once.
  const marked = useRef<string | null>(null);
  const loaded = thread.isSuccess;
  useEffect(() => {
    if (!loaded || !writable || marked.current === postId) return;
    marked.current = postId;
    markThreadRead(postId)
      .then(() =>
        Promise.all([
          client.invalidateQueries({ queryKey: [...communityKey, "overview"] }),
          client.invalidateQueries({ queryKey: [...communityKey, "feed"] }),
        ]),
      )
      .catch(() => {});
  }, [loaded, writable, postId, client]);

  // A moved post: its address follows it.
  const actual = thread.data?.post.space.slug;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a move only
  useEffect(() => {
    if (actual && actual !== space)
      go(communityHref.post(base, actual, postId), true);
  }, [actual, space, base, postId]);

  // A link to a reply scrolls to it once the thread is in.
  useEffect(() => {
    if (!loaded) return;
    const hash = window.location.hash.slice(1);
    if (hash.startsWith("reply-"))
      document.getElementById(hash)?.scrollIntoView({ block: "center" });
  }, [loaded]);

  if (thread.isPending)
    return (
      <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
        <span className="cm-sr">Loading the post</span>
      </div>
    );
  if (thread.isError) {
    const status =
      thread.error instanceof ApiError ? thread.error.status : undefined;
    return (
      <ThreadMessage>
        <p>
          {status === 404
            ? "This post isn't here. It may have been removed or moved."
            : problemOf(thread.error)}
        </p>
        {status === 401 && (
          <SiteLink
            href={signInHref(communityHref.post(base, space, postId))}
            className="site-btn"
            data-variant="dark"
          >
            Sign in
          </SiteLink>
        )}
        <SiteLink href={communityHref.home(base)} className="cm-link-button">
          Back to the community
        </SiteLink>
      </ThreadMessage>
    );
  }

  const { post, replies } = thread.data;
  const spaceCard = overview.spaces.find((each) => each.id === post.space.id);
  const chat = spaceCard?.type === "chat";
  const answer = post.answerId
    ? replies.find((reply) => reply.id === post.answerId)
    : undefined;
  const quoteReply = (next: { id: string; author: string }) => {
    setQuote(next);
    requestAnimationFrame(() => {
      const form = document.getElementById("community-reply");
      form?.scrollIntoView({ block: "center" });
      form?.querySelector<HTMLElement>("[contenteditable], textarea")?.focus();
    });
  };
  return (
    <div className="cm-thread">
      <nav className="cm-crumbs" aria-label="Breadcrumb">
        <SiteLink href={communityHref.home(base)}>Community</SiteLink>
        <span aria-hidden="true">/</span>
        <SiteLink href={communityHref.space(base, post.space.slug)}>
          {post.space.emoji ? `${post.space.emoji} ` : ""}
          {post.space.name}
        </SiteLink>
      </nav>
      <article
        className="cm-post"
        data-removed={post.removed?.kind}
        aria-labelledby="community-post-title"
      >
        <div className="cm-meta">
          <Avatar author={post.author} size={40} />
          <span className="cm-meta-text">
            <AuthorName author={post.author} />
            <AuthorBadge role={post.author.role} level={post.author.level} />
            <span aria-hidden="true"> · </span>
            <span className="cm-sr">, </span>
            <When at={post.createdAt} />
            <Edited at={post.editedAt} />
          </span>
        </div>
        <PostFlags post={post} inSpace />
        {post.removed && <Removed removed={post.removed} />}
        {editingPost ? (
          <EditComposer
            postId={post.id}
            space={post.space.slug}
            title={chat ? undefined : post.title}
            body={post.body}
            link={chat ? undefined : (post.link?.url ?? null)}
            titleNeeded={spaceCard?.type !== "discussion"}
            label={chat ? "Message" : undefined}
            onDone={() => setEditingPost(false)}
          />
        ) : (
          <>
            <h1 id="community-post-title" className="cm-post-title">
              {post.title || (
                <span className="cm-sr">
                  {chat ? "Message" : "Post"} by {post.author.name}
                </span>
              )}
            </h1>
            <CommunityMarkdown body={post.body} names={thread.data.names} />
            {post.link && <LinkCard link={post.link} />}
          </>
        )}
        {thread.data.poll && (
          <ThreadPoll postId={post.id} poll={thread.data.poll} />
        )}
        {answer && (
          <p className="cm-answer-note">
            <CheckCircle2 size={14} aria-hidden="true" />
            <a href={`#reply-${answer.id}`}>Answered by {answer.author.name}</a>
          </p>
        )}
        <div className="cm-card-foot">
          <Reactions
            postId={post.id}
            reactions={post.reactions}
            canReact={writable && !post.removed}
          />
          <div className="cm-actions-row">
            {post.can.edit && !editingPost && (
              <button
                type="button"
                className="cm-action"
                onClick={() => setEditingPost(true)}
              >
                Edit
              </button>
            )}
            {post.can.moderate && (
              <>
                <button
                  type="button"
                  className="cm-action"
                  disabled={act.isPending}
                  onClick={() => act.mutate(post.pinned ? "unpin" : "pin")}
                >
                  {post.pinned ? actionLabels.unpin : actionLabels.pin}
                </button>
                <button
                  type="button"
                  className="cm-action"
                  disabled={act.isPending}
                  onClick={() => act.mutate(post.closed ? "reopen" : "close")}
                >
                  {post.closed ? actionLabels.reopen : actionLabels.close}
                </button>
                {post.removed?.kind === "held" ? (
                  <ApprovalButtons postId={post.id} />
                ) : post.removed?.kind === "deleted" ? (
                  <button
                    type="button"
                    className="cm-action"
                    disabled={act.isPending}
                    onClick={() => act.mutate("restore")}
                  >
                    {actionLabels.restore}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cm-action"
                    disabled={act.isPending}
                    onClick={() => act.mutate(post.removed ? "unhide" : "hide")}
                  >
                    {post.removed ? actionLabels.unhide : actionLabels.hide}
                  </button>
                )}
                {!chat && (
                  <MoveButton
                    thread={thread.data}
                    overview={overview}
                    onMoved={(slug) =>
                      go(communityHref.post(base, slug, post.id), true)
                    }
                  />
                )}
              </>
            )}
            {post.can.delete && (
              <ConfirmButton
                label="Delete"
                question={
                  chat
                    ? "Delete this message? Members won't see it or its thread."
                    : "Delete this post? Members won't see it or its replies."
                }
                disabled={act.isPending}
                onConfirm={() => act.mutate("delete")}
              />
            )}
            <MemberActions
              postId={post.id}
              author={post.author}
              removed={!!post.removed}
              overview={overview}
              spaceId={post.space.id}
              moderator={post.can.moderate}
            />
            {(post.can.edit || post.can.moderate) && (
              <History postId={post.id} names={thread.data.names} />
            )}
          </div>
        </div>
        {act.isError && (
          <p role="alert" className="cm-problem">
            {problemOf(act.error)}
          </p>
        )}
      </article>
      <section
        className="cm-replies-section"
        aria-labelledby="community-replies"
      >
        <h2 id="community-replies" className="cm-section-title">
          {replies.length === 0
            ? "No replies yet"
            : replies.length === 1
              ? "1 reply"
              : `${replies.length} replies`}
        </h2>
        {replies.length > 0 && (
          <ol className="cm-reply-list">
            {replies.map((reply) => (
              <li key={reply.id}>
                <ReplyItem
                  reply={reply}
                  thread={thread.data}
                  space={post.space.slug}
                  overview={overview}
                  canReact={writable}
                  onQuote={quoteReply}
                />
              </li>
            ))}
          </ol>
        )}
        {post.can.reply ? (
          <ReplyComposer
            thread={thread.data}
            space={post.space.slug}
            slowMode={
              spaceCard && !spaceCard.moderator ? spaceCard.slowModeSeconds : 0
            }
            quote={quote}
            onClearQuote={() => setQuote(null)}
          />
        ) : (
          thread.data.replyNote && (
            <p className="cm-note">
              {thread.data.replyNote}
              {!overview.signedIn && (
                <>
                  {" "}
                  <SiteLink
                    href={signInHref(
                      communityHref.post(base, post.space.slug, post.id),
                    )}
                    className="cm-link-button"
                  >
                    Sign in
                  </SiteLink>
                </>
              )}
            </p>
          )
        )}
      </section>
    </div>
  );
}
