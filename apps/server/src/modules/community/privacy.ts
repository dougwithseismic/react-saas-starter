/*
 * The community as a read-only account reads it (PRD 114). The demo login
 * is staff, so it reads every space, private and paid ones too: real
 * members appear by their initials, and what they wrote reads "Hidden in
 * the demo". The template's sample posts read in full (their ids are fixed
 * UUIDs, since a post's address needs one), and so do posts by the demo's
 * own people. A search matches only those.
 */
import {
  type AdminCommunityEvent,
  type AdminCommunityEvents,
  type CalendarEvent,
  type CommunityEvent,
  type CommunityEventAttendees,
  type CommunityEvents,
  type CommunityFeed,
  type CommunityHistory,
  type CommunityNotifications,
  type CommunityPost,
  type CommunityQueue,
  type CommunityReactors,
  type CommunityReply,
  type CommunitySearch,
  type CommunityThread,
  isSampleData,
  templateCommunity,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";
import type { CommunitySearchFound } from "./service.js";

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
  // A real member's name and face: initials, no avatar, and no link to
  // their profile's page (its address is their handle).
  const author = (row: CommunityPost["author"]) => ({
    ...row,
    name: privacy.name(row.name, row.id),
    image: privacy.shows(row.id) ? row.image : null,
    ...(row.path && !privacy.shows(row.id) ? { path: null } : {}),
  });
  const post = <P extends CommunityPost>(row: P): P => {
    const words = shows(row.id, row.author.id);
    return {
      ...row,
      author: author(row.author),
      title: words ? row.title : privacy.text(row.title),
      excerpt: words ? row.excerpt : privacy.text(row.excerpt),
      // Its picture and its link's preview go with its words.
      image: words ? row.image : null,
      ...("body" in row && typeof row.body === "string" && !words
        ? { body: privacy.text(row.body) }
        : {}),
      ...("link" in row && !words ? { link: null } : {}),
    };
  };
  const reply = (row: CommunityReply): CommunityReply => {
    const words = isSampleData(row.id) || privacy.shows(row.author.id);
    return {
      ...row,
      author: author(row.author),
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
    search: (found: CommunitySearchFound): CommunitySearch => {
      const strip = ({ authorId: _, ...hit }: (typeof found.hits)[number]) =>
        hit;
      if (!privacy.masks) return { ...found, hits: found.hits.map(strip) };
      // A search is over what people wrote: it matches only the seed's
      // posts and replies, by the row it matched (a real reply on a sample
      // post is a real person's words).
      const hits = found.hits.filter((hit) =>
        hit.replyId
          ? isSampleData(hit.replyId) || privacy.shows(hit.authorId)
          : isSamplePost(hit.postId) || privacy.shows(hit.authorId),
      );
      return {
        hits: hits.map((hit) => ({
          ...strip(hit),
          author: privacy.name(hit.author, hit.authorId),
          // A sample reply's thread title is the thread's own words.
          title: isSamplePost(hit.postId) ? hit.title : privacy.text(hit.title),
        })),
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
    // The moderation queue (part A2): what was reported, by whom it was
    // written, reporters' notes and who's muted.
    queue: (found: CommunityQueue): CommunityQueue =>
      !privacy.masks
        ? found
        : {
            ...found,
            items: found.items.map((item) => {
              const words = item.post.reply
                ? isSampleData(item.post.id) ||
                  privacy.shows(item.post.author.id)
                : shows(item.post.id, item.post.author.id);
              return {
                ...item,
                post: {
                  ...item.post,
                  author: {
                    ...item.post.author,
                    name: privacy.name(
                      item.post.author.name,
                      item.post.author.id,
                    ),
                  },
                  title: words
                    ? item.post.title
                    : privacy.text(item.post.title),
                  body: words ? item.post.body : privacy.text(item.post.body),
                },
                reports: item.reports && {
                  ...item.reports,
                  notes: item.reports.notes.map((note) => privacy.text(note)),
                },
              };
            }),
            mutes: found.mutes.map((mute) => ({
              ...mute,
              name: privacy.name(mute.name, mute.userId),
              reason: privacy.text(mute.reason, mute.userId),
            })),
          },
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

/**
 * Events (part B) as a read-only account reads them: a sample event whole,
 * and a real one's words, place, links, host and attendees hidden. The
 * meeting's link never reaches a read-only account (events.ts).
 */
export function communityEventsView(privacy: Privacy) {
  const event = <E extends CommunityEvent>(row: E): E => {
    if (!privacy.masks || isSampleData(row.id)) return row;
    return {
      ...row,
      title: privacy.text(row.title),
      description: privacy.text(row.description),
      cover: null,
      address: row.address && privacy.text(row.address),
      online: row.online && { ...row.online, join: null, stream: null },
      host: row.host && {
        ...row.host,
        name: privacy.name(row.host.name, row.host.id),
        image: privacy.shows(row.host.id) ? row.host.image : null,
      },
      replay: row.replay && {
        ...row.replay,
        title: privacy.text(row.replay.title),
      },
    };
  };
  const admin = (row: AdminCommunityEvent): AdminCommunityEvent => {
    if (!privacy.masks || isSampleData(row.id)) return row;
    return {
      ...event(row),
      meetingUrl: privacy.text(row.meetingUrl),
      streamUrl: privacy.text(row.streamUrl),
      notes: privacy.text(row.notes),
      chatSummary: privacy.text(row.chatSummary),
      recording: privacy.text(row.recording),
    };
  };
  return {
    event,
    list: (found: CommunityEvents): CommunityEvents => ({
      ...found,
      upcoming: found.upcoming.map(event),
      past: found.past.map(event),
    }),
    admin,
    adminList: (found: AdminCommunityEvents): AdminCommunityEvents => ({
      ...found,
      events: found.events.map(admin),
      hosts: found.hosts.map((host) => ({
        ...host,
        name: privacy.name(host.name, host.id),
      })),
    }),
    /** An event as its calendar file holds it: a real one's words hidden. */
    calendar: (row: CalendarEvent): CalendarEvent =>
      !privacy.masks || isSampleData(row.id)
        ? row
        : {
            ...row,
            title: privacy.text(row.title),
            description: privacy.text(row.description),
            location:
              row.location === row.url
                ? row.location
                : privacy.text(row.location),
          },
    attendees: (found: CommunityEventAttendees): CommunityEventAttendees => ({
      attendees: found.attendees.map((row) => ({
        ...row,
        name: privacy.name(row.name, row.userId),
        email: privacy.email(row.email, row.userId),
      })),
    }),
  };
}
