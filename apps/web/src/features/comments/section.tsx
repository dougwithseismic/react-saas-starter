/*
 * The Comments section under a course lesson or a newsletter post (PRD 101,
 * part B): pinned comments first, then oldest first, each with its replies
 * one level deep, a heart with its real count, and the teacher's or
 * author's mark. Members write in a compact editor (bold, italic, links,
 * code and lists), edit for 15 minutes, delete their own and report
 * others'. A held comment shows to its author marked "Waiting for
 * approval"; admins see held and hidden comments with their actions in
 * place, and Admin → Comments has the rest.
 *
 * A post's comments come with the page's server render, as anyone signed
 * out reads them (names only, no write box); the browser then reads them
 * again with the member's session and shows what they can do.
 */
import {
  type Comments as CommentsData,
  type CommentTargetKind,
  type CommentThreadItem,
  type Comment as CommentType,
  commentBodyProblem,
  memberCommentLimits,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, MessageSquare, Pin } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { RichTextEditor } from "../../components/rich-text";
import "../../components/rich-text/rich-text.css";
import { ApiError } from "../../lib/auth-client";
import "../answers/answers.css";
import {
  AuthorName,
  Avatar,
  CommunityMarkdown,
  ConfirmButton,
  When,
} from "../community/body";
import "../community/community.css";
import { ReportButton } from "../community/moderation";
import { problemOf } from "../community/queries";
import { signInHref } from "../site/paywall/actions";
import "./comments.css";
import {
  addComment,
  commentsOptions,
  deleteComment,
  editComment,
  heartComment,
  moderateComment,
  refreshComments,
  reportComment,
} from "./queries";

const noNames: Record<string, string> = {};
const markLabels = { teacher: "Teacher", author: "Author" } as const;

/** The section, or nothing where comments are off. */
export function Comments({
  kind,
  id,
}: {
  kind: CommentTargetKind;
  id: string;
}) {
  const headingId = useId();
  const query = useQuery(commentsOptions(kind, id));
  // Until the browser has read them with the member's session, what they
  // can do isn't known: a server render's copy is the signed-out one.
  const live = query.isFetchedAfterMount;
  if (query.isPending)
    return (
      <section className="cmt" aria-busy="true" aria-label="Comments">
        <div className="cm-skeleton" />
      </section>
    );
  if (query.isError) {
    // A lesson the viewer can't open, or one that's gone: nothing to show.
    if (query.error instanceof ApiError && query.error.status < 500)
      return null;
    return (
      <section className="cmt" aria-label="Comments">
        <p className="cm-note">
          Comments couldn't load.{" "}
          <button
            type="button"
            className="cm-fresh"
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </p>
      </section>
    );
  }
  const data = query.data;
  // Off here: members see nothing; an admin sees what was left, marked.
  if (!data.open && !data.viewer.admin) return null;
  return (
    <section className="cmt" id="comments" aria-labelledby={headingId}>
      <h2 className="cmt-title" id={headingId}>
        Comments
        {data.count > 0 && <span className="cmt-count">{data.count}</span>}
      </h2>
      {live &&
        (data.viewer.canWrite ? (
          <Composer kind={kind} id={id} />
        ) : (
          data.viewer.why && <WhyNot data={data} />
        ))}
      {data.comments.length === 0 ? (
        <p className="cm-muted cmt-empty">
          {data.viewer.canWrite
            ? "No comments yet. Ask a question or say what helped."
            : "No comments yet."}
        </p>
      ) : (
        <ol className="cmt-list">
          {data.comments.map((comment) => (
            <Thread
              key={comment.id}
              comment={comment}
              data={data}
              live={live}
            />
          ))}
        </ol>
      )}
      {data.more && (
        <p className="cm-muted cm-small">
          Showing the first {memberCommentLimits.page} comments.
        </p>
      )}
    </section>
  );
}

/** Why they can't write here, with the way in when there is one. */
function WhyNot({ data }: { data: CommentsData }) {
  return (
    <p className="cm-note cmt-why">
      {data.viewer.why}
      {!data.viewer.signedIn && (
        <>
          {" "}
          <a className="cmt-link" href={signInHref(window.location.pathname)}>
            Sign in
          </a>
        </>
      )}
    </p>
  );
}

function Thread({
  comment,
  data,
  live,
}: {
  comment: CommentThreadItem;
  data: CommentsData;
  live: boolean;
}) {
  const [replying, setReplying] = useState(false);
  const canReply =
    live && data.viewer.canWrite && !comment.deleted && !comment.hidden;
  return (
    <li className="cmt-thread">
      <Item
        comment={comment}
        data={data}
        live={live}
        onReply={canReply ? () => setReplying(true) : undefined}
      />
      {(comment.replies.length > 0 || replying) && (
        <ol className="cmt-replies">
          {comment.replies.map((reply) => (
            <li key={reply.id}>
              <Item comment={reply} data={data} live={live} />
            </li>
          ))}
          {replying && (
            <li>
              <Composer
                kind={data.kind}
                id={data.id}
                parentId={comment.id}
                onDone={() => setReplying(false)}
              />
            </li>
          )}
        </ol>
      )}
    </li>
  );
}

/** Still inside its 15 minutes' editing, by the clock here. */
function useEditable(until: string | null) {
  const [now, setNow] = useState(() => Date.now());
  const left = until ? Date.parse(until) - now : 0;
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(left, 60_000));
    return () => clearTimeout(timer);
  }, [left]);
  return left > 0;
}

function Item({
  comment,
  data,
  live,
  onReply,
}: {
  comment: CommentType;
  data: CommentsData;
  live: boolean;
  onReply?: () => void;
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const editable = useEditable(comment.editableUntil);
  const admin = live && data.viewer.admin;
  const writable = live && data.viewer.signedIn && data.viewer.canWrite;
  const settle = () => refreshComments(client);
  // A heart changes only this thread: Admin's lists don't show hearts.
  const heart = useMutation({
    mutationFn: () => heartComment(comment.id, !comment.hearted),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: commentsOptions(data.kind, data.id).queryKey,
      }),
  });
  const remove = useMutation({
    mutationFn: () => deleteComment(comment.id),
    onSuccess: settle,
  });
  const act = useMutation({
    mutationFn: (action: Parameters<typeof moderateComment>[1]) =>
      moderateComment(comment.id, action),
    onSuccess: settle,
  });
  const problem = heart.error ?? remove.error ?? act.error;
  if (comment.deleted)
    return (
      <article id={`comment-${comment.id}`} className="cmt-item" data-deleted>
        <p className="cm-muted cm-small">Deleted. Its replies stay below.</p>
      </article>
    );
  // Hearting is joining in, like writing; taking one back always works.
  const canHeart =
    live &&
    (data.viewer.canWrite || comment.hearted) &&
    !comment.mine &&
    !comment.held &&
    !comment.hidden;
  return (
    <article
      id={`comment-${comment.id}`}
      className="cmt-item"
      data-held={comment.held || undefined}
      data-hidden={comment.hidden || undefined}
      data-pinned={comment.pinned || undefined}
    >
      <div className="cm-meta">
        <Avatar author={comment.author} size={28} />
        <span className="cm-meta-text">
          <AuthorName author={comment.author} />
          {comment.author.mark && (
            <span className="cm-badge">{markLabels[comment.author.mark]}</span>
          )}
          <span aria-hidden="true"> · </span>
          <span className="cm-sr">, </span>
          <When at={comment.createdAt} />
          {comment.edited && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="cm-edited">edited</span>
            </>
          )}
        </span>
      </div>
      {(comment.pinned || comment.held || comment.hidden) && (
        <div className="cm-flags">
          {comment.pinned && (
            <span className="cm-flag">
              <Pin size={12} aria-hidden="true" />
              Pinned
            </span>
          )}
          {comment.held && (
            <span className="cm-flag" data-tone="removed">
              Waiting for approval
            </span>
          )}
          {comment.hidden && (
            <span className="cm-flag" data-tone="removed">
              Hidden
            </span>
          )}
        </div>
      )}
      {comment.held && comment.mine && (
        <p className="cm-muted cm-small">
          Only you can see it until it's approved.
        </p>
      )}
      {editing ? (
        <EditBody comment={comment} onDone={() => setEditing(false)} />
      ) : (
        <CommunityMarkdown body={comment.body} names={noNames} />
      )}
      <div className="cmt-foot">
        <button
          type="button"
          className="cm-reaction cmt-heart"
          aria-pressed={comment.hearted}
          data-still={!canHeart || undefined}
          aria-label={`Helpful, ${comment.hearts} ${comment.hearts === 1 ? "heart" : "hearts"}`}
          disabled={!canHeart || heart.isPending}
          onClick={() => heart.mutate()}
        >
          <Heart
            size={15}
            aria-hidden="true"
            fill={comment.hearted ? "currentColor" : "none"}
          />
          {comment.hearts}
        </button>
        <div className="cm-actions-row cmt-actions">
          {onReply && (
            <button type="button" className="cm-action" onClick={onReply}>
              <MessageSquare size={14} aria-hidden="true" />
              Reply
            </button>
          )}
          {comment.mine && editable && !editing && writable && (
            <button
              type="button"
              className="cm-action"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          )}
          {comment.mine && live && (
            <ConfirmButton
              label="Delete"
              question="Delete your comment?"
              disabled={remove.isPending}
              onConfirm={() => remove.mutate()}
            />
          )}
          {live &&
            data.viewer.signedIn &&
            !comment.mine &&
            !admin &&
            !comment.hidden && (
              <ReportButton
                send={(input) => reportComment(comment.id, input)}
                told="The site's team will take a look, and they won't know it was you."
              />
            )}
          {admin && comment.held && (
            <button
              type="button"
              className="cm-action"
              disabled={act.isPending}
              onClick={() => act.mutate("approve")}
            >
              Approve
            </button>
          )}
          {admin && (
            <button
              type="button"
              className="cm-action"
              disabled={act.isPending}
              onClick={() => act.mutate(comment.hidden ? "unhide" : "hide")}
            >
              {comment.hidden ? "Show" : "Hide"}
            </button>
          )}
          {admin && !comment.parentId && !comment.held && !comment.hidden && (
            <button
              type="button"
              className="cm-action"
              disabled={act.isPending}
              onClick={() => act.mutate(comment.pinned ? "unpin" : "pin")}
            >
              {comment.pinned ? "Unpin" : "Pin"}
            </button>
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

/** The comment field: the compact editor with code, counted as Markdown. */
function BodyField({
  id,
  value,
  onChange,
  label,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
}) {
  return (
    <RichTextEditor
      id={id}
      value={value}
      onChange={onChange}
      kind="comment"
      variant="comment"
      limit={memberCommentLimits.body}
      placeholder={placeholder}
      label={label}
      commitDelay={100}
      minHeight={72}
    />
  );
}

/** A new comment, or a reply to one. */
function Composer({
  kind,
  id,
  parentId = null,
  onDone,
}: {
  kind: CommentTargetKind;
  id: string;
  parentId?: string | null;
  onDone?: () => void;
}) {
  const client = useQueryClient();
  const fieldId = useId();
  const [body, setBody] = useState("");
  // A new editor after each send, so it opens empty.
  const [round, setRound] = useState(0);
  const [website, setWebsite] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const send = useMutation({
    mutationFn: () => addComment(kind, id, { body, parentId, website }),
    onSuccess: (made) => {
      refreshComments(client);
      setBody("");
      setRound((n) => n + 1);
      // A reply closes: it shows in place, marked when it waits.
      if (onDone) onDone();
      else setHeld(made.held);
    },
    onError: (error) => setProblem(problemOf(error)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const why = commentBodyProblem(body);
    setProblem(why);
    setHeld(false);
    if (!why) send.mutate();
  };
  const reply = parentId !== null;
  return (
    <form
      className="cmt-composer"
      onSubmit={submit}
      aria-label={reply ? "Reply" : "New comment"}
    >
      <BodyField
        key={round}
        id={fieldId}
        value={body}
        onChange={setBody}
        label={reply ? "Your reply" : "Your comment"}
        placeholder={reply ? "Write a reply" : "Add a comment"}
      />
      {/* Hidden from people; form-filling bots fill it in. */}
      <div className="cm-sr" aria-hidden="true">
        <label>
          Website
          <input
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </label>
      </div>
      {problem && (
        <p role="alert" className="cm-problem">
          {problem}
        </p>
      )}
      {held && (
        <p role="status" className="cm-note">
          Thanks. It shows to everyone once it's approved; until then only you
          can see it.
        </p>
      )}
      <div className="cmt-composer-actions">
        {onDone && (
          <button type="button" className="cm-action" onClick={onDone}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={send.isPending}
        >
          {send.isPending ? "Posting…" : reply ? "Reply" : "Comment"}
        </button>
      </div>
    </form>
  );
}

function EditBody({
  comment,
  onDone,
}: {
  comment: CommentType;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const fieldId = useId();
  const [body, setBody] = useState(comment.body);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => editComment(comment.id, body),
    onSuccess: () => {
      refreshComments(client);
      onDone();
    },
    onError: (error) => setProblem(problemOf(error)),
  });
  return (
    <form
      className="cmt-composer"
      aria-label="Edit comment"
      onSubmit={(event) => {
        event.preventDefault();
        const why = commentBodyProblem(body);
        setProblem(why);
        if (!why) save.mutate();
      }}
    >
      <BodyField
        id={fieldId}
        value={body}
        onChange={setBody}
        label="Your comment"
        placeholder="Add a comment"
      />
      {problem && (
        <p role="alert" className="cm-problem">
          {problem}
        </p>
      )}
      <div className="cmt-composer-actions">
        <button type="button" className="cm-action" onClick={onDone}>
          Cancel
        </button>
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={save.isPending}
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
