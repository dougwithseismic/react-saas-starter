/*
 * The community's small pieces: a post's or reply's Markdown (mentions shown
 * by the member's current name, links to other sites opened apart and
 * marked as members' own), an author's avatar and name (a link to their
 * profile, PRD 101, and a Sample data badge for someone the demo seed made
 * up), when something was written, and the reactions bar with real counts
 * and who reacted.
 */
import {
  type CommunityAuthor,
  communityBodyUnsafe,
  isSampleData,
  mentionedMemberId,
  type ReactionCount,
  type ReactionKey,
  reactionEmoji,
  reactionKeys,
  reactionLabels,
  sampleDataCopy,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { SmilePlus } from "lucide-react";
import {
  Component,
  memo,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { SiteLink } from "../site/kit/editable";
import { communityKey, problemOf, react, reactorsOptions } from "./queries";
import { useFitted } from "./time";

export { When } from "./time";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";

export function Avatar({
  author,
  size = 36,
}: {
  author: Pick<CommunityAuthor, "name" | "image">;
  size?: number;
}) {
  const style = { width: size, height: size };
  return author.image ? (
    <img
      src={author.image}
      alt=""
      className="cm-avatar"
      style={style}
      loading="lazy"
    />
  ) : (
    <span className="cm-avatar" style={style} aria-hidden="true">
      {initials(author.name)}
    </span>
  );
}

/**
 * An author's name, a link to their profile when they have one this viewer
 * may open (PRD 101, part A2). Someone the demo seed made up (their id
 * starts `sample_`) is marked Sample data beside it, so they never pass for
 * a real member.
 */
export function AuthorName({
  author,
}: {
  author: Pick<CommunityAuthor, "name" | "path"> & { id?: string | null };
}) {
  const name = author.path ? (
    <SiteLink href={author.path} className="cm-author cm-author-link">
      {author.name}
    </SiteLink>
  ) : (
    <span className="cm-author">{author.name}</span>
  );
  if (!isSampleData(author.id)) return name;
  return (
    <>
      {name}
      <SampleBadge />
    </>
  );
}

/**
 * The Sample data badge beside someone the demo seed made up, for places
 * that name an author without `AuthorName` (a search result, a quote).
 */
export function SampleBadge() {
  return (
    <span className="cm-badge" data-role="sample" title={sampleDataCopy.person}>
      {sampleDataCopy.badge}
    </span>
  );
}

/** The author's level (part C), then Team or Moderator. */
export function AuthorBadge({
  role,
  level,
}: {
  role: CommunityAuthor["role"];
  level?: number;
}) {
  return (
    <>
      {level !== undefined && <LevelBadge level={level} />}
      {role !== "member" && (
        <span className="cm-badge" data-role={role}>
          {role === "admin" ? "Team" : "Moderator"}
        </span>
      )}
    </>
  );
}

/** A member's community level, as a small numbered pill. */
export function LevelBadge({ level }: { level: number }) {
  return (
    <span className="cm-level" title={`Level ${level}`}>
      <span aria-hidden="true">{level}</span>
      <span className="cm-sr">Level {level}</span>
    </span>
  );
}

const cantShow = "This post can't be shown.";

/**
 * In place of a body the renderer couldn't draw, so one post never takes
 * the thread down with it: the rest of the thread, and a moderator's Hide,
 * still work. One past the parser's limits (nested thousands deep) isn't
 * parsed at all; this catches anything else.
 */
class ShownOrNot extends Component<
  { body: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(before: { body: string }) {
    if (this.state.failed && before.body !== this.props.body)
      this.setState({ failed: false });
  }
  render() {
    if (this.state.failed) return <p className="cm-muted">{cantShow}</p>;
    return this.props.children;
  }
}

/**
 * A post's or reply's Markdown. `names` are the current names of the
 * members it mentions, as the server kept them; a link to anyone else's
 * `#member-` address is plain text, never styled as a mention.
 */
export const CommunityMarkdown = memo(function CommunityMarkdown({
  body,
  names,
}: {
  body: string;
  names: Record<string, string>;
}) {
  const components: Components = {
    h1: ({ children }) => <h3>{children}</h3>,
    h2: ({ children }) => <h3>{children}</h3>,
    h3: ({ children }) => <h4>{children}</h4>,
    a: ({ href = "", children }) => {
      const member = mentionedMemberId(href);
      if (member)
        return names[member] ? (
          <span className="cm-mention">@{names[member]}</span>
        ) : (
          children
        );
      if (href.startsWith("/") && !href.startsWith("//"))
        return <Link to={href}>{children}</Link>;
      if (href.startsWith("#")) return <a href={href}>{children}</a>;
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
          {children}
        </a>
      );
    },
    img: ({ src, alt }) => (
      <img
        src={typeof src === "string" ? src : undefined}
        alt={alt ?? ""}
        loading="lazy"
      />
    ),
    table: ({ children }) => (
      <div className="cm-table">
        <table>{children}</table>
      </div>
    ),
  };
  return (
    <div className="answer-body cm-prose">
      {communityBodyUnsafe(body) ? (
        <p className="cm-muted">{cantShow}</p>
      ) : (
        <ShownOrNot body={body}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
            {body}
          </ReactMarkdown>
        </ShownOrNot>
      )}
    </div>
  );
});

/** Who reacted, by reaction: read when the list opens. */
function Reactors({ postId }: { postId: string }) {
  const reactors = useQuery(reactorsOptions(postId));
  if (reactors.isPending) return <p className="cm-muted">Loading…</p>;
  if (reactors.isError)
    return <p className="cm-muted">{problemOf(reactors.error)}</p>;
  if (!reactors.data.reactions.length)
    return <p className="cm-muted">No reactions yet.</p>;
  return (
    <ul className="cm-reactors">
      {reactors.data.reactions.map((reaction) => (
        <li key={reaction.key}>
          <span aria-hidden="true">{reactionEmoji[reaction.key]}</span>
          <span className="cm-sr">{reactionLabels[reaction.key]}: </span>
          <span>
            {reaction.people.map((person) => person.name).join(", ")}
            {reaction.count > reaction.people.length &&
              ` and ${reaction.count - reaction.people.length} more`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A small panel under a button, closed by Escape or a click elsewhere. */
export function Popover({
  label,
  open,
  onOpenChange,
  trigger,
  children,
  align = "start",
}: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: (props: {
    "aria-expanded": boolean;
    "aria-controls": string;
    onClick: () => void;
  }) => ReactNode;
  children: ReactNode;
  align?: "start" | "end";
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const shift = useFitted(open, root, panel, align);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === "Escape"
          : !root.current?.contains(event.target as Node)
      )
        onOpenChange(false);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [open, onOpenChange]);
  return (
    <div ref={root} className="cm-pop-root">
      {trigger({
        "aria-expanded": open,
        "aria-controls": id,
        onClick: () => onOpenChange(!open),
      })}
      {open && (
        <div
          ref={panel}
          id={id}
          role="dialog"
          aria-label={label}
          className="cm-pop"
          style={
            shift === null ? { left: 0, visibility: "hidden" } : { left: shift }
          }
        >
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * The reactions under a post or reply: each one used, with its real count
 * (pressed when it's yours), a picker for the rest, and who reacted.
 */
export function Reactions({
  postId,
  reactions,
  canReact,
}: {
  postId: string;
  reactions: ReactionCount[];
  canReact: boolean;
}) {
  const client = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [listing, setListing] = useState(false);
  const [shown, setShown] = useState(reactions);
  useEffect(() => setShown(reactions), [reactions]);
  const toggle = useMutation({
    mutationFn: ({ key, on }: { key: ReactionKey; on: boolean }) =>
      react(postId, key, on),
    onSuccess: (counts) => {
      setShown(counts);
      void client.invalidateQueries({ queryKey: communityKey });
    },
  });
  const press = (key: ReactionKey) => {
    const mine = shown.find((each) => each.key === key)?.mine ?? false;
    toggle.mutate({ key, on: !mine });
    setPicking(false);
  };
  if (!shown.length && !canReact) return null;
  return (
    <div className="cm-reactions">
      {shown.map((reaction) => (
        <button
          key={reaction.key}
          type="button"
          className="cm-reaction"
          aria-pressed={reaction.mine}
          disabled={!canReact || toggle.isPending}
          onClick={() => press(reaction.key)}
          aria-label={`${reactionLabels[reaction.key]}, ${reaction.count}${reaction.mine ? ", including you" : ""}`}
        >
          <span aria-hidden="true">{reactionEmoji[reaction.key]}</span>
          <span aria-hidden="true">{reaction.count}</span>
        </button>
      ))}
      {canReact && (
        <Popover
          label="Add a reaction"
          open={picking}
          onOpenChange={setPicking}
          trigger={(props) => (
            <button
              type="button"
              className="cm-reaction"
              aria-label="Add a reaction"
              {...props}
            >
              <SmilePlus size={16} aria-hidden="true" />
            </button>
          )}
        >
          <div className="cm-picker">
            {reactionKeys.map((key) => (
              <button
                key={key}
                type="button"
                aria-label={reactionLabels[key]}
                title={reactionLabels[key]}
                onClick={() => press(key)}
              >
                {reactionEmoji[key]}
              </button>
            ))}
          </div>
        </Popover>
      )}
      {shown.length > 0 && (
        <Popover
          label="Who reacted"
          open={listing}
          onOpenChange={setListing}
          trigger={(props) => (
            <button type="button" className="cm-link-button" {...props}>
              Who reacted
            </button>
          )}
        >
          <Reactors postId={postId} />
        </Popover>
      )}
      {toggle.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(toggle.error)}
        </p>
      )}
    </div>
  );
}

/**
 * A button that asks once more before it does something hard to undo.
 * Escape or **Keep it** puts the button back, with the focus on it.
 */
export function ConfirmButton({
  label,
  question,
  onConfirm,
  disabled,
}: {
  label: string;
  question: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (asking || !refocus.current) return;
    refocus.current = false;
    button.current?.focus();
  }, [asking]);
  const keep = () => {
    refocus.current = true;
    setAsking(false);
  };
  if (!asking)
    return (
      <button
        ref={button}
        type="button"
        className="cm-action"
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  return (
    <fieldset
      className="cm-confirm"
      aria-label={question}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Escape is the confirm's, not a panel's or a dialog's around it.
        event.preventDefault();
        keep();
      }}
    >
      <span>{question}</span>
      <button
        type="button"
        className="cm-action"
        data-tone="danger"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {label}
      </button>
      <button type="button" className="cm-action" onClick={keep}>
        Keep it
      </button>
    </fieldset>
  );
}
