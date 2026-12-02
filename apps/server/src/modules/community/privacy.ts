/*
 * The community as a read-only account reads it (PRD 114). The demo login
 * is staff, so it reads every space, private and paid ones too: real
 * members appear by their initials, and what they wrote reads "Hidden in
 * the demo". The template's sample posts read in full (their ids are fixed
 * UUIDs, since a post's address needs one), and so do posts by the demo's
 * own people. A search matches only those.
 */
import {
  type CommunityFeed,
  type CommunityHistory,
  type CommunityNotifications,
  type CommunityPost,
  type CommunityReactors,
  type CommunityReply,
  type CommunitySearch,
  type CommunityThread,
  isSampleData,
  templateCommunity,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

const templatePosts = new Set(templateCommunity.posts.map((post) => post.id));

/** A post the demo seed wrote. */
export const isSamplePost = (id: string) =>
  isSampleData(id) || templatePosts.has(id);

type Person = { id: string; name: string };

export function communityView(privacy: Privacy) {
  const person = <P extends Person>(row: P): P => ({
    ...row,
    name: privacy.name(row.name, row.id),
  });
  // Its words show when the post is the seed's or its author's shown.
  const shows = (postId: string, authorId: string | null) =>
    isSamplePost(postId) || privacy.shows(authorId);
  const post = <P extends CommunityPost>(row: P): P => {
    const words = shows(row.id, row.author.id);
    return {
      ...row,
      author: {
        ...row.author,
        name: privacy.name(row.author.name, row.author.id),
      },
      title: words ? row.title : privacy.text(row.title),
      excerpt: words ? row.excerpt : privacy.text(row.excerpt),
      ...("body" in row && typeof row.body === "string" && !words
        ? { body: privacy.text(row.body) }
        : {}),
    };
  };
  const reply = (row: CommunityReply): CommunityReply => {
    const words = isSampleData(row.id) || privacy.shows(row.author.id);
    return {
      ...row,
      author: {
        ...row.author,
        name: privacy.name(row.author.name, row.author.id),
      },
      body: words ? row.body : privacy.text(row.body),
      quote: row.quote && {
        ...row.quote,
        author: privacy.name(row.quote.author),
        excerpt: privacy.text(row.quote.excerpt),
      },
    };
  };
  return {
    feed: (feed: CommunityFeed): CommunityFeed => ({
      ...feed,
      posts: feed.posts.map(post),
      pinned: feed.pinned.map(post),
    }),
    thread: (thread: CommunityThread): CommunityThread => ({
      ...thread,
      post: post(thread.post),
      replies: thread.replies.map(reply),
      names: Object.fromEntries(
        Object.entries(thread.names).map(([id, name]) => [
          id,
          privacy.name(name, id),
        ]),
      ),
    }),
    search: (found: CommunitySearch): CommunitySearch => {
      if (!privacy.masks) return found;
      // A search is over what people wrote: only the seed's posts match.
      const hits = found.hits.filter((hit) => isSamplePost(hit.postId));
      return {
        hits: hits.map((hit) => ({ ...hit, author: privacy.name(hit.author) })),
        more: found.more && hits.length === found.hits.length,
      };
    },
    reactors: (found: CommunityReactors): CommunityReactors => ({
      reactions: found.reactions.map((reaction) => ({
        ...reaction,
        people: reaction.people.map(person),
      })),
    }),
    history: (found: CommunityHistory, postId: string): CommunityHistory =>
      isSamplePost(postId) || !privacy.masks
        ? found
        : {
            versions: found.versions.map((version) => ({
              ...version,
              title: privacy.text(version.title),
              body: privacy.text(version.body),
            })),
            current: {
              title: privacy.text(found.current.title),
              body: privacy.text(found.current.body),
            },
          },
    people: (found: { people: Person[] }) => ({
      people: found.people.map(person),
    }),
    notifications: (found: CommunityNotifications): CommunityNotifications => ({
      ...found,
      notifications: found.notifications.map((row) => ({
        ...row,
        actors: row.actors.map((name) => privacy.name(name)),
        title: privacy.text(row.title),
        excerpt: privacy.text(row.excerpt),
      })),
    }),
  };
}
