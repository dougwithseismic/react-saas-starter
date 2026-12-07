/*
 * The Community block (PRD 102, part A1), on the community's system page:
 * the home feed of recent posts across the spaces a member can read, with
 * the spaces beside it (a drawer on phones), a space's own feed, a thread,
 * search (kept in the address as `q`), the events (part B), the members
 * and leaderboard (part C), and direct messages (PRD 118, part A). Which
 * of these it shows comes
 * from the address under the community's base (Site settings → Community).
 *
 * Everything here is read with the member's session, so the server render
 * and the editor's canvas show the frame only: the canvas says what members
 * see rather than inventing posts.
 */
import {
  type CommunityOverview,
  communityAddress,
  communityHref,
  isReadOnly,
  type SpaceCard,
  spaceTypeLabels,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  CalendarDays,
  Lock,
  Menu,
  MessageCircle,
  Search,
  Settings,
  ShieldCheck,
  Trophy,
  Users,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { cx, PAD_Y, Section, WRAP } from "../site/blocks/pages/shared";
import { EText, SiteLink, useEditing } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { LeaderboardView, MembersView } from "./belong";
import { ChatWithThread } from "./chat-thread";
import { PostComposer } from "./composer";
import { EventPage, EventsView, OnNowInFeed } from "./events";
import { Feed, SearchResults } from "./feed";
import { SignInCard } from "./gate";
import { JoinCard } from "./join";
import { ConversationView, InboxView } from "./messages";
import { ModerationView } from "./moderation";
import {
  notificationCountOptions,
  overviewOptions,
  problemOf,
  visitCommunity,
} from "./queries";
import { CommunitySettingsView } from "./settings";
import { Thread } from "./thread";
import { ToChatThread } from "./thread-link";
import "../answers/answers.css";
import "./community.css";

export type CommunityProps = {
  heading?: string;
  intro?: string;
};

/* The spaces --------------------------------------------------------------- */

function SpaceLink({
  space,
  base,
  current,
}: {
  space: SpaceCard;
  base: string;
  current: boolean;
}) {
  return (
    <SiteLink
      href={communityHref.space(base, space.slug)}
      className="cm-space"
      aria-current={current ? "page" : undefined}
      data-locked={space.open ? undefined : true}
    >
      <span className="cm-space-emoji" aria-hidden="true">
        {space.emoji || "#"}
      </span>
      <span className="cm-space-name">{space.name}</span>
      {!space.open ? (
        <Lock size={14} aria-label="Locked" className="cm-space-lock" />
      ) : space.unread > 0 ? (
        <span className="cm-count">
          {space.unread}
          <span className="cm-sr"> unread</span>
        </span>
      ) : null}
    </SiteLink>
  );
}

/** Where the member is: a feed, a page of the community's, or elsewhere. */
type Here =
  | "home"
  | "events"
  | "members"
  | "leaderboard"
  | { space: string }
  | null;
const spaceOf = (here: Here) =>
  here && typeof here === "object" ? here.space : null;

function SpaceList({
  overview,
  base,
  here,
}: {
  overview: CommunityOverview;
  base: string;
  here: Here;
}) {
  const current = spaceOf(here);
  const ungrouped = overview.spaces.filter((space) => !space.groupId);
  const groups = overview.groups
    .map((group) => ({
      ...group,
      spaces: overview.spaces.filter((space) => space.groupId === group.id),
    }))
    .filter((group) => group.spaces.length > 0);
  return (
    <nav className="cm-spaces" aria-label="Spaces">
      <SiteLink
        href={communityHref.home(base)}
        className="cm-space"
        aria-current={here === "home" ? "page" : undefined}
      >
        <span className="cm-space-emoji" aria-hidden="true">
          ⌂
        </span>
        <span className="cm-space-name">All posts</span>
        {overview.freshCount > 0 && (
          <span className="cm-count">
            {overview.freshCount}
            <span className="cm-sr"> new</span>
          </span>
        )}
      </SiteLink>
      <SiteLink
        href={communityHref.events(base)}
        className="cm-space"
        aria-current={here === "events" ? "page" : undefined}
      >
        <span className="cm-space-emoji" aria-hidden="true">
          <CalendarDays size={15} />
        </span>
        <span className="cm-space-name">Events</span>
      </SiteLink>
      <SiteLink
        href={communityHref.members(base)}
        className="cm-space"
        aria-current={here === "members" ? "page" : undefined}
      >
        <span className="cm-space-emoji" aria-hidden="true">
          <Users size={15} />
        </span>
        <span className="cm-space-name">Members</span>
      </SiteLink>
      <SiteLink
        href={communityHref.leaderboard(base)}
        className="cm-space"
        aria-current={here === "leaderboard" ? "page" : undefined}
      >
        <span className="cm-space-emoji" aria-hidden="true">
          <Trophy size={15} />
        </span>
        <span className="cm-space-name">Leaderboard</span>
      </SiteLink>
      {ungrouped.length > 0 && (
        <ul>
          {ungrouped.map((space) => (
            <li key={space.id}>
              <SpaceLink
                space={space}
                base={base}
                current={current === space.slug}
              />
            </li>
          ))}
        </ul>
      )}
      {groups.map((group) => (
        <div key={group.id} className="cm-group">
          <p className="cm-group-name">{group.name}</p>
          <ul>
            {group.spaces.map((space) => (
              <li key={space.id}>
                <SpaceLink
                  space={space}
                  base={base}
                  current={current === space.slug}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {overview.spaces.length === 0 && (
        <p className="cm-muted cm-small">No spaces yet.</p>
      )}
    </nav>
  );
}

/** The spaces on a phone: a drawer from the side, closed on the way out. */
function SpaceDrawer({
  overview,
  base,
  here,
}: {
  overview: CommunityOverview;
  base: string;
  here: Here;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Following a link closes it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new address
  useEffect(() => dialog.current?.close(), [pathname]);
  return (
    <>
      <button
        type="button"
        className="cm-tool cm-drawer-open"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <Menu size={16} aria-hidden="true" />
        <span className="cm-tool-label">Spaces</span>
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a dialog */}
      <dialog
        ref={dialog}
        className="cm-drawer"
        aria-label="Spaces"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="cm-drawer-inner">
          <div className="cm-drawer-head">
            <p className="cm-strong">Spaces</p>
            <button
              type="button"
              className="cm-icon-button"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <SpaceList overview={overview} base={base} here={here} />
        </div>
      </dialog>
    </>
  );
}

/* Search -------------------------------------------------------------------- */

function SearchBox({ base, q }: { base: string; q: string }) {
  const id = useId();
  const router = useRouter();
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const term = text.trim();
    void router.navigate({
      href: term
        ? `${communityHref.home(base)}?q=${encodeURIComponent(term)}`
        : communityHref.home(base),
    });
  };
  return (
    <search className="cm-search-wrap">
      <form className="cm-search" onSubmit={submit}>
        <label htmlFor={id} className="cm-sr">
          Search the community
        </label>
        <Search size={16} aria-hidden="true" className="cm-search-icon" />
        <input
          id={id}
          type="search"
          name="q"
          value={text}
          maxLength={100}
          placeholder="Search posts and replies"
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    </search>
  );
}

/* Views --------------------------------------------------------------------- */

/** "New post": a button, then the composer in its place. */
function NewPost({
  spaces,
  space,
  base,
}: {
  spaces: SpaceCard[];
  space?: SpaceCard;
  base: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button
        type="button"
        className="site-btn cm-new"
        data-variant="dark"
        onClick={() => setOpen(true)}
      >
        New post
      </button>
    );
  return (
    <PostComposer
      spaces={spaces}
      space={space}
      onCancel={() => setOpen(false)}
      onPosted={(made) => {
        setOpen(false);
        void router.navigate({
          href: communityHref.post(base, made.space, made.id),
        });
      }}
    />
  );
}

function Home({
  overview,
  base,
  q,
}: {
  overview: CommunityOverview;
  base: string;
  q: string;
}) {
  const writable = overview.signedIn && !overview.readOnly;
  // A chat's messages are written in the chat, not from the home feed.
  const postable = overview.spaces.filter(
    (space) => space.canPost && space.type !== "chat",
  );
  if (!overview.signedIn)
    return (
      <SignInCard
        path={communityHref.home(base)}
        text="Sign in to read the community and take part."
      />
    );
  if (q) return <SearchResults q={q} base={base} />;
  return (
    <>
      {overview.readOnly && (
        <p className="cm-note">
          This account can read the community but not post, reply or react.
        </p>
      )}
      {overview.freshCount > 0 && overview.lastVisitAt && (
        <p className="cm-fresh" role="status">
          {overview.freshCount === 1
            ? "1 new post"
            : `${overview.freshCount} new posts`}{" "}
          since your last visit
        </p>
      )}
      {overview.join && (
        <JoinCard
          join={overview.join}
          space={null}
          readOnly={overview.readOnly}
        />
      )}
      {writable && postable.length > 0 && (
        <NewPost spaces={postable} base={base} />
      )}
      {overview.join ? null : overview.spaces.length === 0 ? (
        <div className="cm-empty">
          <p>The community has no spaces yet.</p>
        </div>
      ) : !overview.spaces.some((space) => space.open) ? (
        <div className="cm-empty">
          <p>
            None of the spaces are open to you yet. Each one in the list says
            what opens it.
          </p>
        </div>
      ) : (
        <>
          <OnNowInFeed />
          <Feed
            base={base}
            space={null}
            canReact={writable}
            empty={
              postable.length > 0
                ? "No posts yet. Start the first conversation."
                : "No posts yet."
            }
          />
        </>
      )}
    </>
  );
}

function SpaceView({
  overview,
  base,
  slug,
}: {
  overview: CommunityOverview;
  base: string;
  slug: string;
}) {
  const space = overview.spaces.find((each) => each.slug === slug);
  const writable = overview.signedIn && !overview.readOnly;
  // Signing in comes back to the same place: a chat's open thread is in the
  // search, and a reply in it in the hash.
  const here = useRouterState({
    select: (s) => {
      const hash = s.location.hash.replace(/^#/, "");
      return `${s.location.searchStr}${hash ? `#${hash}` : ""}`;
    },
  });
  if (!space)
    return (
      <div className="cm-empty">
        <p>There's no space at this address.</p>
        <SiteLink href={communityHref.home(base)} className="cm-link-button">
          Back to the community
        </SiteLink>
      </div>
    );
  // The community's approval comes first, as the lock says.
  const join = overview.join ?? space.join;
  return (
    <>
      <header className="cm-space-head">
        <h1 className="cm-space-title">
          {space.emoji && <span aria-hidden="true">{space.emoji} </span>}
          {space.name}
        </h1>
        <p className="cm-muted cm-small">{spaceTypeLabels[space.type]}</p>
        {space.description && <p>{space.description}</p>}
      </header>
      {!space.open ? (
        join ? (
          <JoinCard
            join={join}
            space={overview.join ? null : space.slug}
            readOnly={overview.readOnly}
          />
        ) : overview.signedIn ? (
          <div className="cm-gate">
            <Lock size={18} aria-hidden="true" />
            <p>{space.lock}</p>
          </div>
        ) : (
          <SignInCard
            path={`${communityHref.space(base, space.slug)}${here}`}
            text={space.lock ?? "Sign in to read this space."}
          />
        )
      ) : space.type === "chat" ? (
        <ChatWithThread space={space} base={base} overview={overview} />
      ) : (
        <>
          {writable && space.postNote && (
            <p className="cm-note">{space.postNote}</p>
          )}
          {writable && space.canPost && (
            <NewPost spaces={[space]} space={space} base={base} />
          )}
          {writable && !space.canPost && space.type === "announcements" && (
            <p className="cm-note">
              The team posts here. You can reply to each announcement.
            </p>
          )}
          <Feed
            base={base}
            space={space.slug}
            canReact={writable}
            empty={
              space.canPost && writable
                ? "No posts in this space yet. Start the first one."
                : "No posts in this space yet."
            }
          />
        </>
      )}
    </>
  );
}

function Live({ likelyHome }: { likelyHome: boolean }) {
  const session = useQuery(sessionOptions);
  const user = session.data?.user;
  const readOnly = isReadOnly((user as { role?: string } | undefined)?.role);
  // A visit starts before the overview is read, so "new since your last
  // visit" counts from the visit before this one.
  const visit = useQuery({
    queryKey: ["community-visit", user?.id ?? null],
    queryFn: () => visitCommunity().then(() => true),
    enabled: !!user && !readOnly,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const ready = session.isFetched && (!user || readOnly || visit.isFetched);
  const overview = useQuery({ ...overviewOptions, enabled: ready });
  const count = useQuery({
    ...notificationCountOptions,
    enabled: !!overview.data?.signedIn,
  });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const q = new URLSearchParams(searchStr).get("q")?.trim() ?? "";
  if (!overview.data)
    return overview.isError ? (
      <div className="cm-empty" role="alert">
        <p>{problemOf(overview.error)}</p>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={() => void overview.refetch()}
        >
          Try again
        </button>
      </div>
    ) : (
      <Frame heading={likelyHome} loading />
    );
  const data = overview.data;
  const base = data.path;
  const at = communityAddress(base, pathname) ?? { view: "home" as const };
  const here: Here =
    at.view === "space" || at.view === "post"
      ? { space: at.space }
      : at.view === "home"
        ? "home"
        : at.view === "events" || at.view === "event"
          ? "events"
          : at.view === "members" || at.view === "leaderboard"
            ? at.view
            : null;
  const unreadMessages = count.data?.messages ?? 0;
  const inMessages = at.view === "messages" || at.view === "conversation";
  return (
    <Frame
      heading={at.view === "home"}
      aside={<SpaceList overview={data} base={base} here={here} />}
      tools={
        <>
          <SpaceDrawer overview={data} base={base} here={here} />
          {data.signedIn && <SearchBox base={base} q={q} />}
          {data.signedIn && (
            <span className="cm-tools-end">
              <SiteLink
                href={communityHref.messages(base)}
                className="cm-tool"
                aria-current={inMessages ? "page" : undefined}
              >
                <MessageCircle size={16} aria-hidden="true" />
                <span className="cm-tool-label">Messages</span>
                {unreadMessages > 0 && (
                  <span className="cm-count">
                    {unreadMessages}
                    <span className="cm-sr"> unread</span>
                  </span>
                )}
              </SiteLink>
              {data.queue !== null && (
                <SiteLink
                  href={communityHref.moderation(base)}
                  className="cm-tool"
                  aria-current={at.view === "moderation" ? "page" : undefined}
                >
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span className="cm-tool-label">Moderation</span>
                  {data.queue > 0 && (
                    <span className="cm-count">
                      {data.queue}
                      <span className="cm-sr"> waiting</span>
                    </span>
                  )}
                </SiteLink>
              )}
              <SiteLink
                href={communityHref.settings(base)}
                className="cm-tool"
                aria-current={at.view === "settings" ? "page" : undefined}
                aria-label="Notification settings"
                title="Notification settings"
              >
                <Settings size={16} aria-hidden="true" />
              </SiteLink>
            </span>
          )}
        </>
      }
    >
      {!data.signedIn && inMessages ? (
        <SignInCard path={pathname} text="Sign in to read your messages." />
      ) : !data.signedIn &&
        (at.view === "settings" || at.view === "moderation") ? (
        <SignInCard
          path={pathname}
          text="Sign in to change what the community tells you."
        />
      ) : at.view === "messages" ? (
        <InboxView base={base} />
      ) : at.view === "conversation" ? (
        <ConversationView
          key={at.conversation}
          base={base}
          conversationId={at.conversation}
        />
      ) : at.view === "settings" ? (
        <CommunitySettingsView base={base} readOnly={data.readOnly} />
      ) : at.view === "moderation" ? (
        data.queue === null ? (
          <div className="cm-empty">
            <p>The moderation queue is for the community's moderators.</p>
            <SiteLink
              href={communityHref.home(base)}
              className="cm-link-button"
            >
              Back to the community
            </SiteLink>
          </div>
        ) : (
          <ModerationView base={base} />
        )
      ) : at.view === "home" ? (
        <Home overview={data} base={base} q={q} />
      ) : at.view === "space" ? (
        <SpaceView overview={data} base={base} slug={at.space} />
      ) : at.view === "events" ? (
        <EventsView base={base} overview={data} />
      ) : at.view === "members" ? (
        <MembersView base={base} overview={data} />
      ) : at.view === "leaderboard" ? (
        <LeaderboardView base={base} overview={data} />
      ) : at.view === "event" ? (
        <EventPage
          key={at.event}
          eventId={at.event}
          base={base}
          overview={data}
        />
      ) : data.spaces.some(
          (space) => space.slug === at.space && space.type === "chat",
        ) ? (
        // A chat message's own address opens its thread beside the chat.
        <ToChatThread base={base} space={at.space} post={at.post} />
      ) : (
        <Thread
          key={at.post}
          postId={at.post}
          space={at.space}
          base={base}
          overview={data}
        />
      )}
    </Frame>
  );
}

/** The block's frame: heading and intro, the spaces, the tools, the view. */
function Frame({
  heading,
  aside,
  tools,
  children,
  loading,
}: {
  heading: boolean;
  aside?: ReactNode;
  tools?: ReactNode;
  children?: ReactNode;
  loading?: boolean;
}) {
  return (
    <div className="cm-root" aria-busy={loading || undefined}>
      {heading && (
        <header className="cm-head">
          <EText
            path="heading"
            as="h1"
            multiline
            placeholder="Heading"
            className="t-h2"
          />
          <EText
            path="intro"
            as="p"
            multiline
            placeholder="A line on what the community is for"
            className="t-lg cm-intro"
          />
        </header>
      )}
      <div className="cm-layout">
        <aside className="cm-aside">
          {aside ?? <div className="cm-skeleton cm-skeleton-aside" />}
        </aside>
        <div className="cm-main">
          {tools && <div className="cm-toolbar">{tools}</div>}
          {loading ? (
            <div className="cm-list">
              <span className="cm-sr">Loading the community</span>
              {[0, 1, 2].map((n) => (
                <div key={n} className="cm-card cm-skeleton" />
              ))}
            </div>
          ) : (
            children
          )}
        </div>
      </div>
    </div>
  );
}

function CommunityView(_: CommunityProps) {
  const editing = useEditing();
  const hydrated = useHydrated();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // The heading and intro belong to the home feed; a space or a thread has
  // its own title. Until the community's address is known, a one-part
  // address is taken for its home.
  const likelyHome = pathname.split("/").filter(Boolean).length <= 1;
  return (
    <Section className="cm-section">
      <div className={cx(WRAP, PAD_Y)}>
        {editing ? (
          <Frame heading>
            <div className="cm-empty">
              <p>
                Signed-in members see the community here: a feed of recent posts
                from the spaces they can read, with the spaces beside it, each
                space, each thread and search.
              </p>
              <p className="cm-muted">
                Set up spaces, groups and moderators in Admin → Community.
              </p>
            </div>
          </Frame>
        ) : hydrated ? (
          <Live likelyHome={likelyHome} />
        ) : (
          <Frame heading={likelyHome} loading />
        )}
      </div>
    </Section>
  );
}

export const Community = defineBlock(CommunityView, {
  label: "Community",
  fields: [
    { type: "text", key: "heading", label: "Heading", multiline: true },
    { type: "text", key: "intro", label: "Intro", multiline: true },
  ],
});
