import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { courseLessons } from "./courses.js";
import { pages } from "./pages.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The community (PRD 102, part A1). Shapes are in
// packages/contracts/src/community.ts; the server parses them on the way in.

// The community's own settings: one row, its address. Absent until an
// admin saves one, when the default (/community) applies.
export const communitySettings = pgTable("community_settings", {
  id: text("id").primaryKey(),
  path: text("path").notNull(),
  // Part A2: hours a report waits for the space's moderators before it
  // goes to admins, and whether a new member's first post waits for one.
  escalateHours: integer("escalate_hours").notNull().default(24),
  holdFirstPosts: boolean("hold_first_posts").notNull().default(false),
  // Part C: the levels' names and thresholds, what earns points, the daily
  // cap on one person's reactions and whether the leaderboard shows
  // (communityLevelsSchema). Null until saved: the defaults.
  levels: jsonb("levels"),
  // PRD 124, part A: whether people answer questions and wait for approval
  // before they join (joinSettingsSchema). Null: anyone signed in joins.
  join: jsonb("join"),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A heading spaces are listed under, in order.
export const communityGroups = pgTable("community_groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: at("created_at").defaultNow().notNull(),
});

// A space: discussion, announcements or a course's. `access` is a
// spaceAccessSchema rule; one this build can't read opens for staff only.
export const communitySpaces = pgTable(
  "community_spaces",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    emoji: text("emoji").notNull().default(""),
    description: text("description").notNull().default(""),
    type: text("type").notNull(),
    access: jsonb("access").notNull(),
    groupId: text("group_id").references(() => communityGroups.id, {
      onDelete: "set null",
    }),
    position: integer("position").notNull().default(0),
    // Slow mode (part A2): seconds a member waits between posts and
    // replies here; 0 is off. Moderators aren't slowed.
    slowModeSeconds: integer("slow_mode_seconds").notNull().default(0),
    // PRD 124, part A: questions and approval before someone the space's
    // rule lets in can read it (joinSettingsSchema). Null: none.
    join: jsonb("join"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("community_spaces_group_idx").on(t.groupId, t.position)],
);

// Posts and their replies, one level deep: a reply has `parent_id`. Both
// keep their space, so every read filters on it. Nothing is deleted:
// `deleted_at` hides it from members, and a moderator can restore it for
// 30 days. An author whose account goes stays as "Former member".
export const communityPosts = pgTable(
  "community_posts",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => communitySpaces.id, { onDelete: "restrict" }),
    parentId: text("parent_id").references(
      (): AnyPgColumn => communityPosts.id,
      {
        onDelete: "cascade",
      },
    ),
    // The reply a reply quotes, in the same thread.
    quoteId: text("quote_id").references((): AnyPgColumn => communityPosts.id, {
      onDelete: "set null",
    }),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull().default(""),
    // Markdown, as the rich text editor writes it.
    body: text("body").notNull(),
    // { url, site, title, description }, read once when posted.
    link: jsonb("link"),
    // A poll (PRD 120) on a post, never a reply: the question, answers
    // with their ids, and its settings. Its votes are poll_votes.
    poll: jsonb("poll"),
    question: boolean("question").notNull().default(false),
    // The reply marked as the answer, on a question (the service checks
    // it is one of this thread's).
    answerId: text("answer_id").references(
      (): AnyPgColumn => communityPosts.id,
      { onDelete: "set null" },
    ),
    // When the answer was marked (part C: its points count from then).
    answeredAt: at("answered_at"),
    pinnedAt: at("pinned_at"),
    closedAt: at("closed_at"),
    hiddenAt: at("hidden_at"),
    hiddenBy: text("hidden_by"),
    deletedAt: at("deleted_at"),
    deletedBy: text("deleted_by"),
    // A new member's first post or reply waiting for a moderator (part A2):
    // only its author and the space's moderators see it until approved.
    heldAt: at("held_at"),
    // Set by an edit after the first 15 minutes: the "edited" mark.
    editedAt: at("edited_at"),
    // The last reply, or the post itself: the feed's order.
    activityAt: at("activity_at").defaultNow().notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("community_posts_feed_idx")
      .on(t.spaceId, t.activityAt)
      .where(sql`${t.parentId} is null`),
    index("community_posts_thread_idx").on(t.parentId, t.createdAt),
    index("community_posts_author_idx").on(t.authorId),
    index("community_posts_answer_idx")
      .on(t.answerId)
      .where(sql`${t.answerId} is not null`),
    index("community_posts_held_idx")
      .on(t.heldAt)
      .where(sql`${t.heldAt} is not null`),
    index("community_posts_search_idx").using(
      "gin",
      sql`to_tsvector('simple', ${t.title} || ' ' || ${t.body})`,
    ),
  ],
);

// What a post or reply said before each edit.
export const communityPostVersions = pgTable(
  "community_post_versions",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    link: jsonb("link"),
    // When the next edit replaced it.
    replacedAt: at("replaced_at").defaultNow().notNull(),
  },
  (t) => [index("community_post_versions_post_idx").on(t.postId)],
);

// One person's reaction of one kind to a post or reply: counts are rows.
export const communityReactions = pgTable(
  "community_reactions",
  {
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reaction: text("reaction").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId, t.reaction] }),
    index("community_reactions_user_idx").on(t.userId),
    // Part C: the leaderboard's week and month.
    index("community_reactions_created_idx").on(t.createdAt),
  ],
);

// Who a post or reply mentions, kept so an edit notifies only new ones.
export const communityMentions = pgTable(
  "community_mentions",
  {
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId] }),
    // A member's account being deleted cascades here.
    index("community_mentions_user_idx").on(t.userId),
  ],
);

// Moderators: of one space, or of every space when `space_id` is null.
export const communityModerators = pgTable(
  "community_moderators",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    spaceId: text("space_id").references(() => communitySpaces.id, {
      onDelete: "cascade",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("community_moderators_space_idx")
      .on(t.userId, t.spaceId)
      .where(sql`${t.spaceId} is not null`),
    uniqueIndex("community_moderators_all_idx")
      .on(t.userId)
      .where(sql`${t.spaceId} is null`),
  ],
);

// When someone last opened a thread: newer activity is unread.
export const communityReads = pgTable(
  "community_reads",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    readAt: at("read_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.postId] })],
);

// Someone's visits: the first (nothing older is unread), the one going on
// and the one before it, for "new since your last visit". A visit ends
// after 30 minutes away.
export const communityVisits = pgTable("community_visits", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  firstAt: at("first_at").defaultNow().notNull(),
  seenAt: at("seen_at").defaultNow().notNull(),
  previousAt: at("previous_at"),
});

// How far someone has read a chat space (PRD 118, part B): its messages
// after this are unread. One row per person and chat space, written as
// they read it; none yet means "since their first visit".
export const communityChatReads = pgTable(
  "community_chat_reads",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => communitySpaces.id, { onDelete: "cascade" }),
    readAt: at("read_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.spaceId] })],
);

// What the bell shows: a reply, a mention, or reactions to a post grouped
// while unread (`group_key`). Part A2 sends the same rows by email and in
// the digest, marking `emailed_at`. Visibility is checked again when read,
// so a post that's hidden or a space that's locked since drops out.
export const communityNotifications = pgTable(
  "community_notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    // The post or reply it's about, and its thread's post.
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    threadId: text("thread_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    // Who did it last, and everyone who did, for grouped reactions.
    actorId: text("actor_id").references(() => user.id, {
      onDelete: "set null",
    }),
    actors: jsonb("actors").$type<string[]>().notNull().default([]),
    groupKey: text("group_key"),
    // An outcome's (part A2): hidden, deleted, approved, declined,
    // report_acted or report_dismissed; null for the other kinds.
    detail: text("detail"),
    readAt: at("read_at"),
    emailedAt: at("emailed_at"),
    // Part D: looked at by the web push tick (sent, or nothing to send).
    pushedAt: at("pushed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("community_notifications_user_idx").on(t.userId, t.updatedAt),
    // The mention budget and the once-a-minute check read by who did it;
    // an account being deleted sets these to null.
    index("community_notifications_actor_idx").on(t.actorId, t.createdAt),
    uniqueIndex("community_notifications_group_idx")
      .on(t.userId, t.groupKey)
      .where(sql`${t.readAt} is null`),
    // The email tick's once-a-minute look for what hasn't been emailed.
    index("community_notifications_unmailed_idx")
      .on(t.createdAt)
      .where(sql`${t.emailedAt} is null`),
    // The push tick's, by member (part D).
    index("community_notifications_unpushed_idx")
      .on(t.userId, t.createdAt)
      .where(sql`${t.pushedAt} is null`),
  ],
);

/* Part A2: email, settings per space, reports, mutes, bans and drafts. ---- */

// A member's community email: the digest (daily, weekly or off) and the
// instant emails about them. Absent: the defaults (a weekly digest, mention
// and reply emails on).
export const communityMemberSettings = pgTable("community_member_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  digest: text("digest").notNull().default("weekly"),
  mentionEmails: boolean("mention_emails").notNull().default(true),
  replyEmails: boolean("reply_emails").notNull().default(true),
  // PRD 101, part B: emails about comments on lessons and posts they
  // teach or wrote. Replies to their comments follow reply_emails.
  commentEmails: boolean("comment_emails").notNull().default(true),
  // Part B: reminders and changes for events they're going to, and the
  // secret in their calendar feed's address (made when first asked for).
  eventEmails: boolean("event_emails").notNull().default(true),
  calendarToken: text("calendar_token").unique(),
  // PRD 118, part A: who can message them (everyone in the community,
  // people they've messaged, or nobody), and whether unread messages are
  // emailed, batched, after a while.
  whoCanMessage: text("who_can_message").notNull().default("everyone"),
  messageEmails: boolean("message_emails").notNull().default(true),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// What a member hears from one space, in the app and by email: all (new
// posts too), mentions (what's about them) or none. Absent: mentions.
export const communitySpaceSettings = pgTable(
  "community_space_settings",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => communitySpaces.id, { onDelete: "cascade" }),
    app: text("app").notNull(),
    email: text("email").notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.spaceId] }),
    // New posts reach those who follow a space: read by space.
    index("community_space_settings_space_idx").on(t.spaceId),
  ],
);

// Each email the community sends, claimed before it's sent on a unique
// (user, key), so a second server or a retried run sends none twice: an
// instant email's key is its notification's, a digest's its period's.
export const communityEmails = pgTable(
  "community_emails",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    key: text("key").notNull(),
    // sending (claimed), sent, failed or skipped (nothing to say, or they
    // were active).
    status: text("status").notNull(),
    error: text("error"),
    createdAt: at("created_at").defaultNow().notNull(),
    sentAt: at("sent_at"),
  },
  (t) => [
    uniqueIndex("community_emails_key_idx").on(t.userId, t.key),
    index("community_emails_created_idx").on(t.createdAt),
  ],
);

// A member's report of a post or reply. It goes to the moderators of its
// thread's space, then to admins once `escalated_at` is set.
export const communityReports = pgTable(
  "community_reports",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    reporterId: text("reporter_id").references(() => user.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull(),
    note: text("note").notNull().default(""),
    // open, resolved (acted on) or dismissed.
    status: text("status").notNull().default("open"),
    // What was done: hidden, deleted, muted, banned or dismissed.
    outcome: text("outcome"),
    escalatedAt: at("escalated_at"),
    resolvedBy: text("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    resolvedAt: at("resolved_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("community_reports_open_idx")
      .on(t.postId, t.reporterId)
      .where(sql`${t.status} = 'open'`),
    index("community_reports_status_idx").on(t.status, t.createdAt),
    index("community_reports_reporter_idx").on(t.reporterId, t.createdAt),
  ],
);

// A member muted in one space, or every space when `space_id` is null,
// until a time (null: until unmuted). They read, but don't post, reply or
// react there.
export const communityMutes = pgTable(
  "community_mutes",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    spaceId: text("space_id").references(() => communitySpaces.id, {
      onDelete: "cascade",
    }),
    until: at("until"),
    reason: text("reason").notNull().default(""),
    byId: text("by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("community_mutes_space_idx")
      .on(t.userId, t.spaceId)
      .where(sql`${t.spaceId} is not null`),
    uniqueIndex("community_mutes_all_idx")
      .on(t.userId)
      .where(sql`${t.spaceId} is null`),
    // Every community request reads a member's mutes.
    index("community_mutes_user_idx").on(t.userId),
  ],
);

// Someone an admin banned from the community. Their plan, orders and
// courses are untouched: that's the owner's call, made elsewhere.
export const communityBans = pgTable("community_bans", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  reason: text("reason").notNull().default(""),
  byId: text("by_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: at("created_at").defaultNow().notNull(),
});

// PRD 124, part A: someone asking to join the community (no space) or a
// space, with their answers as they were asked. Approved is in; declined
// can ask again a week later with a new row. `existing` rows let in whoever
// was already taking part when approval was turned on. A decision shows in
// their bell (`read_at`) and goes by email (`emailed_at`).
export const communityJoinRequests = pgTable(
  "community_join_requests",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    spaceId: text("space_id").references(() => communitySpaces.id, {
      onDelete: "cascade",
    }),
    // pending, approved or declined.
    status: text("status").notNull(),
    // asked (they answered) or existing (let in when approval came on).
    source: text("source").notNull().default("asked"),
    // [{ questionId, label, answer }]
    answers: jsonb("answers").notNull().default([]),
    decidedAt: at("decided_at"),
    decidedBy: text("decided_by").references(() => user.id, {
      onDelete: "set null",
    }),
    readAt: at("read_at"),
    emailedAt: at("emailed_at"),
    pushedAt: at("pushed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    // One open or approved request per person for the community, and one
    // per space; declined ones stay as history.
    uniqueIndex("community_join_requests_community_idx")
      .on(t.userId)
      .where(
        sql`${t.spaceId} is null and ${t.status} in ('pending', 'approved')`,
      ),
    uniqueIndex("community_join_requests_space_idx")
      .on(t.userId, t.spaceId)
      .where(
        sql`${t.spaceId} is not null and ${t.status} in ('pending', 'approved')`,
      ),
    index("community_join_requests_queue_idx").on(t.status, t.createdAt),
    index("community_join_requests_user_idx").on(t.userId, t.createdAt),
  ],
);

// A post an agent drafted for a space (`draft_community_post`). An admin
// publishes it as their own post or discards it: agents never post.
export const communityDrafts = pgTable(
  "community_drafts",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => communitySpaces.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    body: text("body").notNull(),
    question: boolean("question").notNull().default(false),
    // The poll the agent added (PRD 120), as the post will keep it.
    poll: jsonb("poll"),
    // The account whose agent drafted it.
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("community_drafts_created_idx").on(t.createdAt)],
);

/* Part B: events. ---------------------------------------------------------- */

// Part E: a repeating event. Its dates are ordinary events (below), made
// ahead of time so each keeps its own answers, reminders and changes;
// this row says how they repeat and what a new date starts as. Date n
// starts `n - anchor_index` steps (`every`: weekly, fortnightly or
// monthly) on from `anchor_at`, at the same wall-clock time in
// `time_zone`; `last_index` is the latest date made, so a deleted date
// isn't made again. Nothing starts after `until`.
export const communityEventSeries = pgTable(
  "community_event_series",
  {
    id: text("id").primaryKey(),
    // PRD 147: a public series has no space.
    spaceId: text("space_id").references(() => communitySpaces.id, {
      onDelete: "cascade",
    }),
    every: text("every").notNull(),
    timeZone: text("time_zone").notNull(),
    anchorAt: at("anchor_at").notNull(),
    anchorIndex: integer("anchor_index").notNull().default(0),
    minutes: integer("minutes").notNull(),
    lastIndex: integer("last_index").notNull().default(0),
    until: at("until"),
    hostId: text("host_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // What a new date starts as: its title, words, cover, place and links,
    // capacity and whether it's published (contracts' eventSeriesTemplate).
    template: jsonb("template").notNull(),
    // PRD 155, part C: the design the dates it adds start with (an event
    // design's page); null, or deleted, is the default.
    designId: text("design_id").references(() => pages.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("community_event_series_space_idx").on(t.spaceId),
    index("community_event_series_design_idx").on(t.designId),
  ],
);

// Part E: a member's answer to every date in a series. Dates made later
// take it, as if they'd answered each one; answering one date alone
// changes only that date.
export const communityEventSeriesRsvps = pgTable(
  "community_event_series_rsvps",
  {
    seriesId: text("series_id")
      .notNull()
      .references(() => communityEventSeries.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.seriesId, t.userId] }),
    index("community_event_series_rsvps_user_idx").on(t.userId),
  ],
);

// An event. Its times are instants; `time_zone` is the one it's written
// in. Online events keep the meeting's link here, shown to who's going 15
// minutes before; nothing is deleted when it's cancelled (`cancelled_at`).
//
// PRD 147: every event has an audience. A space's event (`space`, as every
// event was before) is seen by whoever reads its space; `anyone` is listed
// on /events and `unlisted` is reached by its link, both with free
// registration (`event_registrations`). Only a space's event has a space.
export const communityEvents = pgTable(
  "community_events",
  {
    id: text("id").primaryKey(),
    audience: text("audience").notNull().default("space"),
    spaceId: text("space_id").references(() => communitySpaces.id, {
      onDelete: "cascade",
    }),
    // Its address at /events/<slug>; a space's event made before PRD 147
    // has none until it's given one.
    slug: text("slug"),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    description: text("description").notNull().default(""),
    cover: jsonb("cover"),
    startsAt: at("starts_at").notNull(),
    endsAt: at("ends_at").notNull(),
    timeZone: text("time_zone").notNull(),
    doorsOpenAt: at("doors_open_at"),
    place: text("place").notNull(),
    meetingUrl: text("meeting_url").notNull().default(""),
    streamUrl: text("stream_url").notNull().default(""),
    // In person or hybrid: the venue (PRD 147 adds its name, a map link,
    // directions and accessibility notes beside the address).
    venueName: text("venue_name").notNull().default(""),
    address: text("address").notNull().default(""),
    mapUrl: text("map_url").notNull().default(""),
    directions: text("directions").notNull().default(""),
    accessibility: text("accessibility").notNull().default(""),
    hostId: text("host_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // PRD 147: its page's parts. Hosts and speakers (a name, a line and a
    // photo), the agenda, questions and answers (contracts' schemas), a
    // refund policy in plain words, a category and tags.
    hosts: jsonb("hosts").notNull().default([]),
    agenda: jsonb("agenda").notNull().default([]),
    faqs: jsonb("faqs").notNull().default([]),
    refundPolicy: text("refund_policy").notNull().default(""),
    category: text("category").notNull().default(""),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    capacity: integer("capacity"),
    publishedAt: at("published_at"),
    cancelledAt: at("cancelled_at"),
    // After it ends: what was covered, the chat's summary and the
    // recording, which a lesson can be made from (`replay_lesson_id`).
    notes: text("notes").notNull().default(""),
    chatSummary: text("chat_summary").notNull().default(""),
    recording: text("recording").notNull().default(""),
    replayLessonId: text("replay_lesson_id").references(
      () => courseLessons.id,
      { onDelete: "set null" },
    ),
    // PRD 118, part C: when its live room went into `chat_summary`, once,
    // after it ended (whether or not there was anything to put there).
    roomSummarisedAt: at("room_summarised_at"),
    // Moves on with every change to its live room, in the change's own
    // transaction: a read kept from before it is never served after it.
    roomVersion: integer("room_version").notNull().default(0),
    // Part E: the series it's a date of, and which date (0 is the first).
    // Deleting the series leaves its dates as single events.
    seriesId: text("series_id").references(() => communityEventSeries.id, {
      onDelete: "set null",
    }),
    seriesIndex: integer("series_index"),
    // PRD 155, part C: the design its page is drawn with (an event
    // design's page). Null is the default, whichever that is; deleting the
    // design moves it to the default.
    designId: text("design_id").references(() => pages.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("community_events_starts_idx").on(t.startsAt),
    index("community_events_space_idx").on(t.spaceId),
    uniqueIndex("community_events_series_idx").on(t.seriesId, t.seriesIndex),
    uniqueIndex("community_events_slug_idx").on(t.slug),
    index("community_events_audience_idx").on(t.audience, t.startsAt),
    index("community_events_design_idx").on(t.designId),
    check(
      "community_events_audience",
      sql`${t.audience} in ('anyone', 'unlisted', 'space')`,
    ),
    // A space's event has its space; the others have none, and an address.
    check(
      "community_events_audience_space",
      sql`(${t.audience} = 'space') = (${t.spaceId} is not null)`,
    ),
    check(
      "community_events_public_slug",
      sql`${t.audience} = 'space' or ${t.slug} is not null`,
    ),
  ],
);

// A member's answer: going, maybe, not, or waitlist when it was full.
// `updated_at` is when they took it, so the waitlist goes in that order.
export const communityEventRsvps = pgTable(
  "community_event_rsvps",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    index("community_event_rsvps_status_idx").on(
      t.eventId,
      t.status,
      t.updatedAt,
    ),
    index("community_event_rsvps_user_idx").on(t.userId),
  ],
);

// What the bell and email say about an event to one member: reminders, a
// place opening, a cancellation or a new time. Each is claimed on a unique
// (user, key), so a reminder goes once per start time however many
// servers tick; `emailed_at` marks it looked at by the email tick.
export const communityEventNotices = pgTable(
  "community_event_notices",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    key: text("key").notNull(),
    readAt: at("read_at"),
    emailedAt: at("emailed_at"),
    // Part D: looked at by the web push tick.
    pushedAt: at("pushed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("community_event_notices_key_idx").on(t.userId, t.key),
    index("community_event_notices_user_idx").on(t.userId, t.createdAt),
    index("community_event_notices_unmailed_idx")
      .on(t.createdAt)
      .where(sql`${t.emailedAt} is null`),
  ],
);

// PRD 118, part C: a chat message or a question in an event's live room.
// Plain text. A moderator hides one (`hidden_at`); its author or a
// moderator deletes one outright. `pinned_at` is on one message at most;
// `answered_at` marks a question the host answered.
export const communityEventMessages = pgTable(
  "community_event_messages",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull(),
    body: text("body").notNull(),
    pinnedAt: at("pinned_at"),
    answeredAt: at("answered_at"),
    hiddenAt: at("hidden_at"),
    hiddenBy: text("hidden_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("community_event_messages_event_idx").on(
      t.eventId,
      t.kind,
      t.createdAt,
    ),
    index("community_event_messages_author_idx").on(
      t.authorId,
      t.eventId,
      t.createdAt,
    ),
    // One pinned message per room.
    uniqueIndex("community_event_messages_pinned_idx")
      .on(t.eventId)
      .where(sql`${t.pinnedAt} is not null`),
    check(
      "community_event_messages_kind",
      sql`${t.kind} in ('chat', 'question')`,
    ),
  ],
);

// Part C: a member's upvote on a question, one each.
export const communityEventVotes = pgTable(
  "community_event_votes",
  {
    messageId: text("message_id")
      .notNull()
      .references(() => communityEventMessages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] })],
);

// Part C: who had an event's room open, first and last seen. Someone seen
// in the last 75 seconds is in the room now; a row at all means they came.
export const communityEventPresence = pgTable(
  "community_event_presence",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    firstSeenAt: at("first_seen_at").defaultNow().notNull(),
    lastSeenAt: at("last_seen_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    index("community_event_presence_seen_idx").on(t.eventId, t.lastSeenAt),
  ],
);

// Part C: an admin's correction to someone's points, with why. Points are
// otherwise counted from what happened (reactions, answers, courses and
// events), so these are the only points written by hand.
export const communityPointAdjustments = pgTable(
  "community_point_adjustments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    points: integer("points").notNull(),
    reason: text("reason").notNull(),
    byId: text("by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("community_point_adjustments_user_idx").on(t.userId, t.createdAt),
    index("community_point_adjustments_created_idx").on(t.createdAt),
  ],
);

// Part C: a pair moderation flagged as a possible reaction ring that an
// admin looked at and dismissed. The flag stays away for a week; a pair is
// stored with `user_a` < `user_b`.
export const communityPointReviews = pgTable(
  "community_point_reviews",
  {
    userA: text("user_a")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    userB: text("user_b")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dismissedAt: at("dismissed_at").defaultNow().notNull(),
    byId: text("by_id").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [primaryKey({ columns: [t.userA, t.userB] })],
);

// Part C: what each member's posts earned, counted once and kept, so a read
// doesn't count every reaction again (points.ts). Counts, not points: the
// owner's values multiply them when read, so changing a value needs no
// recount. Courses, events and corrections are counted when read. A write
// that changes what someone's posts earn marks their row `stale` and bumps
// `version`; a recount clears `stale` only if `version` didn't move while it
// counted. `reaction_cap` is the cap it was counted with: rows counted with
// another are recounted. No row means nothing earned from posts: the
// migration gave every author one to count.
export const communityPointTotals = pgTable("community_point_totals", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  reaction: integer("reaction").notNull().default(0),
  answer: integer("answer").notNull().default(0),
  reactionCap: integer("reaction_cap").notNull().default(0),
  stale: boolean("stale").notNull().default(true),
  version: integer("version").notNull().default(1),
  countedAt: at("counted_at"),
});

// Part D: a browser a member turned notifications on in, for web push. One
// row per push endpoint: signing in as someone else on the same browser
// moves it to them. Removed when they turn notifications off, sign out, or
// the push service says the endpoint is gone (404 or 410).
export const communityPushSubscriptions = pgTable(
  "community_push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    // The browser's keys the payload is encrypted to.
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("community_push_subscriptions_endpoint_idx").on(t.endpoint),
    index("community_push_subscriptions_user_idx").on(t.userId, t.createdAt),
  ],
);
