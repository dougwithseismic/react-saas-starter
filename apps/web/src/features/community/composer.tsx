/*
 * Writing in the community: a new post (title, body, an optional link and
 * "this is a question"), a reply (quoting one or not) and an edit of
 * either. The body is PRD 97's rich text editor, with images uploaded to
 * the media library's Community folder and @mentions picked from the
 * people who can read the space (the editor's link box finds them too).
 */
import {
  blankPoll,
  type CommunityThread,
  communityBodyProblem,
  communityLimits,
  mentionMarkdown,
  type PollSettings,
  type SpaceCard,
  slowModeLabel,
} from "@repo/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AtSign, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import {
  RichTextEditor,
  type RichTextProviders,
} from "../../components/rich-text";
import "../../components/rich-text/rich-text.css";
import { pollProblem } from "../polls/draft";
import { Popover } from "./body";
import { PollFields } from "./poll";
import {
  communityKey,
  createPost,
  editPost,
  problemOf,
  replyTo,
  searchMembers,
  uploadCommunityImage,
} from "./queries";

/** The editor's helpers: uploads, and members in the link box. */
function useProviders(space: string | null): RichTextProviders {
  return useMemo(
    () => ({
      uploadImage: (file, { onProgress, signal }) =>
        uploadCommunityImage(file, { onProgress, signal }),
      searchLinks: space
        ? async (query, signal) => {
            const q = query.replace(/^@/, "").trim();
            if (!q) return [];
            const { people } = await searchMembers(space, q, signal);
            return people.map((person) => ({
              href: `#member-${person.id}`,
              title: `@${person.name}`,
              kind: "Member",
            }));
          }
        : undefined,
    }),
    [space],
  );
}

/** Finds someone who can read the space and adds an @mention of them. */
export function MentionButton({
  space,
  onPick,
}: {
  space: string;
  onPick: (person: { id: string; name: string }) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  useEffect(() => {
    const term = q.trim();
    if (!open || !term) {
      setPeople([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState("loading");
      searchMembers(space, term, controller.signal)
        .then((found) => {
          setPeople(found.people);
          setState("idle");
        })
        .catch((error: unknown) => {
          if ((error as Error).name !== "AbortError") setState("error");
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, q, space]);
  return (
    <Popover
      label="Mention someone"
      open={open}
      onOpenChange={setOpen}
      trigger={(props) => (
        <button type="button" className="cm-tool" {...props}>
          <AtSign size={16} aria-hidden="true" />
          Mention
        </button>
      )}
    >
      <label htmlFor={id} className="cm-sr">
        Name
      </label>
      <input
        id={id}
        className="cm-input"
        placeholder="Type a name"
        value={q}
        autoComplete="off"
        maxLength={60}
        // biome-ignore lint/a11y/noAutofocus: the popover opens to search
        autoFocus
        onChange={(event) => setQ(event.target.value)}
      />
      {state === "error" ? (
        <p className="cm-muted">Couldn't search. Try again.</p>
      ) : q.trim() && state === "idle" && people.length === 0 ? (
        <p className="cm-muted">
          Nobody by that name has taken part in this space yet.
        </p>
      ) : (
        <ul className="cm-people">
          {people.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(person);
                  setOpen(false);
                  setQ("");
                }}
              >
                {person.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}

const withMention = (body: string, person: { id: string; name: string }) => {
  const gap = !body || /\s$/.test(body) ? "" : " ";
  return `${body}${gap}${mentionMarkdown(person)} `;
};

function BodyField({
  id,
  value,
  onChange,
  space,
  placeholder,
  minHeight,
  label,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  space: string | null;
  placeholder: string;
  minHeight: number;
  label: string;
}) {
  const providers = useProviders(space);
  return (
    <div className="cm-body-field">
      <RichTextEditor
        id={id}
        value={value}
        onChange={onChange}
        kind="community-post"
        outline="standard"
        limit={communityLimits.body}
        placeholder={placeholder}
        label={label}
        commitDelay={100}
        minHeight={minHeight}
        providers={providers}
      />
      {space && (
        <div className="cm-tools">
          <MentionButton
            space={space}
            onPick={(person) => onChange(withMention(value, person))}
          />
        </div>
      )}
    </div>
  );
}

const bodyProblem = (body: string) =>
  body.trim() ? communityBodyProblem(body) : "Write something first.";

/** A new post, in one space or a space chosen from those open to posts. */
export function PostComposer({
  spaces,
  space: fixed,
  onPosted,
  onCancel,
}: {
  /** The spaces this member can post in. */
  spaces: SpaceCard[];
  /** The space it goes in; without one, the member picks. */
  space?: SpaceCard;
  onPosted: (made: { id: string; space: string }) => void;
  onCancel?: () => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const [slug, setSlug] = useState(fixed?.slug ?? spaces[0]?.slug ?? "");
  const space = fixed ?? spaces.find((each) => each.slug === slug);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [linking, setLinking] = useState(false);
  const [question, setQuestion] = useState(false);
  const [poll, setPoll] = useState<PollSettings | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const titleNeeded = space?.type !== "discussion";
  const send = useMutation({
    mutationFn: () =>
      createPost(slug, {
        title: title.trim(),
        body,
        link: linking && link.trim() ? link.trim() : null,
        question: space?.type !== "announcements" && question,
        poll,
      }),
    onSuccess: (made) => {
      void client.invalidateQueries({ queryKey: communityKey });
      onPosted(made);
    },
    onError: (error) => setProblem(problemOf(error)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const why = !space
      ? "Choose a space."
      : titleNeeded && !title.trim()
        ? "Give the post a title."
        : (bodyProblem(body) ?? (poll && pollProblem(poll, { future: true })));
    setProblem(why);
    if (!why) send.mutate();
  };
  return (
    <form className="cm-composer" onSubmit={submit} aria-label="New post">
      {!fixed && (
        <div className="cm-field">
          <label htmlFor={`${id}-space`}>Space</label>
          <select
            id={`${id}-space`}
            className="cm-input"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
          >
            {spaces.map((each) => (
              <option key={each.id} value={each.slug}>
                {each.emoji ? `${each.emoji} ` : ""}
                {each.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="cm-field">
        <label htmlFor={`${id}-title`}>
          Title{titleNeeded ? "" : " (optional)"}
        </label>
        <input
          id={`${id}-title`}
          className="cm-input"
          value={title}
          maxLength={communityLimits.title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <BodyField
        id={`${id}-body`}
        value={body}
        onChange={setBody}
        space={slug || null}
        placeholder="Share something, or ask a question"
        minHeight={140}
        label="Post"
      />
      {linking ? (
        <div className="cm-field">
          <label htmlFor={`${id}-link`}>Link to preview</label>
          <div className="cm-inline">
            <input
              id={`${id}-link`}
              className="cm-input"
              type="url"
              inputMode="url"
              placeholder="https://"
              value={link}
              maxLength={1000}
              onChange={(event) => setLink(event.target.value)}
            />
            <button
              type="button"
              className="cm-icon-button"
              aria-label="Remove the link"
              onClick={() => {
                setLinking(false);
                setLink("");
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="cm-link-button"
          onClick={() => setLinking(true)}
        >
          Add a link preview
        </button>
      )}
      {poll ? (
        <PollFields
          value={poll}
          onChange={setPoll}
          onRemove={() => setPoll(null)}
        />
      ) : (
        <button
          type="button"
          className="cm-link-button"
          onClick={() => setPoll(blankPoll())}
        >
          Add a poll
        </button>
      )}
      {space && !space.moderator && (
        <SlowModeNote seconds={space.slowModeSeconds} />
      )}
      {space?.type !== "announcements" && (
        <label className="cm-check">
          <input
            type="checkbox"
            checked={question}
            onChange={(event) => setQuestion(event.target.checked)}
          />
          This is a question: replies can be marked as the answer
        </label>
      )}
      {problem && (
        <p role="alert" className="cm-problem">
          {problem}
        </p>
      )}
      <div className="cm-actions">
        {onCancel && (
          <button
            type="button"
            className="site-btn"
            data-variant="outline-dark"
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={send.isPending}
        >
          {send.isPending ? "Posting…" : "Post"}
        </button>
      </div>
    </form>
  );
}

/** "Slow mode: one post or reply every 30 seconds here." */
export function SlowModeNote({ seconds }: { seconds: number }) {
  if (seconds <= 0) return null;
  return (
    <p className="cm-muted cm-small">
      Slow mode: one post or reply every {slowModeLabel(seconds)} here.
    </p>
  );
}

/** A reply to a post, quoting one of its replies or not. */
export function ReplyComposer({
  thread,
  space,
  slowMode = 0,
  quote,
  onClearQuote,
}: {
  thread: CommunityThread;
  space: string;
  /** Seconds between replies here, for a member; 0 when off. */
  slowMode?: number;
  quote: { id: string; author: string } | null;
  onClearQuote: () => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const send = useMutation({
    mutationFn: () =>
      replyTo(thread.post.id, { body, quoteId: quote?.id ?? null }),
    onSuccess: (made) => {
      setBody("");
      setHeld(made.held);
      onClearQuote();
      void client.invalidateQueries({ queryKey: communityKey });
    },
    onError: (error) => setProblem(problemOf(error)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const why = bodyProblem(body);
    setProblem(why);
    if (!why) send.mutate();
  };
  return (
    <form
      className="cm-composer"
      onSubmit={submit}
      aria-label="Reply"
      id="community-reply"
    >
      {quote && (
        <p className="cm-quoting">
          Quoting {quote.author || "a reply"}
          <button
            type="button"
            className="cm-icon-button"
            aria-label="Stop quoting"
            onClick={onClearQuote}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </p>
      )}
      <BodyField
        id={`${id}-body`}
        value={body}
        onChange={setBody}
        space={space}
        placeholder="Write a reply"
        minHeight={100}
        label="Reply"
      />
      <SlowModeNote seconds={slowMode} />
      {held && (
        <p className="cm-note" role="status">
          Your reply is waiting for a moderator's approval. Until then only you
          and the moderators see it.
        </p>
      )}
      {problem && (
        <p role="alert" className="cm-problem">
          {problem}
        </p>
      )}
      <div className="cm-actions">
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={send.isPending}
        >
          {send.isPending ? "Replying…" : "Reply"}
        </button>
      </div>
    </form>
  );
}

/** Edits a post (title, body, link) or a reply (its body). */
export function EditComposer({
  postId,
  space,
  title: initialTitle,
  body: initialBody,
  link: initialLink,
  titleNeeded,
  label,
  onDone,
}: {
  postId: string;
  space: string;
  /** Undefined for a reply or a chat message, which have no title. */
  title?: string;
  body: string;
  link?: string | null;
  titleNeeded?: boolean;
  /** What the body field is called: "Reply" or "Post" when left out. */
  label?: string;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const reply = initialTitle === undefined;
  const [title, setTitle] = useState(initialTitle ?? "");
  const [body, setBody] = useState(initialBody);
  const [link, setLink] = useState(initialLink ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      editPost(
        postId,
        reply
          ? { body }
          : { title: title.trim(), body, link: link.trim() || null },
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: communityKey });
      onDone();
    },
    onError: (error) => setProblem(problemOf(error)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const why =
      !reply && titleNeeded && !title.trim()
        ? "Give the post a title."
        : bodyProblem(body);
    setProblem(why);
    if (!why) save.mutate();
  };
  return (
    <form className="cm-composer" onSubmit={submit} aria-label="Edit">
      {!reply && (
        <div className="cm-field">
          <label htmlFor={`${id}-title`}>
            Title{titleNeeded ? "" : " (optional)"}
          </label>
          <input
            id={`${id}-title`}
            className="cm-input"
            value={title}
            maxLength={communityLimits.title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
      )}
      <BodyField
        id={`${id}-body`}
        value={body}
        onChange={setBody}
        space={space}
        placeholder="Write something"
        minHeight={100}
        label={label ?? (reply ? "Reply" : "Post")}
      />
      {!reply && (
        <div className="cm-field">
          <label htmlFor={`${id}-link`}>Link to preview (optional)</label>
          <input
            id={`${id}-link`}
            className="cm-input"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={link}
            maxLength={1000}
            onChange={(event) => setLink(event.target.value)}
          />
        </div>
      )}
      <p className="cm-muted cm-small">
        Edits in the first 15 minutes are free; after that the post shows as
        edited. Earlier versions are kept for moderators.
      </p>
      {problem && (
        <p role="alert" className="cm-problem">
          {problem}
        </p>
      )}
      <div className="cm-actions">
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={onDone}
        >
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
