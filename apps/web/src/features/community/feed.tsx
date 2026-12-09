/*
 * Lists of posts: the home feed (every space the member can read), a
 * space's feed with its pinned posts first, and search results. Every
 * count and name is the server's; an empty list says so plainly.
 */
import {
  type CommunityFeed,
  type CommunityPost,
  type CommunitySearchHit,
  communityHref,
} from "@repo/contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  CheckCircle2,
  Lock,
  MessageSquare,
  Pin,
} from "lucide-react";
import { SiteLink } from "../site/kit/editable";
import {
  AuthorBadge,
  AuthorName,
  Avatar,
  Reactions,
  SampleBadge,
  When,
} from "./body";
import {
  feedHeadOptions,
  feedOptions,
  problemOf,
  searchOptions,
} from "./queries";

/** The small labels on a post: pinned, question, closed, new, removed. */
export function PostFlags({
  post,
  inSpace,
}: {
  post: CommunityPost;
  inSpace?: boolean;
}) {
  return (
    <span className="cm-flags">
      {post.pinned && inSpace && (
        <span className="cm-flag">
          <Pin size={12} aria-hidden="true" />
          Pinned
        </span>
      )}
      {post.question && (
        <span
          className="cm-flag"
          data-tone={post.answered ? "good" : undefined}
        >
          {post.answered && <CheckCircle2 size={12} aria-hidden="true" />}
          {post.answered ? "Answered" : "Question"}
        </span>
      )}
      {post.poll && (
        <span className="cm-flag">
          <BarChart3 size={12} aria-hidden="true" />
          Poll
        </span>
      )}
      {post.closed && (
        <span className="cm-flag">
          <Lock size={12} aria-hidden="true" />
          Closed
        </span>
      )}
      {post.fresh && (
        <span className="cm-flag" data-tone="new">
          New
        </span>
      )}
      {post.removed && (
        <span
          className="cm-flag"
          data-tone={post.removed.kind === "held" ? "held" : "removed"}
        >
          {post.removed.kind === "held"
            ? "Waiting for approval"
            : post.removed.kind === "hidden"
              ? "Hidden"
              : "Deleted"}
        </span>
      )}
    </span>
  );
}

export function PostCard({
  post,
  base,
  canReact,
  showSpace,
  inSpace,
}: {
  post: CommunityPost;
  base: string;
  canReact: boolean;
  showSpace: boolean;
  inSpace?: boolean;
}) {
  const href = communityHref.post(base, post.space.slug, post.id);
  return (
    <article
      className="cm-card"
      data-unread={post.unread || undefined}
      data-removed={post.removed ? post.removed.kind : undefined}
    >
      <div className="cm-meta">
        <Avatar author={post.author} size={32} />
        <span className="cm-meta-text">
          <AuthorName author={post.author} />
          <AuthorBadge role={post.author.role} level={post.author.level} />
          {showSpace && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="cm-sr">, in </span>
              <SiteLink
                href={communityHref.space(base, post.space.slug)}
                className="cm-space-link"
              >
                {post.space.emoji ? `${post.space.emoji} ` : ""}
                {post.space.name}
              </SiteLink>
            </>
          )}
          <span aria-hidden="true"> · </span>
          <span className="cm-sr">, </span>
          <When at={post.createdAt} />
        </span>
        {post.unread && (
          <span className="cm-unread-dot" title="Unread">
            <span className="cm-sr">Unread</span>
          </span>
        )}
      </div>
      <PostFlags post={post} inSpace={inSpace} />
      <h3 className="cm-card-title">
        <SiteLink href={href} className="cm-card-link">
          {post.title || post.excerpt || "A post without words"}
        </SiteLink>
      </h3>
      {post.title && post.excerpt && (
        <p className="cm-excerpt">{post.excerpt}</p>
      )}
      {post.image && (
        <img src={post.image} alt="" className="cm-card-image" loading="lazy" />
      )}
      <div className="cm-card-foot">
        <Reactions
          postId={post.id}
          reactions={post.reactions}
          canReact={canReact && !post.removed}
        />
        <SiteLink href={href} className="cm-replies">
          <MessageSquare size={14} aria-hidden="true" />
          {post.replies === 0
            ? "No replies yet"
            : post.replies === 1
              ? "1 reply"
              : `${post.replies} replies`}
        </SiteLink>
      </div>
    </article>
  );
}

/** The newest activity a page of the feed shows. */
function latestOf(page: CommunityFeed | undefined) {
  if (!page) return "";
  return [...page.pinned, ...page.posts].reduce(
    (latest, post) => (post.activityAt > latest ? post.activityAt : latest),
    "",
  );
}

/** A feed: every readable space's posts (space null), or one space's. */
export function Feed({
  base,
  space,
  canReact,
  empty,
}: {
  base: string;
  space: string | null;
  canReact: boolean;
  /** What an empty feed says. */
  empty: string;
}) {
  const feed = useInfiniteQuery(feedOptions(space));
  // Polled on its own, so new posts and replies are offered rather than
  // moving what the member is reading.
  const head = useQuery({ ...feedHeadOptions(space), enabled: feed.isSuccess });
  const shown = latestOf(feed.data?.pages[0]);
  const newer = !!shown && latestOf(head.data) > shown;
  if (feed.isPending)
    return (
      <div className="cm-list" aria-busy="true">
        <span className="cm-sr">Loading posts</span>
        {[0, 1, 2].map((n) => (
          <div key={n} className="cm-card cm-skeleton" />
        ))}
      </div>
    );
  if (feed.isError)
    return (
      <div className="cm-empty" role="alert">
        <p>{problemOf(feed.error)}</p>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={() => void feed.refetch()}
        >
          Try again
        </button>
      </div>
    );
  const pinned = feed.data.pages[0]?.pinned ?? [];
  const posts = feed.data.pages.flatMap((page) => page.posts);
  if (!pinned.length && !posts.length)
    return (
      <div className="cm-empty">
        <p>{empty}</p>
      </div>
    );
  return (
    <>
      {newer && (
        <button
          type="button"
          className="site-btn cm-new-activity"
          data-variant="dark"
          disabled={feed.isRefetching}
          onClick={() => void feed.refetch()}
        >
          {feed.isRefetching ? "Loading…" : "New activity"}
        </button>
      )}
      <ul className="cm-list">
        {[...pinned, ...posts].map((post) => (
          <li key={post.id}>
            <PostCard
              post={post}
              base={base}
              canReact={canReact}
              showSpace={!space}
              inSpace={!!space}
            />
          </li>
        ))}
      </ul>
      {feed.hasNextPage && (
        <div className="cm-more">
          <button
            type="button"
            className="site-btn"
            data-variant="outline-dark"
            disabled={feed.isFetchingNextPage}
            onClick={() => void feed.fetchNextPage()}
          >
            {feed.isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </>
  );
}

function SearchHit({ hit, base }: { hit: CommunitySearchHit; base: string }) {
  return (
    <article className="cm-card">
      <p className="cm-meta-text">
        <span className="cm-author">{hit.author}</span>
        {hit.sample && <SampleBadge />}
        <span aria-hidden="true"> · </span>
        <span className="cm-sr">, in </span>
        {hit.space.emoji ? `${hit.space.emoji} ` : ""}
        {hit.space.name}
        <span aria-hidden="true"> · </span>
        <span className="cm-sr">, </span>
        <When at={hit.createdAt} />
      </p>
      <h3 className="cm-card-title">
        <SiteLink
          href={communityHref.post(
            base,
            hit.space.slug,
            hit.postId,
            hit.replyId ?? undefined,
          )}
          className="cm-card-link"
        >
          {hit.replyId ? "Reply in: " : ""}
          {hit.title || "A post"}
        </SiteLink>
      </h3>
      {hit.excerpt && <p className="cm-excerpt">{hit.excerpt}</p>}
    </article>
  );
}

/** What a search finds in the posts and replies the member can read. */
export function SearchResults({ q, base }: { q: string; base: string }) {
  const search = useQuery(searchOptions(q));
  if (search.isPending)
    return (
      <p className="cm-muted" aria-live="polite">
        Searching…
      </p>
    );
  if (search.isError)
    return (
      <p className="cm-problem" role="alert">
        {problemOf(search.error)}
      </p>
    );
  const { hits, more } = search.data;
  return (
    <>
      <p className="cm-muted" aria-live="polite">
        {hits.length === 0
          ? `Nothing you can read matches “${q}”.`
          : more
            ? `The first ${hits.length} matches for “${q}”. Add a word to narrow it down.`
            : hits.length === 1
              ? `1 match for “${q}”.`
              : `${hits.length} matches for “${q}”.`}
      </p>
      {hits.length > 0 && (
        <ul className="cm-list">
          {hits.map((hit) => (
            <li key={`${hit.postId}-${hit.replyId ?? ""}`}>
              <SearchHit hit={hit} base={base} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
