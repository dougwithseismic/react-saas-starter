/*
 * The community as a read-only account reads it (PRD 114). The demo login
 * is staff, so it reads every space, private and paid ones too: real
 * members appear by their initials, and what they wrote reads "Hidden in
 * the demo". The template's sample posts read in full (their ids are fixed
 * UUIDs, since a post's address needs one), the sample chat's message and
 * the replies in its thread while their words are still the template's,
 * and posts by the demo's own people, with a quote of one of the demo
 * seed's replies. A search matches only those.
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
  communityExcerpt,
  type EventRoom,
  type EventRoomMessage,
  isSampleData,
  type PollTally,
  templateChat,
  templateCommunity,
  templatePolls,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";
import { sampleCommunityReplyIds } from "../demo/sample-community.js";
import { publicEventSamples } from "../events/samples.js";
import type { CommunitySearchFound } from "./service.js";

// The sample poll's post (PRD 120, part B) is one of them.
const templatePosts = new Set([
  ...templateCommunity.posts.map((post) => post.id),
  templatePolls.community.id,
]);

/**
 * The sample chat's message and its thread's replies, by id. The owner
 * chats there as themselves and can edit them, so, like the sample events'
 * words, they read whole only while they're still the template's: an
 * edit, and its version in the history, is the owner's.
 */
const chatLines: ReadonlyMap<string, string> = new Map(
  [templateChat.message, ...templateChat.thread].map((line) => [
    line.id,
    line.body,
  ]),
);

/**
 * Whether `text` is still the sample chat line's own words, or, with
 * `length`, the excerpt of that length the community makes of them.
 */
const chatKept = (id: string, text: string | undefined, length?: number) => {
  const line = chatLines.get(id);
  return (
    line !== undefined &&
    text === (length ? communityExcerpt(line, length) : line)
  );
};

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

/**
 * The sample events on /events (PRD 147): their words, venue included, read
 * whole while they're still the sample's. Read when asked, not at load, as
 * the events module's samples import from this module's neighbours.
 */
const publicSampleWords = (value: string) =>
  publicEventSamples.some((sample) =>
    [
      sample.title,
      sample.summary,
      sample.description,
      sample.venueName,
      sample.address,
      sample.directions,
      sample.accessibility,
      sample.hostLine,
      sample.refundPolicy,
      ...sample.agenda.flatMap((item) => [item.title, item.details]),
      ...sample.faqs.flatMap((faq) => [faq.question, faq.answer]),
    ].includes(value),
  );

/**
 * A template sample event: a date of its series, its past session, or one
 * of the sample events on /events.
 */
export const isSampleEvent = (id: string, seriesId?: string | null) =>
  seriesId === sampleSeries.id ||
  id === samplePast.id ||
  publicEventSamples.some((sample) => sample.id === id);

/** A post the demo seed or the template wrote. */
export const isSamplePost = (id: string) =>
  isSampleData(id) || templatePosts.has(id);

/**
 * Whether a post's or reply's words read whole as the demo seed's or the
 * template's: a sample chat line's only while `text` is still its own.
 */
const sampleText = (id: string, text?: string, length?: number) =>
  chatLines.has(id) ? chatKept(id, text, length) : isSamplePost(id);

type Person = { id: string; name: string };
type PollWords = { question: string; answers: { label: string }[] };

export function communityView(privacy: Privacy) {
  const person = <P extends Person>(row: P): P => ({
    ...row,
    name: privacy.name(row.name, row.id),
  });
  // Its words show when the post is the seed's or its author's shown.
  const shows = (postId: string, authorId: string | null, text?: string) =>
    sampleText(postId, text) || privacy.shows(authorId);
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
    const words = shows(
      row.id,
      row.author.id,
      "body" in row && typeof row.body === "string" ? row.body : undefined,
    );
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
    const words = shows(row.id, row.author.id, row.body);
    return {
      ...row,
      author: author(row.author),
      body: words ? row.body : privacy.text(row.body),
      // A quote of one of the demo seed's replies reads as that reply does.
      quote:
        row.quote &&
        (sampleCommunityReplyIds.has(row.quote.id)
          ? row.quote
          : {
              ...row.quote,
              author: privacy.name(row.quote.author),
              excerpt: privacy.text(row.quote.excerpt),
            }),
    };
  };
  // A chat message reads as a reply does: its words go with its author.
  const message = (row: CommunityChatMessage): CommunityChatMessage => ({
    ...row,
    author: author(row.author),
    body: shows(row.id, row.author.id, row.body)
      ? row.body
      : privacy.text(row.body),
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
      // The author's id stays on the server; one the demo seed made up is
      // marked, for the Sample data badge.
      const strip = ({ authorId, ...hit }: (typeof found.hits)[number]) =>
        isSampleData(authorId) ? { ...hit, sample: true } : hit;
      if (!privacy.masks) return { ...found, hits: found.hits.map(strip) };
      // A search is over what people wrote: it matches only the seed's
      // posts and replies, by the row it matched (a real reply on a sample
      // post is a real person's words). A sample chat line's hit holds
      // excerpts of it (service.ts's search), its thread's title of 80
      // characters and its own of 200.
      const hits = found.hits.filter(
        (hit) =>
          sampleText(hit.replyId ?? hit.postId, hit.excerpt, 200) ||
          privacy.shows(hit.authorId),
      );
      return {
        hits: hits.map((hit) => ({
          ...strip(hit),
          author: privacy.name(hit.author, hit.authorId),
          // A sample reply's thread title is the thread's own words.
          title: sampleText(hit.postId, hit.title, 80)
            ? hit.title
            : privacy.text(hit.title),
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
    // Every version reads whole, or none, but a sample chat line's: only
    // the versions still the template's.
    history: (found: CommunityHistory, postId: string): CommunityHistory => {
      if (!privacy.masks || isSamplePost(postId)) return found;
      const words = <V extends { title: string; body: string }>(
        version: V,
      ): V =>
        chatKept(postId, version.body)
          ? version
          : {
              ...version,
              title: privacy.text(version.title),
              body: privacy.text(version.body),
            };
      return {
        versions: found.versions.map(words),
        current: words(found.current),
      };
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
              const words = shows(
                item.post.id,
                item.post.author.id,
                item.post.body,
              );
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
          sampleWords.has(value) || publicSampleWords(value)
            ? value
            : privacy.text(value)
      : (value: string) => privacy.text(value);
  const event = <E extends CommunityEvent>(row: E): E => {
    if (!privacy.masks || isSampleData(row.id)) return row;
    const words = wordsOf(row.id, row.series?.id);
    return {
      ...row,
      title: words(row.title),
      summary: row.summary && words(row.summary),
      description: words(row.description),
      cover: null,
      hosts: row.hosts.map((host) => ({
        name: words(host.name),
        line: host.line && words(host.line),
        photo: null,
      })),
      agenda: row.agenda.map((item) => ({
        ...item,
        title: words(item.title),
        details: item.details && words(item.details),
      })),
      faqs: row.faqs.map((faq) => ({
        question: words(faq.question),
        answer: words(faq.answer),
      })),
      refundPolicy: row.refundPolicy && words(row.refundPolicy),
      address: row.address && words(row.address),
      venue: row.venue && {
        name: row.venue.name && words(row.venue.name),
        address: row.venue.address && words(row.venue.address),
        mapUrl: "",
        directions: row.venue.directions && words(row.venue.directions),
        accessibility:
          row.venue.accessibility && words(row.venue.accessibility),
      },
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
    /** An event's title alone, as event lists elsewhere show it (PRD 155, part C). */
    title: (row: { id: string; title: string; seriesId?: string | null }) =>
      !privacy.masks || isSampleData(row.id)
        ? row.title
        : wordsOf(row.id, row.seriesId)(row.title),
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
        // What they wrote after the event (PRD 147, part C2): the score
        // stays, as counts do.
        ...(row.feedback?.comment
          ? {
              feedback: {
                ...row.feedback,
                comment: privacy.text(row.feedback.comment, row.userId),
              },
            }
          : {}),
        // A ticket's door code is the person's too, and so are their
        // answers to the event's questions (PRD 147, part B2a).
        ...(row.ticket && !privacy.shows(row.ticket.id)
          ? {
              ticket: {
                ...row.ticket,
                code: "····-····",
                answers: row.ticket.answers.map((answer) => ({
                  label: answer.label,
                  value: privacy.text(answer.value),
                })),
                // Door staff's name, as they gave it (part C1).
                checkedInBy:
                  row.ticket.checkedInBy &&
                  privacy.name(row.ticket.checkedInBy),
              },
            }
          : {}),
      })),
    }),
  };
}
