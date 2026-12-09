/*
 * The community as a read-only account reads it (PRD 114). The demo login
 * is staff, so it reads every space, private and paid ones too: real
 * members appear by their initials, and what they wrote reads "Hidden in
 * the demo". The template's sample posts read in full (their ids are fixed
 * UUIDs, since a post's address needs one), as do the sample chat's
 * message and the replies in its thread, and so do posts by the demo's own
 * people. A search matches only those.
 */
import {
  type AdminCommunityEvent,
  type AdminCommunityEvents,
  type CalendarEvent,
  type CommunityChat,
  type CommunityChatMessage,
  type CommunityDigestPost,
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
  type EventRoom,
  type EventRoomMessage,
  isSampleData,
  type PollTally,
  templateChat,
  templateCommunity,
  templatePolls,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";
import type { CommunitySearchFound } from "./service.js";

// The sample poll's post (PRD 120, part B) is one of them, and so are the
// sample chat's message and its thread's replies, the template's words too.
const templatePosts = new Set([
  ...templateCommunity.posts.map((post) => post.id),
  templatePolls.community.id,
  templateChat.message.id,
  ...templateChat.thread.map((reply) => reply.id),
]);

const { series: sampleSeries, past: samplePast } = templateCommunity.events;
/**
 * The template's sample events' own words. The owner runs those events as
 * their own (adds the link, renames them, writes notes after a real
 * session), so only words still the sample's are read whole.
 */
const sampleWords = new Set([
  sampleSeries.title,
  sampleSeries.description,
  samplePast.title,
  samplePast.description,
  samplePast.notes,
  samplePast.chatSummary,
]);

/** A template sample event: a date of its series, or its past session. */
export const isSampleEvent = (id: string, seriesId?: string | null) =>
  seriesId === sampleSeries.id || id === samplePast.id;

/** A post or reply the demo seed or the template wrote. */
export const isSamplePost = (id: string) =>
  isSampleData(id) || templatePosts.has(id);

type Person = { id: string; name: string };
type PollWords = { question: string; answers: { label: string }[] };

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
  const author = <
    A extends Pick<CommunityPost["author"], "id" | "name" | "path"> & {
      image?: string | null;
    },
  >(
    row: A,
  ): A => ({
    ...row,
    name: privacy.name(row.name, row.id),
    ...("image" in row
      ? { image: privacy.shows(row.id) ? row.image : null }
      : {}),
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
  // A poll's question and answers are its post author's words too.
  const pollWords = <P extends PollWords>(
    poll: P,
    postId: string,
    authorId: string | null,
  ): P =>
    shows(postId, authorId)
      ? poll
      : {
          ...poll,
          question: privacy.text(poll.question),
          answers: poll.answers.map((answer) => ({
            ...answer,
            label: privacy.text(answer.label),
          })),
        };
  const reply = (row: CommunityReply): CommunityReply => {
    const words = isSamplePost(row.id) || privacy.shows(row.author.id);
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
  // A chat message reads as a reply does: its words go with its author.
  const message = (row: CommunityChatMessage): CommunityChatMessage => ({
    ...row,
    author: author(row.author),
    body: shows(row.id, row.author.id) ? row.body : privacy.text(row.body),
  });
  const names = (found: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(found).map(([id, name]) => [id, privacy.name(name, id)]),
    );
  return {
    chat: (chat: CommunityChat): CommunityChat => ({
      ...chat,
      messages: chat.messages.map(message),
      pinned: chat.pinned.map(message),
      names: names(chat.names),
    }),
    feed: (feed: CommunityFeed): CommunityFeed => ({
      ...feed,
      posts: feed.posts.map(post),
      pinned: feed.pinned.map(post),
    }),
    /** A poll's results, its words masked with its post's. */
    pollTally: (
      tally: PollTally,
      post: { id: string; authorId: string | null },
    ): PollTally => {
      const words = shows(post.id, post.authorId);
      return {
        ...tally,
        poll: pollWords(tally.poll, post.id, post.authorId),
        answers: tally.answers.map((answer) => ({
          ...answer,
          label: words ? answer.label : privacy.text(answer.label),
          people: answer.people?.map(person) ?? null,
        })),
      };
    },
    thread: (thread: CommunityThread): CommunityThread => ({
      ...thread,
      post: post(thread.post),
      poll:
        thread.poll &&
        pollWords(thread.poll, thread.post.id, thread.post.author.id),
      replies: thread.replies.map(reply),
      names: names(thread.names),
    }),
    /**
     * A post in the agents' week (`community_digest`). Its author's name is
     * always masked, a sample post's too: its words are the template's, but
     * its author is a real admin.
     */
    weekPost: (row: CommunityDigestPost): CommunityDigestPost => {
      const words = isSamplePost(row.id);
      return {
        ...row,
        author: privacy.name(row.author),
        title: words ? row.title : privacy.text(row.title),
        excerpt: words ? row.excerpt : privacy.text(row.excerpt),
      };
    },
    search: (found: CommunitySearchFound): CommunitySearch => {
      const strip = ({ authorId: _, ...hit }: (typeof found.hits)[number]) =>
        hit;
      if (!privacy.masks) return { ...found, hits: found.hits.map(strip) };
      // A search is over what people wrote: it matches only the seed's
      // posts and replies, by the row it matched (a real reply on a sample
      // post is a real person's words).
      const hits = found.hits.filter((hit) =>
        hit.replyId
          ? isSamplePost(hit.replyId) || privacy.shows(hit.authorId)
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
    // written, reporters' notes, who's muted, and who asks to join (PRD 124).
    queue: (found: CommunityQueue): CommunityQueue =>
      !privacy.masks
        ? found
        : {
            ...found,
            items: found.items.map((item) => {
              const words = item.post.reply
                ? isSamplePost(item.post.id) ||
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
            // PRD 124: who's asking, and what they answered.
            joins: found.joins.map((join) => ({
              ...join,
              person: author(join.person),
              answers: join.answers.map((each) => ({
                ...each,
                answer: privacy.text(each.answer, join.person.id),
              })),
            })),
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
 * An event's live room (PRD 118, part C) as a read-only account reads it:
 * counts, times and badges whole, real members by their initials, and
 * what they wrote "Hidden in the demo".
 */
export function eventRoomView(privacy: Privacy) {
  const author = (
    row: EventRoom["present"]["people"][number],
  ): EventRoom["present"]["people"][number] => {
    const shown = privacy.shows(row.id);
    return {
      ...row,
      name: privacy.name(row.name, row.id),
      image: shown ? row.image : null,
      ...(row.path && !shown ? { path: null } : {}),
    };
  };
  const message = (row: EventRoomMessage): EventRoomMessage => ({
    ...row,
    author: author(row.author),
    body: privacy.shows(row.author.id) ? row.body : privacy.text(row.body),
  });
  return (room: EventRoom): EventRoom =>
    privacy.masks
      ? {
          ...room,
          pinned: room.pinned && message(room.pinned),
          chat: room.chat.map(message),
          questions: room.questions.map(message),
          present: { ...room.present, people: room.present.people.map(author) },
        }
      : room;
}

/**
 * Events (part B) as a read-only account reads them: one the demo seed made
 * whole, and a real one's words, place, links, recap and attendees hidden.
 * A template sample event (part E) is a real one whose words read whole
 * while they're still the sample's; its host, the site's real first admin,
 * is masked like any. The meeting's link never reaches a read-only account
 * (events.ts).
 */
export function communityEventsView(privacy: Privacy) {
  /** How a read-only account reads an event's words. */
  const wordsOf = (id: string, seriesId?: string | null) =>
    isSampleEvent(id, seriesId)
      ? (value: string) =>
          sampleWords.has(value) ? value : privacy.text(value)
      : (value: string) => privacy.text(value);
  const event = <E extends CommunityEvent>(row: E): E => {
    if (!privacy.masks || isSampleData(row.id)) return row;
    const words = wordsOf(row.id, row.series?.id);
    return {
      ...row,
      title: words(row.title),
      description: words(row.description),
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
      recap: row.recap && {
        notes: words(row.recap.notes),
        chatSummary: words(row.recap.chatSummary),
      },
    };
  };
  const admin = (row: AdminCommunityEvent): AdminCommunityEvent => {
    if (!privacy.masks || isSampleData(row.id)) return row;
    const words = wordsOf(row.id, row.series?.id);
    return {
      ...event(row),
      meetingUrl: privacy.text(row.meetingUrl),
      streamUrl: privacy.text(row.streamUrl),
      notes: words(row.notes),
      chatSummary: words(row.chatSummary),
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
    calendar: (row: CalendarEvent, seriesId?: string | null): CalendarEvent => {
      if (!privacy.masks || isSampleData(row.id)) return row;
      const words = wordsOf(row.id, seriesId);
      return {
        ...row,
        title: words(row.title),
        description: words(row.description),
        location:
          row.location === row.url ? row.location : privacy.text(row.location),
      };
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
